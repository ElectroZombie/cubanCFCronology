/**
 * Shared presentation helpers (Spanish, Cuba).
 */

const dateFormatter = new Intl.DateTimeFormat('es-CU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * Formatea una fecha ISO (`YYYY-MM-DD`) para mostrarla en la UI.
 * Devuelve `null` si no hay fecha válida, para que la plantilla decida.
 */
export function formatDateEs(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return dateFormatter.format(date);
}
