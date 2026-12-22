'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

import type { UUID } from '@/domain/types';
import type { ActivityDetail, ActivityMovementType } from '@/server/activity-service';
import {
  addActivityMovementAction,
  deleteActivityMovementAction,
  finalizeActivityAction,
} from '@/server/actions/community-actions';
import { FabModal } from '@/components/ui/fab-modal';
import { TrashIcon } from '@/components/ui/icons';
import { todayIso } from '@/lib/date';

import { ListPager } from '../../finanzas/transaction-list';

const PAGE_SIZE = 20;

const TYPE_FILTERS = [
  { id: 'all', label: 'Todos' },
  { id: 'income', label: 'Ingresos' },
  { id: 'expense', label: 'Gastos' },
] as const;
type TypeFilter = (typeof TYPE_FILTERS)[number]['id'];

interface CategoryOption { id: UUID; name: string; }

function SummaryCard({ label, value, valueClassName }: { label: string; value: string; valueClassName?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-gray-200 p-4 dark:border-gray-800">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</p>
      <p className={['text-2xl font-bold tabular-nums', valueClassName].filter(Boolean).join(' ')}>{value}</p>
    </div>
  );
}

/**
 * Control de ingresos y gastos de una actividad. Mientras no esté finalizada,
 * los movimientos se registran aquí sin afectar la caja. "Finalizar" pasa los
 * totales a la caja principal (aprobados) y bloquea la actividad.
 */
