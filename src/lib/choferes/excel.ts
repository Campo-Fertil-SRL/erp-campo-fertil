// FB-210: estado de la cuenta corriente de un chofer en Excel (los mismos movimientos que el PDF, con importes numéricos).
import { prisma } from "../db";
import { crearXlsx, type ValorCelda } from "../xlsx";
import { Decimal } from "decimal.js";
import { extractoChofer, pendientesDePago, renglonALiquidar, soloPendiente } from "./cuentaCorriente";

const TIPO_MOV: Record<string, string> = { LIQUIDACION: "Liquidación", AJUSTE_FAVOR: "Ajuste a favor", AJUSTE_CONTRA: "Ajuste en contra", ADELANTO: "Adelanto", PAGO: "Pago" };
const fecha = (x: Date) => x.toISOString().slice(0, 10).split("-").reverse().join("/");
const n2 = (x: { toNumber(): number }) => Math.round(x.toNumber() * 100) / 100;

export async function xlsxCuentaCorriente(choferId: number, desde?: Date | null, hasta?: Date | null, pendiente = false): Promise<{ xlsx: Buffer; nombre: string }> {
  const chofer = await prisma.chofer.findUniqueOrThrow({ where: { id: choferId } });
  const e = await extractoChofer(choferId, desde, hasta);
  if (pendiente) e.movimientos = soloPendiente(e.movimientos, await pendientesDePago(choferId));
  const filas: ValorCelda[][] = [["Fecha", "Tipo", "Comprobante", "Detalle", "A favor del chofer", "En contra del chofer", "Importe", "Saldo"]];
  if (desde && !pendiente) filas.push(["", "", "", "Saldo anterior", null, null, null, n2(e.saldoAnterior)]);
  for (const m of e.movimientos) {
    const imp = n2(m.importe);
    filas.push([fecha(m.fecha), TIPO_MOV[m.tipo] ?? m.tipo, m.comprobante, m.descripcion, imp > 0 ? imp : null, imp < 0 ? -imp : null, imp, n2(m.saldo)]);
  }
  // FB-353: lo que falta liquidar, con la fecha de hoy (informativo)
  const al = await renglonALiquidar(choferId, e.movimientos.at(-1)?.saldo ?? (pendiente ? new Decimal(0) : e.saldoAnterior), hasta);
  if (al) filas.push([fecha(al.fecha), "A liquidar", "—", al.descripcion, n2(al.importe), null, n2(al.importe), n2(al.saldo)]);
  filas.push([]);
  if (pendiente) filas.push(["", "", "", "Total pendiente", null, null, null, n2(e.movimientos.at(-1)?.saldo ?? { toNumber: () => 0 })]);
  filas.push(["", "", "", `Saldo ${e.saldo.gte(0) ? "a favor del chofer" : "en contra del chofer"}`, null, null, null, n2(e.saldo)]);
  filas.push([], [`Cuenta corriente de ${chofer.numero} - ${chofer.apellido}, ${chofer.nombre}`], [`Período: ${desde ? fecha(desde) : "desde el inicio"} al ${hasta ? fecha(hasta) : "hoy"}${pendiente ? " · solo lo pendiente de pago" : ""}`]);
  const xlsx = crearXlsx([{ nombre: "Cuenta corriente", filas, titulos: true, anchos: [12, 16, 16, 60, 18, 18, 16, 16] }]);
  return { xlsx, nombre: `cuenta-corriente-${chofer.apellido.replace(/[^A-Za-z0-9]+/g, "-")}${pendiente ? "-pendiente" : ""}` };
}
