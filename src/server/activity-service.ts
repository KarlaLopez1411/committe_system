import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import type { Ctx, Money, Result, UUID } from '@/domain/types';
import { err, ok } from '@/domain/types';
import { add, isPositive, subtract, ZERO } from '@/domain/money';

import { createSupabaseAdminClient } from '@/lib/supabase/server';
import { can } from '@/server/authz';
import { createFinanceService, validateExpenseAmount } from '@/server/finance-service';

/** Categoría usada para el paso a caja de las actividades. */
const ACTIVITY_CATEGORY_NAME = 'Actividades';

/** Estados en los que la actividad ya no admite movimientos (ya pasó a caja). */
const LOCKED_STATUSES: ReadonlyArray<string> = ['finalizada', 'cerrada'];

export type ActivityMovementType = 'income' | 'expense';

/** Datos de un ingreso/gasto de la actividad (no afecta caja hasta finalizar). */
export interface ActivityMovementInput {
  type: ActivityMovementType;
  /** Cadena decimal exacta > 0, ≤ 2 decimales. */
  amount: string;
  /** Fecha del movimiento YYYY-MM-DD. */
  date: string;
  concept: string;
  categoryId?: UUID | null;
}

export interface ActivityMovementRow {
  id: UUID;
  type: ActivityMovementType;
  amount: Money;
  date: string;
  concept: string;
  categoryName: string | null;
}

export interface ActivityDetail {
  id: UUID;
  name: string;
  startDate: string;
  endDate: string;
  objective: string | null;
  responsible: string | null;
  status: string;
  finalizedAt: string | null;
  /** true si ya pasó a caja (no admite más movimientos). */
  locked: boolean;
  movements: ActivityMovementRow[];
  summary: ActivityResult;
}

export const ACTIVITY_STATUSES = ['planeada', 'activa', 'finalizada', 'cerrada'] as const;
export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];

export interface ActivityInput {
  name: string;
  /** YYYY-MM-DD */
  startDate: string;
  /** YYYY-MM-DD; must be >= startDate (R19.2). */
  endDate: string;
  objective?: string | null;
  responsible?: string | null;
  description?: string | null;
  status?: ActivityStatus;
}

export interface ActivityResult {
  incomeTotal: Money;
  expenseTotal: Money;
  /** incomeTotal − expenseTotal */
  netResult: Money;
}

export interface ActivityServiceDeps { client?: SupabaseClient; }

export interface ActivityService {
  create(ctx: Ctx, data: ActivityInput): Promise<Result<{ activityId: UUID }>>;
  updateStatus(ctx: Ctx, activityId: UUID, status: ActivityStatus): Promise<Result<void>>;
  associateTransaction(ctx: Ctx, activityId: UUID, transactionId: UUID): Promise<Result<void>>;
  computeResult(ctx: Ctx, activityId: UUID): Promise<Result<ActivityResult>>;
  /** Transitions from 'finalizada' → 'cerrada'; blocks double closure (R21.4, R21.5). */
  closeCut(ctx: Ctx, activityId: UUID): Promise<Result<{ summary: ActivityResult }>>;
  /** Detalle de la actividad con sus movimientos y totales. */
  getDetail(ctx: Ctx, activityId: UUID): Promise<Result<ActivityDetail>>;
  /** Registra un ingreso/gasto de la actividad (no afecta caja). */
  addMovement(ctx: Ctx, activityId: UUID, data: ActivityMovementInput): Promise<Result<{ movementId: UUID }>>;
  /** Elimina un movimiento de una actividad aún no finalizada. */
  deleteMovement(ctx: Ctx, movementId: UUID): Promise<Result<void>>;
  /**
   * Finaliza la actividad: genera en la caja principal un ingreso por el total
   * de ingresos y un egreso por el total de gastos (aprobados), ligados a la
   * actividad, y la bloquea.
   */
  finalize(ctx: Ctx, activityId: UUID): Promise<Result<{ summary: ActivityResult }>>;
}

