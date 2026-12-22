'use server';

import { revalidatePath } from 'next/cache';

import type { Ctx, Result, UUID } from '@/domain/types';
import { err } from '@/domain/types';

import { resolveActionCtx } from '@/server/actions/resolve-ctx';
import { createContributionService, type ContributionInput, type ContributionBatchInput } from '@/server/contribution-service';
import {
  createActivityService,
  type ActivityDetail,
  type ActivityInput,
  type ActivityMovementInput,
  type ActivityResult,
  type ActivityStatus,
} from '@/server/activity-service';
import { createCashClosingService } from '@/server/cash-closing-service';

async function resolveCtx(): Promise<Ctx | null> {
  return resolveActionCtx();
}

function unauth<T>(): Result<T> {
  return err('auth/unauthenticated', 'No hay una sesión de comité activa.');
}

// ── Contributions ─────────────────────────────────────────────────────────────

export async function registerContributionAction(data: ContributionInput): Promise<Result<{ contributionId: UUID }>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  const result = await createContributionService().register(ctx, data);
  if (result.ok) revalidatePath('/aportaciones');
  return result;
}

/** Registra la aportación de varios miembros a la vez y genera el ingreso a caja. */
export async function registerContributionsBatchAction(
  data: ContributionBatchInput,
): Promise<Result<{ count: number; total: string; transactionId: UUID | null }>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  const result = await createContributionService().registerBatch(ctx, data);
  if (result.ok) revalidatePath('/aportaciones');
  return result;
}

export async function confirmContributionAction(contributionId: UUID, transactionId: UUID): Promise<Result<void>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  const result = await createContributionService().confirmMonetary(ctx, contributionId, transactionId);
  if (result.ok) revalidatePath('/aportaciones');
  return result;
}

// ── Activities ────────────────────────────────────────────────────────────────

export async function createActivityAction(data: ActivityInput): Promise<Result<{ activityId: UUID }>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  const result = await createActivityService().create(ctx, data);
  if (result.ok) revalidatePath('/actividades');
  return result;
}

export async function updateActivityStatusAction(activityId: UUID, status: ActivityStatus): Promise<Result<void>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  const result = await createActivityService().updateStatus(ctx, activityId, status);
  if (result.ok) revalidatePath('/actividades');
  return result;
}

export async function closeActivityAction(activityId: UUID): Promise<Result<{ summary: unknown }>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  const result = await createActivityService().closeCut(ctx, activityId);
  if (result.ok) revalidatePath('/actividades');
  return result;
}

/** Revalida las vistas afectadas por movimientos/finalización de actividades. */
function revalidateActivity(activityId: UUID, includeCash = false): void {
  revalidatePath('/actividades');
  revalidatePath(`/actividades/${activityId}`);
  if (includeCash) {
    revalidatePath('/finanzas');
    revalidatePath('/dashboard');
  }
}

/** Detalle de la actividad: movimientos y totales. */
export async function getActivityDetailAction(activityId: UUID): Promise<Result<ActivityDetail>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  try {
    return await createActivityService().getDetail(ctx, activityId);
  } catch (e) {
    return err('activity/detail-failed', `No se pudo cargar la actividad: ${e instanceof Error ? e.message : 'error inesperado'}.`);
  }
}

/** Registra un ingreso/gasto de la actividad (no afecta caja hasta finalizar). */
export async function addActivityMovementAction(
  activityId: UUID,
  data: ActivityMovementInput,
): Promise<Result<{ movementId: UUID }>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  try {
    const result = await createActivityService().addMovement(ctx, activityId, data);
    if (result.ok) revalidateActivity(activityId);
    return result;
  } catch (e) {
    return err('activity/movement-failed', `No se pudo registrar el movimiento: ${e instanceof Error ? e.message : 'error inesperado'}.`);
  }
}

/** Elimina un movimiento de una actividad aún no finalizada. */
export async function deleteActivityMovementAction(activityId: UUID, movementId: UUID): Promise<Result<void>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  try {
    const result = await createActivityService().deleteMovement(ctx, movementId);
    if (result.ok) revalidateActivity(activityId);
    return result;
  } catch (e) {
    return err('activity/movement-delete-failed', `No se pudo eliminar el movimiento: ${e instanceof Error ? e.message : 'error inesperado'}.`);
  }
}

/** Finaliza la actividad y pasa sus totales a la caja principal. */
export async function finalizeActivityAction(activityId: UUID): Promise<Result<{ summary: ActivityResult }>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  try {
    const result = await createActivityService().finalize(ctx, activityId);
    if (result.ok) revalidateActivity(activityId, true);
    return result;
  } catch (e) {
    return err('activity/finalize-failed', `No se pudo finalizar la actividad: ${e instanceof Error ? e.message : 'error inesperado'}.`);
  }
}

// ── Cash Closings ─────────────────────────────────────────────────────────────

export async function openCashClosingAction(accountId: UUID, period: string): Promise<Result<{ closingId: UUID }>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  const result = await createCashClosingService().open(ctx, accountId, period);
  if (result.ok) revalidatePath('/cortes');
  return result;
}

export async function captureRealBalanceAction(closingId: UUID, realBalance: string): Promise<Result<void>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  const result = await createCashClosingService().captureReal(ctx, closingId, realBalance);
  if (result.ok) revalidatePath('/cortes');
  return result;
}

export async function reviewCashClosingAction(closingId: UUID): Promise<Result<void>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  const result = await createCashClosingService().review(ctx, closingId);
  if (result.ok) revalidatePath('/cortes');
  return result;
}

export async function approveCashClosingAction(closingId: UUID): Promise<Result<void>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  const result = await createCashClosingService().approve(ctx, closingId);
  if (result.ok) revalidatePath('/cortes');
  return result;
}

export async function closeCashClosingAction(closingId: UUID): Promise<Result<void>> {
  const ctx = await resolveCtx();
  if (!ctx) return unauth();
  const result = await createCashClosingService().close(ctx, closingId);
  if (result.ok) revalidatePath('/cortes');
  return result;
}
