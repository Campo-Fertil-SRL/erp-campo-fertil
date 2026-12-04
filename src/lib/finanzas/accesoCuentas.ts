// FB-319: cada usuario puede tener habilitadas solo algunas cajas y bancos (Usuarios → «Cajas y bancos que ve»).
// Sin ninguna elegida ve todas (y el Administrador, siempre todas). Se aplica a los saldos, los movimientos, el detalle
// de cada cuenta, los selectores de cuenta (cobranzas, pagos, transferencias…) y al guardar cualquier operación.
import { prisma } from "../db";

export type ConCuentas = { cuentas?: number[] | null } | null | undefined;

/** Ids de las cuentas que puede ver, o null si ve todas. */
export const cuentasPermitidas = (u: ConCuentas): number[] | null => (u?.cuentas && u.cuentas.length ? u.cuentas : null);
export const puedeVerCuenta = (u: ConCuentas, cuentaId: number) => { const c = cuentasPermitidas(u); return !c || c.includes(cuentaId); };
/** Filtro de Prisma para cuentas (where de cuentaTesoreria) */
export const whereCuentas = (u: ConCuentas) => { const c = cuentasPermitidas(u); return c ? { id: { in: c } } : {}; };
/** Filtro de Prisma para movimientos (where con cuentaId) */
export const whereMovimientosCuentas = (u: ConCuentas) => { const c = cuentasPermitidas(u); return c ? { cuentaId: { in: c } } : {}; };

/** Claves de formulario que llevan una cuenta (cuenta, transferencias y medios de pago / cobro). */
const CLAVES = ["cuentaId", "desdeId", "haciaId", "medCuenta"];
/**
 * Revisa las cuentas que vienen en un formulario: si alguna no está habilitada para el usuario devuelve el error.
 * Sirve como control del servidor aunque el selector ya muestre solo las permitidas.
 */
export async function errorCuentasFormulario(u: ConCuentas, f: FormData, claves = CLAVES): Promise<string | null> {
  const c = cuentasPermitidas(u);
  if (!c) return null;
  const ids = claves.flatMap((k) => f.getAll(k)).map((v) => Number(String(v).trim())).filter((n) => Number.isInteger(n) && n > 0);
  const fuera = [...new Set(ids.filter((id) => !c.includes(id)))];
  if (!fuera.length) return null;
  const nombres = (await prisma.cuentaTesoreria.findMany({ where: { id: { in: fuera } }, select: { nombre: true } })).map((x) => x.nombre);
  return `No tenés habilitada ${nombres.length === 1 ? "la cuenta" : "las cuentas"} ${nombres.join(", ") || "elegida"}`;
}
