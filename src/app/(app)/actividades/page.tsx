

import Link from 'next/link';

import { createSupabaseServerClient } from '@/lib/supabase/server';
import { resolvePagePerms } from '@/server/actions/page-perms';
import { ActivityForm } from './activity-form';

export const dynamic = 'force-dynamic';

const STATUS_LABELS: Record<string, string> = { planeada: 'Planeada', activa: 'Activa', finalizada: 'Finalizada', cerrada: 'Cerrada' };

export default async function ActividadesPage() {
  const supabase = await createSupabaseServerClient();
  const perms = await resolvePagePerms();
  const { data } = await supabase.from('activities').select('id, name, start_date, end_date, status').order('start_date', { ascending: false }).limit(50);

  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-xl font-bold">Actividades</h1>
      <div className={perms.canCreateActivity ? 'grid gap-6 lg:grid-cols-[1fr_360px]' : 'flex flex-col gap-6'}>
        <ul className="flex flex-col gap-2">
          {(data ?? []).length === 0 ? (
            <li className="rounded-2xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
              Aún no hay actividades.
            </li>
          ) : null}
          {(data ?? []).map((a) => {
            const row = a as { id: string; name: string; start_date: string; end_date: string; status: string };
            const finalized = row.status === 'finalizada' || row.status === 'cerrada';
            return (
              <li key={row.id}>
                <Link
                  href={`/actividades/${row.id}`}
                  className="flex items-start justify-between gap-3 rounded-2xl border border-gray-200 p-4 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-900"
                >
                  <div>
                    <p className="font-semibold">{row.name}</p>
                    <p className="text-sm text-gray-500">{row.start_date} – {row.end_date}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${finalized ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300' : 'bg-brand/10 text-brand'}`}
                  >
                    {STATUS_LABELS[row.status] ?? row.status}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        {perms.canCreateActivity ? <ActivityForm /> : null}
      </div>
    </section>
  );
}
