// FB-427: el detalle de cada importe del estado de resultados en una ventana (sin salir de la pantalla): los movimientos
// que lo forman (entregas, liquidaciones, gastos…), el reparto por tipo en los totales y cómo se calcula cada indicador.
import Link from "next/link";
import { Decimal } from "decimal.js";
import { VentanaEmergente } from "@/components/VentanaEmergente";
import { enMonedaTxt, fecha, num } from "@/lib/formato";
import { GRUPOS_AGRO, LINEAS_AGRO, NOMBRE_LINEA, type GrupoAgro, type LineaAgro } from "@/lib/agro/estadoResultados";
import { val, type Fila, type Grupo, type Indicadores, type Moneda } from "@/lib/agro/resultadoAgricola";
import type { Importe } from "@/lib/agro/arrendamiento";

const MAX = 40;
const imp = (i: Importe | null, m: Moneda) => { if (!i) return "—"; const v = val(i, m); return v === null ? "no disponible" : enMonedaTxt(v.toDecimalPlaces(0).toString(), m); };
const filaImp = (f: Fila, m: Moneda) => imp({ ars: f.ars, usd: f.usd }, m);
const clase = "hover:text-marca-700 hover:underline";

/** Un importe que abre su detalle. */
export function Celda({ etiqueta, titulo, children }: { etiqueta: React.ReactNode; titulo: string; children: React.ReactNode }) {
  return <VentanaEmergente etiqueta={etiqueta} titulo={titulo} clase={clase} ancho="max-w-[min(95vw,64rem)]"><div className="whitespace-normal text-left text-sm font-normal text-gray-900">{children}</div></VentanaEmergente>;
}

/** Los movimientos de una línea (los más grandes primero) con su total, y el enlace a la lista completa. */
export function DetalleLinea({ filas, m, verTodos }: { filas: Fila[]; m: Moneda; verTodos: string }) {
  const orden = [...filas].sort((a, b) => b.ars.abs().cmp(a.ars.abs()));
  const total = filas.reduce((a, f) => a.add(f.ars), new Decimal(0));
  const conTn = filas.some((f) => f.tn);
  // Resumen por tipo de origen (lo que va antes del « · » o de «:» en el detalle)
  const tipo = (d: string) => d.split(/ · |: /)[0].replace(/\s+\d[\d.,]*.*$/, "").slice(0, 60);
  const tipos = [...filas.reduce((mm, f) => mm.set(tipo(f.detalle), (mm.get(tipo(f.detalle)) ?? new Decimal(0)).add(f.ars)), new Map<string, Decimal>()).entries()].sort((a, b) => b[1].abs().cmp(a[1].abs()));
  return (
    <>
      {tipos.length > 1 && tipos.length <= 15 && (
        <div className="mb-3 rounded-md bg-gray-50 p-2">
          <p className="mb-1 text-xs font-semibold uppercase text-gray-600">Resumen</p>
          {tipos.map(([t, v]) => <div key={t} className="flex justify-between gap-4"><span>{t}</span><span className="tabular-nums">{m === "ARS" ? enMonedaTxt(v.toDecimalPlaces(0).toString(), "ARS") : ""} <span className="text-xs text-gray-500">{total.isZero() ? "" : `${num(v.div(total).mul(100).toDecimalPlaces(1).toString())} %`}</span></span></div>)}
        </div>
      )}
      <div className="max-h-[55vh] overflow-auto">
        <table className="tabla text-sm">
          <thead><tr><th>Fecha</th><th>Detalle</th><th>Campo · lote</th>{conTn && <th className="text-right">t</th>}<th className="text-right">Importe</th></tr></thead>
          <tbody>{orden.slice(0, MAX).map((f, i) => (
            <tr key={i}>
              <td className="whitespace-nowrap">{f.fecha ? fecha(f.fecha) : "—"}</td>
              <td>{f.href ? <Link className="text-marca-700 hover:underline" href={f.href}>{f.detalle}</Link> : f.detalle}{f.reparto && <span className="block text-xs text-gray-500">{f.reparto}</span>}</td>
              <td className="text-xs">{f.campo}{f.lote ? ` · ${f.lote}` : ""}{f.cultivo ? ` · ${f.cultivo}` : ""}</td>
              {conTn && <td className="whitespace-nowrap text-right tabular-nums">{f.tn ? num(f.tn.toDecimalPlaces(2).toString()) : ""}</td>}
              <td className="whitespace-nowrap text-right tabular-nums">{filaImp(f, m)}</td>
            </tr>
          ))}</tbody>
          <tfoot><tr className="font-semibold"><td colSpan={conTn ? 4 : 3}>Total ({filas.length} movimiento{filas.length === 1 ? "" : "s"})</td><td className="whitespace-nowrap text-right tabular-nums">{imp({ ars: total, usd: filas.some((f) => f.usd === null) ? null : filas.reduce((a, f) => a.add(f.usd!), new Decimal(0)) }, m)}</td></tr></tfoot>
        </table>
      </div>
      <p className="mt-2 text-xs text-gray-500">{filas.length > MAX ? `Se muestran los ${MAX} más grandes. ` : ""}<Link className="text-marca-700 underline" href={verTodos}>Ver todos los movimientos en una lista</Link></p>
    </>
  );
}

