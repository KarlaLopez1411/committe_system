'use client';

import { useRouter, useSearchParams } from 'next/navigation';

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

/**
 * Selector de mes para la sección de Bonos del panel. Al cambiar, actualiza el
 * parámetro de búsqueda `mes` para que el Server Component recalcule.
 */
export function MonthSelect({ value }: { value: number }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  function onChange(month: number) {
    const params = new URLSearchParams(searchParams.toString());
    params.set('mes', String(month));
    router.push(`/dashboard?${params.toString()}`);
  }

  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-gray-500 dark:text-gray-400">Mes</span>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="min-h-touch rounded-lg border border-gray-300 bg-white px-2 py-1 dark:border-gray-700 dark:bg-gray-900"
      >
        {MONTH_NAMES.map((name, i) => (
          <option key={name} value={i + 1}>{name}</option>
        ))}
      </select>
    </label>
  );
}
