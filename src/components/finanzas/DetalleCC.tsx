import Link from "next/link";
import { fecha, pesos } from "@/lib/formato";
import type { MovimientoCC } from "@/lib/finanzas/calculos";
import type { Decimal } from "decimal.js";

type Resumen = { anterior: Decimal; debitos: Decimal; creditos: Decimal; actual: Decimal; movimientos: (MovimientoCC & { saldo: Decimal })[] };
type Pend = { id: number; nombre: string; href: string; fecha: Date; vencimiento: Date | null; total: string; pendiente: string };

/** Cuenta corriente: SALDO ANTERIOR + DÉBITOS − CRÉDITOS = SALDO ACTUAL, movimientos con saldo acumulado y comprobantes pendientes. */
export function DetalleCC({ r, pendientes, desde, hasta, ruta, etiquetaDebito, etiquetaCredito }: { r: Resumen; pendientes: Pend[]; desde?: string; hasta?: string; ruta: string; etiquetaDebito: string; etiquetaCredito: string }) {
  const hoy = new Date();
  return (
    <>
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label className="block"><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={desde} className="input" /></label>
        <label className="block"><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={hasta} className="input" /></label>
        <button className="btn-secundario">Ver período</button>
        {(desde || hasta) && <Link href={ruta} className="self-center text-sm text-marca-700 hover:underline">Todo</Link>}
      </form>
      <section className="tarjeta mb-5 grid gap-3 p-4 text-center sm:grid-cols-4">
        <div><p className="text-xs uppercase text-gray-500">Saldo anterior</p><p className="text-lg font-semibold">{pesos(r.anterior.toString())}</p></div>
        <div><p className="text-xs uppercase text-gray-500">+ {etiquetaDebito}</p><p className="text-lg font-semibold">{pesos(r.debitos.toString())}</p></div>
        <div><p className="text-xs uppercase text-gray-500">− {etiquetaCredito}</p><p className="text-lg font-semibold">{pesos(r.creditos.toString())}</p></div>
        <div><p className="text-xs uppercase text-gray-500">= Saldo actual</p><p className={`text-xl font-bold ${r.actual.lt(0) ? "text-green-700" : "text-marca-900"}`}>{pesos(r.actual.toString())}</p></div>
      </section>
      <section className="tarjeta mb-5 overflow-x-auto">
        <h2 className="px-4 pt-4 text-sm font-semibold">Comprobantes pendientes</h2>
        {pendientes.length === 0 ? <p className="p-4 text-sm text-gray-500">No hay comprobantes pendientes.</p> : (
          <table className="tabla mt-2">
            <thead><tr><th>Comprobante</th><th>Fecha</th><th>Vence</th><th className="text-right">Total</th><th className="text-right">Pendiente</th></tr></thead>
            <tbody>{pendientes.map((p) => {
              const venc = p.vencimiento && p.vencimiento < hoy;
              return <tr key={p.id}><td><Link className="text-marca-700 hover:underline" href={p.href}>{p.nombre}</Link></td><td>{fecha(p.fecha)}</td><td className={venc ? "font-medium text-red-700" : ""}>{fecha(p.vencimiento)}{venc ? ` (hace ${Math.floor((hoy.getTime() - p.vencimiento!.getTime()) / 86400000)} d)` : ""}</td><td className="text-right">{pesos(p.total)}</td><td className="text-right font-medium">{pesos(p.pendiente)}</td></tr>;
            })}</tbody>
          </table>
        )}
      </section>
      <section className="tarjeta overflow-x-auto">
        <h2 className="px-4 pt-4 text-sm font-semibold">Movimientos</h2>
        {r.movimientos.length === 0 ? <p className="p-4 text-sm text-gray-500">Sin movimientos en el período.</p> : (
          <table className="tabla mt-2">
            <thead><tr><th>Fecha</th><th>Detalle</th><th className="text-right">{etiquetaDebito}</th><th className="text-right">{etiquetaCredito}</th><th className="text-right">Saldo</th></tr></thead>
            <tbody>
              {r.movimientos.map((m) => (
                <tr key={m.id}><td className="whitespace-nowrap">{fecha(m.fecha)}</td><td>{m.href ? <Link className="text-marca-700 hover:underline" href={m.href}>{m.descripcion}</Link> : m.descripcion}</td>
                  <td className="text-right">{m.debito.gt(0) ? pesos(m.debito.toString()) : ""}</td><td className="text-right">{m.credito.gt(0) ? pesos(m.credito.toString()) : ""}</td><td className="text-right font-medium">{pesos(m.saldo.toString())}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
