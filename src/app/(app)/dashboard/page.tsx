import { createSupabaseServerClient, createSupabaseAdminClient } from '@/lib/supabase/server';
import { createDashboardService } from '@/server/dashboard-service';

import { MonthSelect } from './month-select';

export const dynamic = 'force-dynamic';

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

function IndicatorCard({
  label,
  value,
  sub,
  valueClassName,
}: {
  label: string;
  value: string;
  sub?: string;
  /** Clases extra para el valor (p. ej. color verde/rojo). */
  valueClassName?: string;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-gray-200 p-4 dark:border-gray-800">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</p>
      <p className={['text-2xl font-bold tabular-nums', valueClassName].filter(Boolean).join(' ')}>{value}</p>
      {sub ? <p className="text-xs text-gray-400 dark:text-gray-500">{sub}</p> : null}
    </div>
  );
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const { mes } = await searchParams;
  const parsedMonth = Number(mes);
  const selectedMonth =
    Number.isInteger(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12
      ? parsedMonth
      : new Date().getMonth() + 1;

  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return (
      <section className="flex flex-col gap-4">
        <h1 className="text-xl font-bold">Panel</h1>
        <p className="text-sm text-gray-600 dark:text-gray-300">Bienvenido a SAC. Inicia sesión para continuar.</p>
      </section>
    );
  }

  const { data: cu } = await supabase.from('committee_users').select('committee_id').eq('user_id', user.id).eq('status', 'active').single();

  if (!cu) {
    return (
      <section className="flex flex-col gap-4">
        <h1 className="text-xl font-bold">Panel</h1>
        <p className="text-sm text-gray-600 dark:text-gray-300">No perteneces a ningún comité activo.</p>
      </section>
    );
  }

  const ctx = { userId: user.id, committeeId: (cu as { committee_id: string }).committee_id, permissions: [], isSuperAdmin: false };
  const indicators = await createDashboardService({ client: createSupabaseAdminClient() }).getIndicators(ctx, selectedMonth);

  if (!indicators.ok) {
    return (
      <section className="flex flex-col gap-4">
        <h1 className="text-xl font-bold">Panel</h1>
        <p role="alert" className="text-sm text-red-600">No se pudieron cargar los indicadores.</p>
      </section>
    );
  }

  const d = indicators.value;
  const netPositive = !d.monthNetResult.startsWith('-');

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Panel · {MONTH_NAMES[selectedMonth - 1]}</h1>
        <MonthSelect value={selectedMonth} />
      </div>

      {/* Saldo consolidado (estado actual, independiente del mes) */}
      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-gray-500">Saldo consolidado</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <IndicatorCard label="Saldo consolidado" value={`$${d.consolidatedBalance}`} />
        </div>
      </div>

      {/* Financial summary (del mes seleccionado) */}
      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-gray-500">Finanzas</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <IndicatorCard label="Ingresos del mes" value={`$${d.monthIncomeTotal}`} />
          <IndicatorCard label="Egresos del mes" value={`$${d.monthExpenseTotal}`} />
          <IndicatorCard
            label="Resultado del mes"
            value={`${netPositive ? '+' : ''}$${d.monthNetResult}`}
            sub={netPositive ? 'Superávit' : 'Déficit'}
            valueClassName={netPositive ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}
          />
        </div>
      </div>

      {/* Per-account balances: solo si hay más de una cuenta activa (con una
          sola, su saldo ya es el consolidado y la sección sería redundante). */}
      {d.accountBalances.length > 1 ? (
        <div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-gray-500">Cuentas</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {d.accountBalances.map((a) => (
              <IndicatorCard key={a.accountId} label={a.name} value={`$${a.balance}`} />
            ))}
          </div>
        </div>
      ) : null}

      {/* Bonus metrics (del mes seleccionado) */}
      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-gray-500">Bonos</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <IndicatorCard label="Cobrado del mes" value={`$${d.bonusCollectedAmount}`} />
          <IndicatorCard label="Esperado del mes" value={`$${d.bonusExpectedAmount}`} />
          <IndicatorCard label="Pendiente de cobro" value={`$${d.bonusPendingAmount}`} />
          <IndicatorCard label="Premio entregado" value={`$${d.bonusPrizeDeliveredAmount}`} />
        </div>
      </div>
    </section>
  );
}
