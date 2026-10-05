/**
 * Utilidades de fecha para formularios.
 *
 * Los campos `<input type="date">` esperan el formato `YYYY-MM-DD`. Usamos la
 * fecha LOCAL del navegador (no UTC) para evitar el desfase de un día que
 * introduce `toISOString()` cerca de la medianoche según la zona horaria.
 */

/** Fecha de hoy en formato `YYYY-MM-DD` según la zona horaria local. */
export function todayIso(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Primer día del mes en curso en formato `YYYY-MM-DD` (para periodos mensuales). */
export function firstOfMonthIso(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}-01`;
}

/** Mes en curso en formato `YYYY-MM` (para `<input type="month">`). */
export function currentMonthValue(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Mes por defecto para registrar una aportación, en formato `YYYY-MM`.
 *
 * Regla: hay un periodo de gracia hasta el día 15 del mes actual, durante el
 * cual se asume que aún se registra la aportación del MES ANTERIOR. Del día 16
 * en adelante, el valor por defecto es el MES ACTUAL.
 */
export function defaultContributionMonth(date: Date = new Date()): string {
  // Si estamos en los primeros 15 días, retrocede al mes anterior.
  const ref = date.getDate() <= 15
    ? new Date(date.getFullYear(), date.getMonth() - 1, 1)
    : date;
  const year = ref.getFullYear();
  const month = String(ref.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Número de mes (1–12) por defecto para registrar un pago/aportación mensual,
 * con la misma regla de gracia que `defaultContributionMonth`: mes anterior
 * hasta el día 15, mes actual del 16 en adelante.
 */
export function defaultPeriodMonthNumber(date: Date = new Date()): number {
  const ref = date.getDate() <= 15
    ? new Date(date.getFullYear(), date.getMonth() - 1, 1)
    : date;
  return ref.getMonth() + 1;
}

/**
 * Normaliza un periodo al primer día de su mes: acepta `YYYY-MM` o
 * `YYYY-MM-DD` y devuelve siempre `YYYY-MM-01`. Devuelve el mes en curso si el
 * valor no es válido.
 */
export function periodFirstOfMonth(value: string | null | undefined): string {
  const m = typeof value === 'string' ? value.match(/^(\d{4})-(\d{2})/) : null;
  if (!m) return firstOfMonthIso();
  return `${m[1]}-${m[2]}-01`;
}