export function ActivityDetailView({
  activity,
  categories,
  canCreate,
  canFinalize,
}: {
  activity: ActivityDetail;
  categories: CategoryOption[];
  /** transactions.create: registrar/eliminar movimientos. */
  canCreate: boolean;
  /** transactions.approve: finalizar (pasar a caja). */
  canFinalize: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [filter, setFilter] = useState<TypeFilter>('all');
  const [page, setPage] = useState(1);

  const { summary, locked } = activity;
  const netPositive = !summary.netResult.startsWith('-');

  const filtered = useMemo(
    () => (filter === 'all' ? activity.movements : activity.movements.filter((m) => m.type === filter)),
    [activity.movements, filter],
  );
  useEffect(() => { setPage(1); }, [filter, activity.movements]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function removeMovement(id: UUID, concept: string) {
    if (!window.confirm(`¿Eliminar el movimiento "${concept}"?`)) return;
    setError(null); setMessage(null);
    startTransition(async () => {
      try {
        const r = await deleteActivityMovementAction(activity.id, id);
        if (!r.ok) { setError(r.error.message); return; }
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'No se pudo eliminar el movimiento.');
      }
    });
  }

  function finalize() {
    const ok = window.confirm(
      `¿Finalizar "${activity.name}"?\n\n` +
      `Se registrarán en la caja principal:\n` +
      `• Ingresos: $${summary.incomeTotal}\n` +
      `• Gastos: $${summary.expenseTotal}\n` +
      `• Resultado: $${summary.netResult}\n\n` +
      `Después ya no se podrán agregar ni eliminar movimientos.`,
    );
    if (!ok) return;
    setError(null); setMessage(null);
    startTransition(async () => {
      try {
        const r = await finalizeActivityAction(activity.id);
        if (!r.ok) { setError(r.error.message); return; }
        setMessage('Actividad finalizada. Los totales ya se reflejan en la caja principal.');
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'No se pudo finalizar la actividad.');
      }
    });
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Estado respecto a la caja */}
      {locked ? (
        <p className="rounded-xl bg-green-50 px-4 py-3 text-sm text-green-800 dark:bg-green-900/20 dark:text-green-300">
          Actividad finalizada{activity.finalizedAt ? ` el ${activity.finalizedAt.slice(0, 10)}` : ''}. Sus totales ya se pasaron a la caja principal.
        </p>
      ) : (
        <p className="rounded-xl bg-yellow-50 px-4 py-3 text-sm text-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-300">
          Estos movimientos aún no afectan la caja. Se reflejarán en la caja principal al finalizar la actividad.
        </p>
      )}

      {/* Totales */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <SummaryCard label="Ingresos" value={`$${summary.incomeTotal}`} valueClassName="text-green-700 dark:text-green-400" />
        <SummaryCard label="Gastos" value={`$${summary.expenseTotal}`} valueClassName="text-red-700 dark:text-red-400" />
        <SummaryCard
          label="Resultado"
          value={`${netPositive ? '+' : ''}$${summary.netResult}`}
          valueClassName={netPositive ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}
        />
      </div>

      {!locked && canFinalize ? (
        <button
          type="button"
          onClick={finalize}
          disabled={isPending}
          className="min-h-touch w-fit rounded-lg bg-brand px-4 py-2 text-base font-semibold text-brand-fg hover:opacity-90 disabled:opacity-60"
        >
          {isPending ? 'Procesando…' : 'Finalizar actividad'}
        </button>
      ) : null}

      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
      {message ? <p role="status" className="text-sm text-green-700 dark:text-green-400">{message}</p> : null}

      {/* Movimientos */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-sm font-semibold uppercase tracking-wide text-gray-500">Movimientos</h2>
          {TYPE_FILTERS.map((f) => {
            const isActive = f.id === filter;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                aria-pressed={isActive}
                className={[
                  'min-h-touch rounded-full border px-3 py-1 text-sm font-medium',
                  isActive
                    ? 'border-brand bg-brand/10 text-brand'
                    : 'border-gray-300 text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800',
                ].join(' ')}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        {filtered.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
            {activity.movements.length === 0
              ? (canCreate && !locked ? 'Aún no hay movimientos. Usa el botón + para registrar el primero.' : 'Aún no hay movimientos.')
              : 'No hay movimientos de este tipo.'}
          </p>
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {pageItems.map((m) => (
                <li key={m.id} className="flex items-start justify-between gap-3 rounded-2xl border border-gray-200 p-4 dark:border-gray-800">
                  <div className="flex flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{m.concept}</span>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${m.type === 'income' ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300' : 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'}`}>
                        {m.type === 'income' ? 'Ingreso' : 'Gasto'}
                      </span>
                      {m.categoryName ? (
                        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                          {m.categoryName}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-sm text-gray-500 dark:text-gray-400">{m.date}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`text-base font-bold tabular-nums ${m.type === 'income' ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>
                      {m.type === 'income' ? '+' : '−'}${m.amount}
                    </span>
                    {canCreate && !locked ? (
                      <button
                        type="button"
                        onClick={() => removeMovement(m.id, m.concept)}
                        disabled={isPending}
                        aria-label={`Eliminar ${m.concept}`}
                        title="Eliminar"
                        className="rounded-lg border border-red-300 p-1.5 text-red-700 hover:bg-red-50 disabled:opacity-60 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                      >
                        <TrashIcon />
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
            <ListPager page={safePage} pageCount={pageCount} onPage={setPage} />
          </>
        )}
      </div>

      {canCreate && !locked ? (
        <FabModal label="Agregar movimiento" title="Nuevo movimiento de la actividad">
          {(close) => <MovementForm activityId={activity.id} categories={categories} onDone={close} />}
        </FabModal>
      ) : null}
    </div>
  );
}

/** Formulario de ingreso/gasto de la actividad. */
function MovementForm({
  activityId,
  categories,
  onDone,
}: {
  activityId: UUID;
  categories: CategoryOption[];
  onDone: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<ActivityMovementType>('income');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [concept, setConcept] = useState('');
  const [categoryId, setCategoryId] = useState('');

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const r = await addActivityMovementAction(activityId, {
          type,
          amount,
          date,
          concept,
          categoryId: categoryId ? (categoryId as UUID) : null,
        });
        if (!r.ok) { setError(r.error.message); return; }
        router.refresh();
        onDone();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo registrar el movimiento.');
      }
    });
  }

  const inputClass =
    'min-h-touch w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base disabled:opacity-60 dark:border-gray-700 dark:bg-gray-900';

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <fieldset className="flex gap-2">
        <legend className="mb-1 text-sm font-medium">Tipo</legend>
        {(['income', 'expense'] as const).map((t) => (
          <label
            key={t}
            className={[
              'flex flex-1 cursor-pointer items-center justify-center rounded-lg border px-3 py-2 text-sm font-medium',
              type === t
                ? t === 'income'
                  ? 'border-green-500 bg-green-50 text-green-800 dark:bg-green-900/30 dark:text-green-300'
                  : 'border-red-500 bg-red-50 text-red-800 dark:bg-red-900/30 dark:text-red-300'
                : 'border-gray-300 text-gray-600 dark:border-gray-700 dark:text-gray-300',
            ].join(' ')}
          >
            <input
              type="radio"
              name="movement-type"
              value={t}
              checked={type === t}
              onChange={() => setType(t)}
              className="sr-only"
            />
            {t === 'income' ? 'Ingreso' : 'Gasto'}
          </label>
        ))}
      </fieldset>

      <label className="flex flex-col gap-1 text-sm font-medium">
        Concepto
        <input
          value={concept}
          onChange={(e) => setConcept(e.target.value)}
          required
          maxLength={200}
          placeholder={type === 'income' ? 'Ej. Venta de comida' : 'Ej. Compra de insumos'}
          disabled={isPending}
          className={inputClass}
        />
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Monto
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            type="number"
            inputMode="decimal"
            min="0.01"
            step="0.01"
            required
            disabled={isPending}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Fecha
          <input
            value={date}
            onChange={(e) => setDate(e.target.value)}
            type="date"
            required
            disabled={isPending}
            className={inputClass}
          />
        </label>
      </div>

      <label className="flex flex-col gap-1 text-sm font-medium">
        Categoría <span className="font-normal text-gray-400">(opcional)</span>
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          disabled={isPending}
          className={inputClass}
        >
          <option value="">Sin categoría</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </label>

      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}

      <button
        type="submit"
        disabled={isPending || concept.trim().length === 0 || amount.trim().length === 0}
        className="min-h-touch w-fit rounded-lg bg-brand px-4 py-2 text-base font-semibold text-brand-fg hover:opacity-90 disabled:opacity-60"
      >
        {isPending ? 'Guardando…' : 'Registrar movimiento'}
      </button>
    </form>
  );
}
