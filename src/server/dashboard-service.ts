import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import type { Ctx, Money, Result } from '@/domain/types';
import { ok } from '@/domain/types';
import { add, subtract, greaterThanOrEqual, ZERO } from '@/domain/money';

import { createSupabaseAdminClient } from '@/lib/supabase/server';

export interface AccountBalance { accountId: string; name: string; balance: Money; }

export interface DashboardIndicators {
  consolidatedBalance: Money;
  accountBalances: AccountBalance[];
  monthIncomeTotal: Money;
  monthExpenseTotal: Money;
  monthNetResult: Money;
  activeMembersCount: number;
  /** Cobrado de bonos del mes seleccionado (números pagados × aportación). */
  bonusCollectedAmount: Money;
  /** Esperado de bonos del mes (total de números × aportación). */
  bonusExpectedAmount: Money;
  /** Pendiente de cobro del mes (esperado − cobrado). */
  bonusPendingAmount: Money;
  /** Premios entregados en el mes seleccionado. */
  bonusPrizeDeliveredAmount: Money;
}

export interface DashboardServiceDeps { client?: SupabaseClient; }

export function createDashboardService(deps: DashboardServiceDeps = {}) {
  const getClient = () => deps.client ?? createSupabaseAdminClient();

  return {
    async getIndicators(ctx: Ctx, selectedMonth?: number): Promise<Result<DashboardIndicators>> {
      const client = getClient();
      const cid = ctx.committeeId;
      // Mes seleccionado (1–12); por defecto el mes actual.
      const month = Number.isInteger(selectedMonth) && selectedMonth! >= 1 && selectedMonth! <= 12
        ? (selectedMonth as number)
        : new Date().getMonth() + 1;

      // account balances via derived_balance view
      const { data: accounts } = await client
        .from('account_derived_balances')
        .select('account_id, name, derived_balance')
        .eq('committee_id', cid)
        .eq('status', 'active');

      const accountBalances: AccountBalance[] = (accounts ?? []).map((a: Record<string, unknown>) => ({
        accountId: a.account_id as string,
        name: a.name as string,
        balance: String(a.derived_balance ?? '0.00') as Money,
      }));
      const consolidatedBalance = accountBalances.reduce((sum, a) => add(sum, a.balance), ZERO);

      // Rango del mes SELECCIONADO (año en curso). El dropdown del panel
      // gobierna todos los indicadores por mes (finanzas y bonos).
      const year = new Date().getFullYear();
      const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
      const nextMonth = new Date(year, month, 1); // month es 1–12 ⇒ primer día del mes siguiente
      const monthEnd = new Date(nextMonth.getTime() - 1).toISOString().slice(0, 10);

      // Total del mes por tipo. Incluye transacciones 'draft' y 'posted' porque
      // ambas afectan el saldo (el apunte de ledger se crea al registrar), que
      // es lo que muestra la sección Finanzas; solo se excluyen las anuladas
      // ('reversed'). El monto por transacción se deriva de sus apuntes como
      // max(créditos, |débitos|) para no duplicar en casos multi-apunte.
      const getMonthTotal = async (type: 'income' | 'expense'): Promise<Money> => {
        const { data: txs } = await client
          .from('financial_transactions')
          .select('id')
          .eq('committee_id', cid)
          .eq('type', type)
          .neq('status', 'reversed')
          .gte('transaction_date', monthStart)
          .lte('transaction_date', monthEnd);

        const ids = (txs ?? []).map((t: { id: string }) => t.id);
        if (!ids.length) return ZERO;

        const { data: entries } = await client
          .from('ledger_entries')
          .select('transaction_id, amount')
          .in('transaction_id', ids)
          .eq('committee_id', cid);

        // Agrupa por transacción: créditos (positivos) y débitos (|negativos|).
        const credits = new Map<string, Money>();
        const debits = new Map<string, Money>();
        for (const e of (entries ?? []) as { transaction_id: string; amount: string | number }[]) {
          const raw = String(e.amount);
          if (raw.startsWith('-')) {
            debits.set(e.transaction_id, add(debits.get(e.transaction_id) ?? ZERO, raw.slice(1)));
          } else {
            credits.set(e.transaction_id, add(credits.get(e.transaction_id) ?? ZERO, raw));
          }
        }

        let total = ZERO;
        for (const id of ids) {
          const c = credits.get(id) ?? ZERO;
          const d = debits.get(id) ?? ZERO;
          // El monto del movimiento es el mayor de ambos lados.
          total = add(total, greaterThanOrEqual(c, d) ? c : d);
        }
        return total;
      };

      const [monthIncomeTotal, monthExpenseTotal] = await Promise.all([
        getMonthTotal('income'),
        getMonthTotal('expense'),
      ]);
      const monthNetResult = subtract(monthIncomeTotal, monthExpenseTotal);

      const { count: activeMembersCount } = await client
        .from('members')
        .select('id', { count: 'exact', head: true })
        .eq('committee_id', cid)
        .eq('status', 'activo');

      // ── Bonos del mes seleccionado (modelo actual: bonus_number_ledger) ──────
      // Cobrado = números con pagos[mes]=true × monthly_amount (por campaña).
      // Esperado = total de números × monthly_amount. Premio entregado = suma de
      // monthly_prize de campañas con entrega registrada ese mes.
      const monthKey = String(month);

      const { data: campaigns } = await client
        .from('bonus_campaigns')
        .select('id, monthly_amount, monthly_prize')
        .eq('committee_id', cid);

      let bonusCollectedAmount = ZERO;
      let bonusExpectedAmount = ZERO;
      let bonusPrizeDeliveredAmount = ZERO;

      for (const c of (campaigns ?? []) as {
        id: string; monthly_amount: string | number; monthly_prize: string | number;
      }[]) {
        const monthlyAmount = String(c.monthly_amount);

        const { data: ledger } = await client
          .from('bonus_number_ledger')
          .select('pagos')
          .eq('committee_id', cid)
          .eq('campaign_id', c.id);

        const rows = (ledger ?? []) as { pagos: Record<string, boolean> | null }[];
        const totalNumbers = rows.length;
        let paidCount = 0;
        for (const r of rows) if (r.pagos?.[monthKey]) paidCount += 1;

        for (let i = 0; i < paidCount; i++) bonusCollectedAmount = add(bonusCollectedAmount, monthlyAmount);
        for (let i = 0; i < totalNumbers; i++) bonusExpectedAmount = add(bonusExpectedAmount, monthlyAmount);

        // ¿Hay entrega de premio registrada para este mes en esta campaña?
        const { count: deliveryCount } = await client
          .from('bonus_prize_deliveries')
          .select('id', { count: 'exact', head: true })
          .eq('committee_id', cid)
          .eq('campaign_id', c.id)
          .eq('month', month);
        if ((deliveryCount ?? 0) > 0) {
          bonusPrizeDeliveredAmount = add(bonusPrizeDeliveredAmount, String(c.monthly_prize));
        }
      }

      const bonusPendingAmount = subtract(bonusExpectedAmount, bonusCollectedAmount);

      return ok({
        consolidatedBalance,
        accountBalances,
        monthIncomeTotal,
        monthExpenseTotal,
        monthNetResult,
        activeMembersCount: activeMembersCount ?? 0,
        bonusCollectedAmount,
        bonusExpectedAmount,
        bonusPendingAmount,
        bonusPrizeDeliveredAmount,
      });
    },
  };
}
