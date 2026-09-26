// Período de análisis a partir de los parámetros de la URL (por defecto, el mes en curso).
const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

export function periodoDe(sp: { desde?: string; hasta?: string }) {
  const hoy = new Date();
  const valida = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
  const desde = valida(sp.desde) ?? utc(hoy.getUTCFullYear(), hoy.getUTCMonth(), 1);
  let hasta = valida(sp.hasta) ?? utc(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate());
  if (hasta < desde) hasta = desde;
  return { desde, hasta, qs: `desde=${iso(desde)}&hasta=${iso(hasta)}` };
}

/** Accesos rápidos de período. */
export function periodosRapidos() {
  const h = new Date(), y = h.getUTCFullYear(), m = h.getUTCMonth();
  return [
    { nombre: "Este mes", desde: iso(utc(y, m, 1)), hasta: iso(utc(y, m, h.getUTCDate())) },
    { nombre: "Mes anterior", desde: iso(utc(y, m - 1, 1)), hasta: iso(utc(y, m, 0)) },
    { nombre: "Últimos 90 días", desde: iso(new Date(Date.now() - 89 * 86400000)), hasta: iso(utc(y, m, h.getUTCDate())) },
    { nombre: "Este año", desde: iso(utc(y, 0, 1)), hasta: iso(utc(y, m, h.getUTCDate())) },
  ];
}
