import Link from 'next/link';
import { notFound } from 'next/navigation';

import type { UUID } from '@/domain/types';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getActivityDetailAction } from '@/server/actions/community-actions';
import { resolvePagePerms } from '@/server/actions/page-perms';

import { ActivityDetailView } from './activity-detail-view';

export const dynamic = 'force-dynamic';

const STATUS_LABELS: Record<string, string> = {
  planeada: 'Planeada',
  activa: 'Activa',
  finalizada: 'Finalizada',
  cerrada: 'Cerrada',
};

/**
 * Detalle de una actividad: control de ingresos y gastos. Los movimientos no
 * afectan la caja hasta que la actividad se finaliza.
 */
export default async function ActivityDetailPage({
  params,
}: {
  params: Promise<{ activityId: string }>;
}) {
  const { activityId } = await params;
  const [detail, perms] = await Promise.all([
    getActivityDetailAction(activityId as UUID),
    resolvePagePerms(),
  ]);

  if (!detail.ok) {
    if (detail.error.code === 'activity/not-found') notFound();
    return (
      <p role="alert" className="text-sm text-red-600">
        {detail.error.message}
      </p>
    );
  }

  const a = detail.value;

  // Categorías para clasificar movimientos (opcional).
  const supabase = await createSupabaseServerClient();
  const { data: cats } = await supabase
    .from('transaction_categories')
    .select('id, name')
    .order('name', { ascending: true });
  const categories = (cats ?? []) as { id: UUID; name: string }[];

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link href="/actividades" className="text-sm font-medium text-brand hover:underline">
          ← Actividades
        </Link>
        <h1 className="text-xl font-bold">{a.name}</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {a.startDate} – {a.endDate} · Estado: {STATUS_LABELS[a.status] ?? a.status}
          {a.responsible ? ` · Responsable: ${a.responsible}` : ''}
        </p>
        {a.objective ? <p className="text-sm text-gray-600 dark:text-gray-300">{a.objective}</p> : null}
      </div>

      <ActivityDetailView
        activity={a}
        categories={categories}
        canCreate={perms.canCreateTransaction || perms.canManageCommittee}
        canFinalize={perms.canApproveTransaction || perms.canManageCommittee}
      />
    </section>
  );
}