/** Un total (ingresos, costos directos o indirectos): cuánto es cada tipo. */
export function DetalleGrupo({ g, gr, m }: { g: Grupo; gr: GrupoAgro; m: Moneda }) {
  const tot = gr === "A" ? g.ingresos : gr === "B" ? g.directos : g.indirectos;
  const t = val(tot, m);
  const lineas = LINEAS_AGRO.filter(([k, , x]) => x === gr && !g.lineas[k].ars.isZero());
  return (
    <table className="tabla text-sm">
      <thead><tr><th>{GRUPOS_AGRO[gr]}</th><th className="text-right">Importe</th><th className="text-right">%</th></tr></thead>
      <tbody>{lineas.map(([k]) => { const v = val(g.lineas[k], m); return <tr key={k}><td>{NOMBRE_LINEA[k]}</td><td className="text-right tabular-nums">{imp(g.lineas[k], m)}</td><td className="text-right text-xs text-gray-500">{v && t && !t.isZero() ? `${num(v.div(t).mul(100).toDecimalPlaces(1).toString())} %` : ""}</td></tr>; })}</tbody>
      <tfoot><tr className="font-semibold"><td>Total</td><td className="text-right tabular-nums">{imp(tot, m)}</td><td /></tr></tfoot>
    </table>
  );
}

/** Resultado operativo: A − B − C. */
export function DetalleResultado({ g, m }: { g: Grupo; m: Moneda }) {
  return (
    <table className="tabla text-sm"><tbody>
      <tr><td>A. {GRUPOS_AGRO.A}</td><td className="text-right tabular-nums">{imp(g.ingresos, m)}</td></tr>
      <tr><td>− B. {GRUPOS_AGRO.B}</td><td className="text-right tabular-nums">{imp(g.directos, m)}</td></tr>
      <tr><td>− C. {GRUPOS_AGRO.C}</td><td className="text-right tabular-nums">{imp(g.indirectos, m)}</td></tr>
      <tr className="border-t-2 font-semibold"><td>= Resultado operativo</td><td className="text-right tabular-nums">{imp(g.resultado, m)}</td></tr>
    </tbody></table>
  );
}

