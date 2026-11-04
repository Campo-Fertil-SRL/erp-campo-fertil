import Link from "next/link";
import { unidadesDeEquipos } from "@/lib/flota/choferCamion";
import { notFound } from "next/navigation";
import type { Decimal } from "decimal.js";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { detalleCamion } from "@/lib/costos/rentabilidad";
import { NOMBRES_COMPONENTES } from "@/lib/costos/calculos";
import { periodoDe } from "@/lib/costos/periodo";
import { Encabezado, Kpi } from "@/components/ui";

export const metadata = { title: "Rentabilidad del camión" };
const $ = (v: Decimal | { toString(): string } | null | undefined) => (v == null ? "—" : pesos(v.toString()));

export default async function RentabilidadCamion({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ desde?: string; hasta?: string }> }) {
  await requerirPermisoPagina("rentabilidad.ver");
  const id = Number((await params).id);
  const p = periodoDe(await searchParams);
  const equipo = Number.isInteger(id) ? await prisma.equipo.findUnique({ where: { id } }) : null;
  if (!equipo || equipo.categoria !== "CAMION") notFound();
  const d = await detalleCamion(id, p.desde, p.hasta);
  const f = d.fila;
  const nombre = (await unidadesDeEquipos([id])).get(id) ?? equipo.patente ?? equipo.interno; // FB-146: tractor + acoplado
  return (
    <>
      <Encabezado titulo={`Rentabilidad · ${nombre}`} subtitulo={`Del ${fecha(p.desde)} al ${fecha(p.hasta)}`} volver={`/rentabilidad?vista=camiones&${p.qs}`} />
      {!f ? <p className="tarjeta p-4 text-sm text-gray-500">Sin movimientos en el período.</p> : (
        <>
          <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Kpi titulo="Ingresos" valor={$(f.comp.ingresos)} detalle={`${f.viajes} viajes · ${num(f.toneladas.toDecimalPlaces(2).toString())} t`} />
            <Kpi titulo="Costos" valor={$(f.ind.costo)} />
            <Kpi titulo="Margen" valor={<span className={f.ind.margen.isNegative() ? "text-red-700" : "text-green-700"}>{$(f.ind.margen)}</span>} detalle={f.ind.margenPorc ? `${num(f.ind.margenPorc.toString())} % de los ingresos` : undefined} />
            <Kpi titulo="Por km" valor={$(f.ind.costoKm)} detalle={`costo · ingreso ${$(f.ind.ingresoKm)} · ${num(f.km)} km`} />
            <Kpi titulo="Días" valor={`${num(f.ind.diasTrabajando)} trabajando`} detalle={`${num(f.ind.diasParado)} parado · ${num(f.ind.productivoPorc)} % productivo`} />
          </div>
          <section className="tarjeta mb-5 p-4 text-sm">
            <h2 className="mb-2 font-semibold">Composición</h2>
            <table className="w-full max-w-xl">
              <tbody>
                <tr><td className="py-1">Ingresos (tarifas de sus viajes)</td><td className="py-1 text-right text-green-700">{$(f.comp.ingresos)}</td></tr>
                {(Object.keys(NOMBRES_COMPONENTES) as (keyof typeof NOMBRES_COMPONENTES)[]).map((k) => <tr key={k}><td className="py-1">− {NOMBRES_COMPONENTES[k]}</td><td className="py-1 text-right">{$(f.comp[k])}</td></tr>)}
              </tbody>
              <tfoot><tr className="border-t font-semibold"><td className="pt-2">Margen</td><td className={`pt-2 text-right ${f.ind.margen.isNegative() ? "text-red-700" : ""}`}>{$(f.ind.margen)}</td></tr></tfoot>
            </table>
            <p className="mt-2 text-xs text-gray-500">Chofer: comisiones de los viajes + sueldo fijo prorrateado al período. Mantenimiento, cubiertas y gastos incluyen la parte de los acoplados con los que viajó.</p>
          </section>
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="tarjeta overflow-x-auto p-4 text-sm">
              <h2 className="mb-2 font-semibold">Viajes ({d.viajes.length})</h2>
              <table className="tabla"><thead><tr><th>Viaje</th><th>Cliente</th><th className="text-right">Ingreso</th><th className="text-right">Costo</th><th className="text-right">Margen</th></tr></thead>
                <tbody>{d.viajes.map((x) => <tr key={x.v.id}><td><Link className="text-marca-700 hover:underline" href={`/viajes/${x.v.id}`}>{x.numero}</Link> <span className="text-xs text-gray-500">{fecha(x.v.fecha)}</span></td><td>{x.v.cliente.razonSocial}</td><td className="text-right">{$(x.r.ingreso)}</td><td className="text-right">{$(x.costo)}</td><td className={`text-right ${x.margen.isNegative() ? "text-red-700" : ""}`}>{$(x.margen)}</td></tr>)}</tbody></table>
            </section>
            <section className="tarjeta overflow-x-auto p-4 text-sm">
              <h2 className="mb-2 font-semibold">Combustible ({d.cargas.length} cargas)</h2>
              <ul className="space-y-1">{d.cargas.map((c) => <li key={c.id}>{fecha(c.fecha)} · {num(c.litros)} l · {$(c.importe)}{c.odometro ? ` · ${num(c.odometro)} km` : ""}{c.viajeId ? " · cargado a un viaje" : ""}</li>)}</ul>
              <p className="mt-2"><Link className="text-marca-700 hover:underline" href={`/flota/combustible?equipo=${id}`}>Ver en Combustible</Link></p>
            </section>
            <section className="tarjeta p-4 text-sm">
              <h2 className="mb-2 font-semibold">Mantenimientos ({d.mants.length})</h2>
              <ul className="space-y-1">{d.mants.map((m) => <li key={m.id}>{fecha(m.fecha)} · {m.servicio} · {$(m.costoTotal)} <span className="text-xs text-gray-500">(repuestos {$(m.costoRepuestos)} + mano de obra {$(m.manoObra)})</span></li>)}</ul>
              <p className="mt-2"><Link className="text-marca-700 hover:underline" href={`/flota/mantenimiento?equipo=${id}`}>Ver en Mantenimiento</Link></p>
            </section>
            <section className="tarjeta p-4 text-sm">
              <h2 className="mb-2 font-semibold">Gastos de flota y cubiertas</h2>
              <ul className="space-y-1">
                {d.gastos.map((g) => <li key={g.id}>{fecha(g.fecha)} · {g.categoria.toLowerCase()} · {g.descripcion} · {$(g.importe)}</li>)}
                {d.inst.map((i) => <li key={i.id}>{fecha(i.fechaInstalacion)} · cubierta <Link className="text-marca-700 hover:underline" href={`/flota/cubiertas?cubierta=${i.cubiertaId}`}>{i.cubierta.codigo}</Link> en {i.posicion} · compra {$(i.cubierta.costoCompra)}</li>)}
                {!d.gastos.length && !d.inst.length && <li className="text-gray-500">Sin gastos de flota ni cubiertas nuevas en el período.</li>}
              </ul>
            </section>
          </div>
        </>
      )}
    </>
  );
}
