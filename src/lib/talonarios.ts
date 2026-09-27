// Talonarios (FB-030): numeración propia y correlativa de cada comprobante interno. El número se toma dentro de la
// misma transacción que crea el comprobante, con la fila del talonario bloqueada: nunca se repite ni se reutiliza
// (un comprobante anulado conserva su número). Las facturas y notas llevan su propia numeración por punto de venta.
import { prisma, type Tx } from "./db";
import { auditar } from "./auditoria";

export const TALONARIOS = {
  LIQUIDACION: { nombre: "Liquidación de chofer", prefijo: "L", tabla: "liquidaciones" },
  ADELANTO: { nombre: "Adelanto a chofer", prefijo: "A", tabla: "adelantos_chofer" },
  AJUSTE_CHOFER: { nombre: "Ajuste de cuenta corriente de chofer", prefijo: "AJ", tabla: "ajustes_chofer" },
  PAGO_CHOFER: { nombre: "Orden de pago a chofer", prefijo: "OPC", tabla: "pagos_chofer" },
  ORDEN_COMPRA: { nombre: "Orden de compra", prefijo: "OC", tabla: "ordenes_compra" },
  RECEPCION: { nombre: "Recepción de mercadería", prefijo: "REC", tabla: "recepciones" },
  COBRANZA: { nombre: "Recibo de cobranza", prefijo: "RC", tabla: "cobranzas" },
  PAGO_PROVEEDOR: { nombre: "Orden de pago a proveedor", prefijo: "OP", tabla: "pagos" },
} as const;
export type CodigoTalonario = keyof typeof TALONARIOS;

export const formatoNumero = (prefijo: string, n: number | null | undefined) => (n == null ? "—" : `${prefijo}-${String(n).padStart(5, "0")}`);
export const numeroComprobante = (codigo: CodigoTalonario, n: number | null | undefined) => formatoNumero(TALONARIOS[codigo].prefijo, n);

/** Mayor número ya usado en la tabla del comprobante. */
async function maximoUsado(db: Tx | typeof prisma, codigo: CodigoTalonario): Promise<number> {
  const r = await db.$queryRawUnsafe<{ m: number | null }[]>(`SELECT MAX("numero")::int AS m FROM "${TALONARIOS[codigo].tabla}"`);
  return r[0]?.m ?? 0;
}

/** Toma el próximo número del talonario (dentro de la transacción del comprobante). */
export async function siguienteNumero(tx: Tx, codigo: CodigoTalonario): Promise<number> {
  const t = TALONARIOS[codigo];
  await tx.$executeRawUnsafe(`INSERT INTO "talonarios" ("codigo", "nombre", "prefijo", "proximo") VALUES ($1, $2, $3, 1) ON CONFLICT ("codigo") DO NOTHING`, codigo, t.nombre, t.prefijo);
  const fila = await tx.$queryRawUnsafe<{ proximo: number }[]>(`SELECT "proximo" FROM "talonarios" WHERE "codigo" = $1 FOR UPDATE`, codigo);
  // Nunca por debajo de lo ya usado (por ejemplo, comprobantes cargados antes de existir el talonario)
  const n = Math.max(fila[0].proximo, (await maximoUsado(tx, codigo)) + 1);
  await tx.$executeRawUnsafe(`UPDATE "talonarios" SET "proximo" = $1 WHERE "codigo" = $2`, n + 1, codigo);
  // Las tablas que tenían numeración automática la acompañan, para que nunca choquen
  await tx.$executeRawUnsafe(`SELECT setval(s, $1::bigint) FROM pg_get_serial_sequence('"${t.tabla}"', 'numero') AS s WHERE s IS NOT NULL`, n);
  return n;
}

/** Talonarios con su próximo número y el último usado (para Configuración). */
export async function listarTalonarios() {
  const filas = await prisma.talonario.findMany();
  return Promise.all((Object.keys(TALONARIOS) as CodigoTalonario[]).map(async (codigo) => {
    const f = filas.find((x) => x.codigo === codigo);
    const ultimo = await maximoUsado(prisma, codigo);
    return { codigo, nombre: TALONARIOS[codigo].nombre, prefijo: TALONARIOS[codigo].prefijo, ultimo, proximo: Math.max(f?.proximo ?? 1, ultimo + 1) };
  }));
}

/** Cambia el próximo número (ej. para seguir un talonario de papel). Nunca por debajo de lo ya usado. */
export async function fijarProximo(codigo: CodigoTalonario, proximo: number, usuarioId: number) {
  if (!Number.isInteger(proximo) || proximo < 1 || proximo > 99999999) throw new Error("Número inválido");
  return prisma.$transaction(async (tx) => {
    const ultimo = await maximoUsado(tx, codigo);
    if (proximo <= ultimo) throw new Error(`El próximo número tiene que ser mayor al último usado (${numeroComprobante(codigo, ultimo)})`);
    const t = TALONARIOS[codigo];
    await tx.talonario.upsert({ where: { codigo }, update: { proximo }, create: { codigo, nombre: t.nombre, prefijo: t.prefijo, proximo } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "talonarios", despues: { talonario: codigo, proximo } }, tx);
  });
}