/** Cómo se calcula un indicador, con los números de esa columna. */
export function DetalleIndicador({ g, k, ind, m }: { g: Grupo; k: keyof Indicadores; ind: Indicadores; m: Moneda }) {
  const $ = (v: Decimal | null) => (v === null ? "no disponible" : enMonedaTxt(v.toDecimalPlaces(0).toString(), m));
  const n = (v: Decimal | null, d = 2) => (v === null ? "no disponible" : num(v.toDecimalPlaces(d).toString()));
  const ha = `${n(g.ha)} ha`, tn = `${n(g.tn)} t`;
  const ingresos = val(g.ingresos, m), costos = val(g.costos, m), resultado = val(g.resultado, m);
  const vend = g.partes.VENDIDO;
  const pasos: Record<keyof Indicadores, [string, string]> = {
    ingresoHa: ["Ingresos ÷ hectáreas", `${$(ingresos)} ÷ ${ha} = ${$(ind.ingresoHa)} por ha`],
    costoHa: ["Costos (directos + indirectos) ÷ hectáreas", `${$(costos)} ÷ ${ha} = ${$(ind.costoHa)} por ha`],
    resultadoHa: ["Resultado operativo ÷ hectáreas", `${$(resultado)} ÷ ${ha} = ${$(ind.resultadoHa)} por ha`],
    rendimiento: ["Toneladas producidas ÷ hectáreas", `${tn} ÷ ${ha} = ${n(ind.rendimiento)} t/ha`],
    costoTn: ["Costos ÷ toneladas producidas", `${$(costos)} ÷ ${tn} = ${$(ind.costoTn)} por t`],
    precioPromedio: ["Valor de la producción ÷ toneladas producidas", `${$(val(g.valorProduccion, m))} ÷ ${tn} = ${$(ind.precioPromedio)} por t`],
    precioVenta: ["Lo vendido con precio fijado ÷ sus toneladas", `${$(val(vend.valor, m))} ÷ ${n(vend.tn)} t = ${$(ind.precioVenta)} por t`],
    margen: ["Resultado ÷ ingresos × 100", `${$(resultado)} ÷ ${$(ingresos)} × 100 = ${n(ind.margen, 1)} %`],
    rindeEquilibrio: ["Costo por ha ÷ precio promedio (el rinde que cubre los costos)", `${$(ind.costoHa)} ÷ ${$(ind.precioPromedio)} = ${n(ind.rindeEquilibrio)} t/ha (se cosechó ${n(ind.rendimiento)} t/ha)`],
    precioEquilibrio: ["Costos ÷ toneladas producidas (el precio que cubre los costos)", `${$(costos)} ÷ ${tn} = ${$(ind.precioEquilibrio)} por t (precio promedio ${$(ind.precioPromedio)})`],
    tnVendidas: ["Toneladas en contratos con precio fijado", `${n(vend.tn)} t vendidas de ${tn} producidas`],
    tnSinVender: ["En contrato a fijar + sin contrato", `${n(g.partes.A_FIJAR.tn)} t a fijar + ${n(g.partes.SIN_CONTRATO.tn)} t sin contrato = ${n(ind.tnSinVender)} t`],
  };
  const [formula, cuenta] = pasos[k];
  return (
    <div className="space-y-2">
      <p className="text-gray-600">{formula}</p>
      <p className="rounded-md bg-gray-50 p-2 font-medium tabular-nums">{cuenta}</p>
      {(["precioPromedio", "precioVenta", "tnVendidas", "tnSinVender"] as (keyof Indicadores)[]).includes(k) && (
        <table className="tabla text-sm"><thead><tr><th>Producción</th><th className="text-right">t</th><th className="text-right">Valor</th></tr></thead>
          <tbody>{(Object.keys(g.partes) as (keyof Grupo["partes"])[]).filter((e) => g.partes[e].tn.gt(0)).map((e) => <tr key={e}><td>{({ VENDIDO: "Vendido con precio fijado", A_FIJAR: "En contrato, a fijar", SIN_CONTRATO: "Sin vender (sin contrato)", MANUAL: "Precio cargado a mano", SIN_PRECIO: "Sin valorizar" } as Record<string, string>)[e]}</td><td className="text-right">{n(g.partes[e].tn)}</td><td className="text-right">{imp(g.partes[e].valor, m)}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

export type { LineaAgro };