export function createActivityService(deps: ActivityServiceDeps = {}): ActivityService {
  const getClient = () => deps.client ?? createSupabaseAdminClient();

  async function getResult(client: SupabaseClient, activityId: UUID, committeeId: UUID): Promise<ActivityResult> {
    const { data } = await client
      .from('financial_transactions')
      .select('type, ledger_entries(amount)')
      .eq('activity_id', activityId)
      .eq('committee_id', committeeId)
      .eq('status', 'posted')
      .in('type', ['income', 'expense']);

    let income: Money = ZERO;
    let expense: Money = ZERO;

    for (const tx of (data ?? []) as unknown[]) {
      const row = tx as { type: string; ledger_entries: { amount: string | number }[] };
      const entryAmounts = (row.ledger_entries ?? []).map((e) => String(e.amount));
      for (const a of entryAmounts) {
        if (row.type === 'income') income = add(income, a);
        else if (row.type === 'expense') expense = add(expense, a.startsWith('-') ? a.slice(1) : a);
      }
    }

    return { incomeTotal: income, expenseTotal: expense, netResult: add(income, `-${expense}`) };
  }

  return {
    async create(ctx, data) {
      if (!can(ctx, 'committee.manage') && !can(ctx, 'transactions.create')) {
        return err('AUTHZ_FORBIDDEN', 'No tiene permiso para crear actividades.');
      }

      if (!data?.name?.trim()) {
        return err('activity/missing-name', 'El nombre de la actividad es obligatorio.', 'name');
      }
      if (!data?.startDate || !data?.endDate) {
        return err('activity/missing-dates', 'Las fechas de inicio y fin son obligatorias.');
      }
      // R19.2: end_date >= start_date
      if (data.endDate < data.startDate) {
        return err('activity/invalid-dates', 'La fecha de fin debe ser igual o posterior a la fecha de inicio.', 'endDate');
      }

      const client = getClient();
      const { data: row, error } = await client
        .from('activities')
        .insert({
          committee_id: ctx.committeeId,
          name: data.name.trim(),
          start_date: data.startDate,
          end_date: data.endDate,
          objective: data.objective ?? null,
          responsible: data.responsible ?? null,
          description: data.description ?? null,
          status: data.status ?? 'planeada',
        })
        .select('id')
        .single();

      if (error || !row) {
        return err('activity/create-failed', `No se pudo crear la actividad: ${error?.message ?? 'error desconocido'}.`);
      }

      return ok({ activityId: (row as { id: UUID }).id });
    },

    async updateStatus(ctx, activityId, status) {
      if (!can(ctx, 'committee.manage') && !can(ctx, 'transactions.create')) {
        return err('AUTHZ_FORBIDDEN', 'No tiene permiso para actualizar actividades.');
      }
      if (!ACTIVITY_STATUSES.includes(status)) {
        return err('activity/invalid-status', 'Estado de actividad no válido.', 'status');
      }

      const client = getClient();
      const { error } = await client
        .from('activities')
        .update({ status })
        .eq('id', activityId)
        .eq('committee_id', ctx.committeeId);

      if (error) return err('activity/update-failed', `No se pudo actualizar la actividad: ${error.message}.`);
      return ok(undefined);
    },

    async associateTransaction(ctx, activityId, transactionId) {
      if (!can(ctx, 'transactions.create')) {
        return err('AUTHZ_FORBIDDEN', 'No tiene permiso para asociar movimientos.');
      }

      const client = getClient();

      // R20.2: activity must not be 'cerrada'
      const { data: act } = await client.from('activities').select('status').eq('id', activityId).eq('committee_id', ctx.committeeId).single();
      if (!act) return err('activity/not-found', 'La actividad indicada no existe.');
      if ((act as { status: string }).status === 'cerrada') {
        return err('activity/closed', 'No se pueden asociar movimientos a una actividad cerrada.');
      }

      const { error } = await client
        .from('financial_transactions')
        .update({ activity_id: activityId })
        .eq('id', transactionId)
        .eq('committee_id', ctx.committeeId);

      if (error) return err('activity/associate-failed', `No se pudo asociar el movimiento: ${error.message}.`);
      return ok(undefined);
    },

    async computeResult(ctx, activityId) {
      if (!can(ctx, 'transactions.read')) {
        return err('AUTHZ_FORBIDDEN', 'No tiene permiso para consultar el resultado.');
      }
      const client = getClient();
      return ok(await getResult(client, activityId, ctx.committeeId));
    },

    async closeCut(ctx, activityId) {
      if (!can(ctx, 'committee.manage') && !can(ctx, 'transactions.approve')) {
        return err('AUTHZ_FORBIDDEN', 'No tiene permiso para cerrar actividades.');
      }

      const client = getClient();

      const { data: act } = await client.from('activities').select('status').eq('id', activityId).eq('committee_id', ctx.committeeId).single();
      if (!act) return err('activity/not-found', 'La actividad indicada no existe.');

      const currentStatus = (act as { status: string }).status;
      // R21.1: only from 'finalizada'
      if (currentStatus !== 'finalizada') {
        return err('activity/invalid-status', `Solo se puede cerrar una actividad en estado "finalizada" (estado actual: ${currentStatus}).`);
      }

      const summary = await getResult(client, activityId, ctx.committeeId);

      const { error } = await client
        .from('activities')
        .update({ status: 'cerrada' })
        .eq('id', activityId)
        .eq('committee_id', ctx.committeeId);

      if (error) return err('activity/close-failed', `No se pudo cerrar la actividad: ${error.message}.`);

      return ok({ summary });
    },

    async getDetail(ctx, activityId) {
      if (!can(ctx, 'transactions.read') && !can(ctx, 'members.read') && !can(ctx, 'committee.manage')) {
        return err('AUTHZ_FORBIDDEN', 'No tiene permiso para consultar actividades.');
      }
      const client = getClient();
      const { data: act } = await client
        .from('activities')
        .select('id, name, start_date, end_date, objective, responsible, status, finalized_at')
        .eq('id', activityId)
        .eq('committee_id', ctx.committeeId)
        .maybeSingle();
      if (!act) return err('activity/not-found', 'La actividad indicada no existe.');
      const a = act as {
        id: UUID; name: string; start_date: string; end_date: string; objective: string | null;
        responsible: string | null; status: string; finalized_at: string | null;
      };

      const res = await loadMovements(client, activityId, ctx.committeeId);
      if ('error' in res) return err('activity/movements-failed', `No se pudieron cargar los movimientos: ${res.error}.`);

      return ok({
        id: a.id,
        name: a.name,
        startDate: a.start_date,
        endDate: a.end_date,
        objective: a.objective,
        responsible: a.responsible,
        status: a.status,
        finalizedAt: a.finalized_at,
        locked: LOCKED_STATUSES.includes(a.status),
        movements: res.movements,
        summary: res.summary,
      });
    },

    async addMovement(ctx, activityId, data) {
      if (!can(ctx, 'transactions.create') && !can(ctx, 'committee.manage')) {
        return err('AUTHZ_FORBIDDEN', 'No tiene permiso para registrar movimientos de actividades.');
      }
      if (data?.type !== 'income' && data?.type !== 'expense') {
        return err('activity/invalid-type', 'El tipo de movimiento no es válido.', 'type');
      }
      const amountCheck = validateExpenseAmount(data?.amount);
      if (!amountCheck.ok) {
        return err('activity/invalid-amount', 'El monto debe ser mayor a 0 y tener como máximo 2 decimales.', 'amount');
      }
      if (!data?.date || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
        return err('activity/invalid-date', 'La fecha del movimiento es obligatoria.', 'date');
      }
      const concept = (data?.concept ?? '').trim();
      if (concept.length < 1 || concept.length > 200) {
        return err('activity/invalid-concept', 'El concepto es obligatorio (máximo 200 caracteres).', 'concept');
      }

      const client = getClient();
      const lock = await assertEditable(client, activityId, ctx.committeeId);
      if (lock) return lock as Result<{ movementId: UUID }>;

      const { data: row, error } = await client
        .from('activity_movements')
        .insert({
          committee_id: ctx.committeeId,
          activity_id: activityId,
          type: data.type,
          amount: amountCheck.value,
          movement_date: data.date,
          concept,
          category_id: data.categoryId ?? null,
          created_by: ctx.userId,
        })
        .select('id')
        .single();
      if (error || !row) {
        return err('activity/movement-failed', `No se pudo registrar el movimiento: ${error?.message ?? 'error desconocido'}.`);
      }
      return ok({ movementId: (row as { id: UUID }).id });
    },

    async deleteMovement(ctx, movementId) {
      if (!can(ctx, 'transactions.create') && !can(ctx, 'committee.manage')) {
        return err('AUTHZ_FORBIDDEN', 'No tiene permiso para eliminar movimientos de actividades.');
      }
      const client = getClient();
      const { data: mov } = await client
        .from('activity_movements')
        .select('activity_id')
        .eq('id', movementId)
        .eq('committee_id', ctx.committeeId)
        .maybeSingle();
      if (!mov) return err('activity/movement-not-found', 'El movimiento indicado no existe.');

      const lock = await assertEditable(client, (mov as { activity_id: UUID }).activity_id, ctx.committeeId);
      if (lock) return lock as Result<void>;

      const { error } = await client
        .from('activity_movements')
        .delete()
        .eq('id', movementId)
        .eq('committee_id', ctx.committeeId);
      if (error) return err('activity/movement-delete-failed', `No se pudo eliminar el movimiento: ${error.message}.`);
      return ok(undefined);
    },

    async finalize(ctx, activityId) {
      // Finalizar = pasar a caja: lo hacen quienes aprueban transacciones.
      if (!can(ctx, 'transactions.approve') && !can(ctx, 'committee.manage')) {
        return err('AUTHZ_FORBIDDEN', 'No tiene permiso para finalizar actividades.');
      }
      const client = getClient();

      const { data: act } = await client
        .from('activities')
        .select('id, name, status')
        .eq('id', activityId)
        .eq('committee_id', ctx.committeeId)
        .maybeSingle();
      if (!act) return err('activity/not-found', 'La actividad indicada no existe.');
      const a = act as { id: UUID; name: string; status: string };
      if (LOCKED_STATUSES.includes(a.status)) {
        return err('activity/already-finalized', 'Esta actividad ya fue finalizada.');
      }

      const res = await loadMovements(client, activityId, ctx.committeeId);
      if ('error' in res) return err('activity/movements-failed', `No se pudieron cargar los movimientos: ${res.error}.`);
      const { incomeTotal, expenseTotal } = res.summary;

      let incomeTxId: UUID | null = null;
      let expenseTxId: UUID | null = null;

      if (isPositive(incomeTotal) || isPositive(expenseTotal)) {
        const { data: account } = await client
          .from('financial_accounts')
          .select('id')
          .eq('committee_id', ctx.committeeId)
          .eq('type', 'caja_general')
          .eq('status', 'active')
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (!account) {
          return err('activity/no-cash-account', 'No hay una caja principal activa para registrar el resultado de la actividad.');
        }
        const accountId = (account as { id: UUID }).id;

        const categoryId = await findOrCreateCategory(client, ctx.committeeId);
        if (!categoryId) return err('activity/category-failed', 'No se pudo preparar la categoría "Actividades".');

        // Contexto de sistema: la autorización ya se validó arriba (aprobar).
        // Presidente/secretario aprueban pero no tienen transactions.create, así
        // que se eleva solo para generar estas transacciones automáticas.
        const sysCtx: Ctx = {
          ...ctx,
          permissions: Array.from(new Set([...ctx.permissions, 'transactions.create', 'transactions.approve'])),
        };
        const finance = createFinanceService({ client });
        const date = new Date().toISOString().slice(0, 10);

        if (isPositive(incomeTotal)) {
          const r = await finance.registerIncome(sysCtx, {
            accountId,
            categoryId,
            activityId,
            amount: incomeTotal,
            date,
            description: `Actividad: ${a.name} — ingresos`,
            sourceType: 'activity',
            sourceId: activityId,
            paymentMethod: 'efectivo',
          });
          if (!r.ok) return err('activity/income-failed', `No se pudo registrar el ingreso en caja: ${r.error.message}.`);
          incomeTxId = r.value.transactionId;
        }

        if (isPositive(expenseTotal)) {
          const r = await finance.registerExpense(sysCtx, {
            accountId,
            categoryId,
            activityId,
            amount: expenseTotal,
            date,
            beneficiary: a.name,
            description: `Actividad: ${a.name} — gastos`,
            paymentMethod: 'efectivo',
            sourceType: 'activity',
            sourceId: activityId,
          });
          if (!r.ok) {
            // Revierte el ingreso (aún en borrador) para no dejar un paso a caja parcial.
            if (incomeTxId) await finance.cancelDraft(sysCtx, incomeTxId);
            return err('activity/expense-failed', `No se pudo registrar el gasto en caja: ${r.error.message}.`);
          }
          expenseTxId = r.value.transactionId;
        }

        // Entran aprobadas directamente.
        for (const txId of [incomeTxId, expenseTxId]) {
          if (!txId) continue;
          const ap = await finance.approve(sysCtx, txId);
          if (!ap.ok) {
            return err('activity/approve-failed', `Se registraron los movimientos en caja pero no se pudieron aprobar: ${ap.error.message}. Apruébalos desde Finanzas.`);
          }
        }
      }

      const { error } = await client
        .from('activities')
        .update({
          status: 'finalizada',
          finalized_at: new Date().toISOString(),
          finalized_by: ctx.userId,
          income_transaction_id: incomeTxId,
          expense_transaction_id: expenseTxId,
        })
        .eq('id', activityId)
        .eq('committee_id', ctx.committeeId);
      if (error) return err('activity/finalize-failed', `Se pasó a caja pero no se pudo marcar la actividad como finalizada: ${error.message}.`);

      return ok({ summary: res.summary });
    },
  };

  /** Movimientos de la actividad con nombres de categoría y totales. */
  async function loadMovements(
    client: SupabaseClient,
    activityId: UUID,
    committeeId: UUID,
  ): Promise<{ movements: ActivityMovementRow[]; summary: ActivityResult } | { error: string }> {
    const { data, error } = await client
      .from('activity_movements')
      .select('id, type, amount, movement_date, concept, category_id')
      .eq('committee_id', committeeId)
      .eq('activity_id', activityId)
      .order('movement_date', { ascending: false })
      .order('created_at', { ascending: false });
    if (error) return { error: error.message };

    const raw = (data ?? []) as {
      id: UUID; type: ActivityMovementType; amount: string | number; movement_date: string;
      concept: string; category_id: UUID | null;
    }[];

    const catIds = [...new Set(raw.map((r) => r.category_id).filter(Boolean))] as UUID[];
    const catName = new Map<string, string>();
    if (catIds.length > 0) {
      const { data: cats } = await client.from('transaction_categories').select('id, name').in('id', catIds);
      for (const c of (cats ?? []) as { id: UUID; name: string }[]) catName.set(c.id, c.name);
    }

    let income: Money = ZERO;
    let expense: Money = ZERO;
    const movements: ActivityMovementRow[] = raw.map((r) => {
      const amount = add(ZERO, String(r.amount));
      if (r.type === 'income') income = add(income, amount);
      else expense = add(expense, amount);
      return {
        id: r.id,
        type: r.type,
        amount,
        date: r.movement_date,
        concept: r.concept,
        categoryName: r.category_id ? (catName.get(r.category_id) ?? null) : null,
      };
    });

    return {
      movements,
      summary: { incomeTotal: income, expenseTotal: expense, netResult: subtract(income, expense) },
    };
  }

  /** Devuelve un error si la actividad no existe o ya está finalizada; null si es editable. */
  async function assertEditable(client: SupabaseClient, activityId: UUID, committeeId: UUID): Promise<Result<never> | null> {
    const { data: act } = await client
      .from('activities')
      .select('status')
      .eq('id', activityId)
      .eq('committee_id', committeeId)
      .maybeSingle();
    if (!act) return err('activity/not-found', 'La actividad indicada no existe.');
    if (LOCKED_STATUSES.includes((act as { status: string }).status)) {
      return err('activity/locked', 'La actividad ya fue finalizada; no admite más movimientos.');
    }
    return null;
  }

  /** Categoría "Actividades" del comité (find-or-create). */
  async function findOrCreateCategory(client: SupabaseClient, committeeId: UUID): Promise<UUID | null> {
    const { data: cat } = await client
      .from('transaction_categories')
      .select('id')
      .eq('committee_id', committeeId)
      .eq('name', ACTIVITY_CATEGORY_NAME)
      .maybeSingle();
    if (cat) return (cat as { id: UUID }).id;
    const { data: created } = await client
      .from('transaction_categories')
      .insert({ committee_id: committeeId, name: ACTIVITY_CATEGORY_NAME })
      .select('id')
      .maybeSingle();
    return created ? (created as { id: UUID }).id : null;
  }
}
