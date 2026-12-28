const nf = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });
const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 2 });

export function num(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? nf.format(n) : String(v);
}
const tnf = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Toneladas: siempre con 2 decimales (se cargan con hasta 4). */
export function tn(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? tnf.format(n) : String(v);
}
export function pesos(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? money.format(n) : String(v);
}
const moneyEntero = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
/** Pesos sin centavos (tableros y reportes resumidos). */
export function pesosEnteros(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? moneyEntero.format(n) : String(v);
}
const usdEntero = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
/** Dólares sin centavos: "US$ 12.345" (FB-080). */
export function dolaresEnteros(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? `US$ ${usdEntero.format(n)}` : String(v);
}
const usd2 = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** FB-495: importe con centavos en su moneda: "$ 1.234,56" o "US$ 1.234,56". */
export function importeEn(v: unknown, moneda: string | null | undefined): string {
  if (moneda !== "USD") return pesos(v);
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? `US$ ${usd2.format(n)}` : String(v);
}
/** FB-495: total de una orden con renglones en pesos y/o en dólares: "$ 1.000,00", "US$ 50,00" o "$ 1.000,00 + US$ 50,00". */
export function totalDosMonedas(ars: unknown, usd: unknown): string {
  const hayUsd = Number(usd ?? 0) !== 0, hayArs = Number(ars ?? 0) !== 0;
  return hayUsd && hayArs ? `${pesos(ars)} + ${importeEn(usd, "USD")}` : hayUsd ? importeEn(usd, "USD") : pesos(ars);
}
/** Importe en la moneda elegida para ver (pesos o dólares), sin centavos. */
export function enMonedaTxt(v: unknown, moneda: "ARS" | "USD"): string {
  return moneda === "USD" ? dolaresEnteros(v) : pesosEnteros(v);
}
/** Fechas: las columnas @db.Date vienen a medianoche UTC; se formatean en UTC para no correrse un día. */
export function fecha(v: unknown): string {
  if (!v) return "—";
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("es-AR", { timeZone: "UTC" });
}
export function fechaHora(v: unknown): string {
  if (!v) return "—";
  const d = v instanceof Date ? v : new Date(String(v));
  return d.toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}
export function fechaInput(v: unknown): string {
  if (!v) return "";
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}
export function diasHasta(v: Date | string | null | undefined, hoy = new Date()): number | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  const a = Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const b = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((b - a) / 86400000);
}
