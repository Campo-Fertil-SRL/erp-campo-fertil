import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { fecha, pesos } from "@/lib/formato";
import { CATEGORIAS_GASTO_TESORERIA, CATEGORIAS_INGRESO_TESORERIA, TIPOS_MOVIMIENTO_TESORERIA, numeroOrdenPago, numeroRecibo } from "@/lib/finanzas/calculos";
import { movimientosCuenta } from "@/lib/finanzas/tesoreria";
import { fechaDe } from "@/lib/finanzas/comun";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { AnularConMotivo } from "@/components/finanzas/Acciones";
import { anularMovimientoAccion } from "../../finanzas-acciones";

export const metadata = { title: "Movimientos de la cuenta" };
const categoria = (c: string | null) => [...CATEGORIAS_GASTO_TESORERIA, ...CATEGORIAS_INGRESO_TESORERIA].find((x) => x.valor === c)?.etiqueta;

export default async function MovimientosCuenta({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ desde?: string; hasta?: string }> }) {
  const u = await requerirPermisoPagina("tesoreria.ver");
  const id = Number((await params).id);
  const sp = await searchParams;
  if (!Number.isInteger(id) || !(await prisma.cuentaTesoreria.findUnique({ where: { id } }))) notFound();
  // Por defecto, el mes en curso.
  const desdeTxt = sp.desde ?? new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString().slice(0, 10);
  const r = await movimientosCuenta(id, fechaDe(desdeTxt), fechaDe(sp.hasta));
  const puedeAnular = tienePermiso(u, "tesoreria.anular");
  return (
    <>
      <Encabezado titulo={r.cuenta.nombre} subtitulo={[r.cuenta.banco, r.cuenta.numero, r.cuenta.cbu].filter(Boolean).join(" · ") || undefined} volver="/tesoreria" />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label className="block"><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={desdeTxt} className="input" /></label>
        <label className="block"><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={sp.hasta} className="input" /></label>
        <button className="btn-secundario">Ver período</button>
      </form>
      <section className="tarjeta mb-5 grid gap-3 p-4 text-center sm:grid-cols-4">
        <div><p className="text-xs uppercase text-gray-500">Saldo anterior</p><p className="text-lg font-semibold">{pesos(r.anterior.toString())}</p></div>
        <div><p className="text-xs uppercase text-gray-500">+ Ingresos</p><p className="text-lg font-semibold text-green-700">{pesos(r.ingresos.toString())}</p></div>
        <div><p className="text-xs uppercase text-gray-500">− Egresos</p><p className="text-lg font-semibold text-red-700">{pesos(r.egresos.toString())}</p></div>
        <div><p className="text-xs uppercase text-gray-500">= Saldo</p><p className="text-xl font-bold">{pesos(r.actual.toString())}</p></div>
      </section>
      <section className="tarjeta overflow-x-auto">
        {r.filas.length === 0 ? <p className="p-4 text-sm text-gray-500">Sin movimientos en el período.</p> : (
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Detalle</th><th className="text-right">Importe</th><th className="text-right">Saldo</th><th></th></tr></thead>
            <tbody>
              {r.filas.map(({ m, saldo }) => (
                <tr key={m.id} className={`align-top ${m.anulado ? "text-gray-400" : ""}`}>
                  <td className="whitespace-nowrap">{fecha(m.fecha)}</td>
                  <td>{TIPOS_MOVIMIENTO_TESORERIA[m.tipo] ?? m.tipo}{m.categoria && <div className="text-xs text-gray-500">{categoria(m.categoria)}</div>}</td>
                  <td className={m.anulado ? "line-through" : ""}>{m.cobranza ? <Link className="text-marca-700 hover:underline" href={`/cobranzas/${m.cobranza.id}`}>{numeroRecibo(m.cobranza.numero)}</Link> : m.pago ? <Link className="text-marca-700 hover:underline" href={`/pagos/${m.pago.id}`}>{numeroOrdenPago(m.pago.numero)}</Link> : null} {m.descripcion}{m.referencia && <span className="text-gray-500"> · {m.referencia}</span>}{m.anulado && <div className="text-xs no-underline">Anulado: {m.motivoAnulacion}</div>}</td>
                  <td className={`text-right ${m.anulado ? "line-through" : Number(m.importe) < 0 ? "text-red-700" : "text-green-700"}`}>{pesos(m.importe)}</td>
                  <td className="text-right">{m.anulado ? "" : pesos(saldo.toString())}</td>
                  <td>{puedeAnular && !m.anulado && !m.cobranzaId && !m.pagoId && !m.liquidacionId && <AnularConMotivo accion={anularMovimientoAccion.bind(null, m.id)} etiqueta="Anular" />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
