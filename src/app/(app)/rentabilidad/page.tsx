import Link from "next/link";
import { Decimal } from "decimal.js";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { num, pesos, fecha } from "@/lib/formato";
import { choferesDeCamiones, nombreUnidad, unidadesDeEquipos } from "@/lib/flota/choferCamion";
import { analisisTransporte, estadoResultados, type AnalisisTransporte } from "@/lib/costos/rentabilidad";
import { periodoDe, periodosRapidos } from "@/lib/costos/periodo";
import { Encabezado, Kpi, Vacio } from "@/components/ui";

export const metadata = { title: "Rentabilidad" };

const VISTAS = [
  ["resumen", "Estado de resultados"], ["camiones", "Camiones"], ["choferes", "Choferes"], ["clientes", "Clientes"],
  ["circuitos", "Circuitos"], ["fleteros", "Fleteros"], ["viajes", "Viajes"],
] as const;
const $ = (v: Decimal | null | undefined) => (v == null ? "—" : pesos(v.toString()));
const rojo = (v: Decimal) => (v.isNegative() ? "text-red-700" : "");
const porc = (a: Decimal, b: Decimal) => (b.isZero() ? "—" : `${num(a.div(b).mul(100).toDecimalPlaces(1).toString())} %`);

export default async function Rentabilidad({ searchParams }: { searchParams: Promise<{ vista?: string; desde?: string; hasta?: string }> }) {
  const u = await requerirPermisoPagina("rentabilidad.ver");
  const sp = await searchParams;
  const vista = VISTAS.some(([v]) => v === sp.vista) ? sp.vista! : "resumen";
  const p = periodoDe(sp);
  const er = vista === "resumen" ? await estadoResultados(p.desde, p.hasta) : null;
  const t: AnalisisTransporte = er ? er.transporte : await analisisTransporte(p.desde, p.hasta);
  const choferCamion = vista === "camiones" ? await choferesDeCamiones(t.camiones.map((c) => c.equipo.id)) : new Map<number, string>(); // FB-133
  const unidadCamion = vista === "camiones" ? await unidadesDeEquipos(t.camiones.map((c) => c.equipo.id)) : new Map<number, string>(); // FB-146
  const tab = (v: string, n: string) => <Link key={v} href={`/rentabilidad?vista=${v}&${p.qs}`} className={`-mb-px border-b-2 px-3 py-2 font-titulo text-sm font-semibold uppercase tracking-wide ${vista === v ? "border-acento-500 text-marca-900" : "border-transparent text-gray-500 hover:text-marca-700"}`}>{n}</Link>;
  const ingresos = t.viajes.reduce((a, x) => a.add(x.r.ingreso), new Decimal(0));
  return (
    <>
      <Encabezado titulo="Rentabilidad" subtitulo={`Del ${fecha(p.desde)} al ${fecha(p.hasta)} (${t.dias} días) · cada número se abre para ver de dónde sale`}>
        {tienePermiso(u, "rentabilidad.exportar") && vista !== "resumen" && <a href={`/api/exportar-rentabilidad?vista=${vista}&${p.qs}`} className="btn-secundario">Exportar CSV</a>}
      </Encabezado>
      <form className="mb-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="vista" value={vista} />
        <label className="block"><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={p.desde.toISOString().slice(0, 10)} className="input" /></label>
        <label className="block"><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={p.hasta.toISOString().slice(0, 10)} className="input" /></label>
        <button className="btn-secundario">Ver</button>
        <span className="flex flex-wrap gap-2 self-center text-sm">{periodosRapidos().map((r) => <Link key={r.nombre} className="text-marca-700 hover:underline" href={`/rentabilidad?vista=${vista}&desde=${r.desde}&hasta=${r.hasta}`}>{r.nombre}</Link>)}</span>
      </form>
      <nav className="mb-5 flex flex-wrap gap-1 border-b border-gray-200">{VISTAS.map(([v, n]) => tab(v, n))}</nav>

      {vista === "resumen" && er && (
        <>
          <div className="mb-5 grid gap-3 sm:grid-cols-3">
            <Kpi titulo="Ingresos" valor={$(er.ingresos)} />
            <Kpi titulo="Costos" valor={$(er.costos)} />
            <Kpi titulo="Resultado" valor={<span className={rojo(er.resultado)}>{$(er.resultado)}</span>} detalle={porc(er.resultado, er.ingresos) + " de los ingresos"} />
          </div>
          <div className="grid gap-5 lg:grid-cols-3">
            {er.secciones.map((s) => (
              <section key={s.titulo} className="tarjeta p-4 text-sm">
                <h2 className="mb-2 font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">{s.titulo}</h2>
                <table className="w-full">
                  <tbody>
                    {s.ingresos.map((l) => <tr key={l.nombre}><td className="py-1">{l.href ? <Link className="text-marca-700 hover:underline" href={l.href}>{l.nombre}</Link> : l.nombre}{l.detalle && <div className="text-xs text-gray-500">{l.detalle}</div>}</td><td className="py-1 text-right text-green-700">{$(l.importe)}</td></tr>)}
                    {s.costos.map((l) => <tr key={l.nombre}><td className="py-1">− {l.href ? <Link className="text-marca-700 hover:underline" href={l.href}>{l.nombre}</Link> : l.nombre}{l.detalle && <div className="text-xs text-gray-500">{l.detalle}</div>}</td><td className="py-1 text-right">{$(l.importe)}</td></tr>)}
                    {!s.ingresos.length && !s.costos.length && <tr><td className="text-gray-500">Sin movimientos en el período.</td></tr>}
                  </tbody>
                  <tfoot><tr className="border-t font-semibold"><td className="pt-2">Resultado</td><td className={`pt-2 text-right ${rojo(s.resultado)}`}>{$(s.resultado)}</td></tr></tfoot>
                </table>
              </section>
            ))}
          </div>
          <section className="tarjeta mt-5 p-4 text-xs text-gray-600">
            <h2 className="mb-1 text-sm font-semibold text-gray-800">Cómo se calcula (sin duplicar)</h2>
            <ul className="list-disc space-y-1 pl-5">
              <li>Cada operación se toma una sola vez desde su módulo: viajes (tarifa, comisión, gastos), combustible (cargas), mantenimiento (repuestos del stock + mano de obra), cubiertas (compra al instalarse + reparaciones), gastos de flota, labores e insumos, gastos agrícolas.</li>
              <li>Las compras de stock no son costo hasta que se consumen; las facturas de proveedores y los pagos son deuda y dinero, salvo las facturas marcadas como <b>gasto de estructura</b>.</li>
              <li>Los fletes de cosecha propia sin facturar son internos: su costo real ya está en los camiones y no suman ingreso ({$(er.internos)} en el período).</li>
              <li>El transporte de la cosecha no se resta dos veces: el propio va en Transporte y el contratado en Fleteros. El combustible cargado a labores va en Agricultura.</li>
              <li>El sueldo fijo de cada chofer se prorratea al período y se reparte entre los camiones que manejó; su pago (liquidación) no es un gasto nuevo.</li>
              <li>Agricultura se muestra por fecha de cada operación; para el resultado por campaña, lote y cultivo usá <Link className="text-marca-700 underline" href="/resultado-agricola">Estado de resultados agrícola</Link>.</li>
            </ul>
          </section>
        </>
      )}

      {vista === "camiones" && (
        <section className="tarjeta overflow-x-auto">
          {t.camiones.length === 0 ? <Vacio>No hay camiones.</Vacio> : (
            <table className="tabla [&_tbody_td]:py-3 [&_tbody_tr]:border-b [&_tbody_tr]:border-gray-200">
              <thead><tr><th>Camión</th><th className="text-right">Viajes</th><th className="text-right">Km</th><th className="text-right">Ingresos</th><th className="text-right">Chofer</th><th className="text-right">Combustible</th><th className="text-right">Peajes y viaje</th><th className="text-right">Manten.</th><th className="text-right">Cubiertas</th><th className="text-right">Seguros e imp.</th><th className="text-right">Otros</th><th className="text-right">Margen</th><th className="text-right">Costo/km</th><th className="text-right">Ingreso/km</th><th className="text-right">Días trab. / parado</th><th className="text-right">% productivo</th></tr></thead>
              <tbody>
                {t.camiones.map((c) => (
                  <tr key={c.equipo.id}>
                    <td className="font-medium"><Link className="text-marca-700 hover:underline" href={`/rentabilidad/camiones/${c.equipo.id}?${p.qs}`}>{unidadCamion.get(c.equipo.id) ?? c.equipo.patente ?? c.equipo.interno}</Link><div className="whitespace-nowrap text-xs font-normal text-gray-600">{choferCamion.get(c.equipo.id) ?? "Sin chofer asignado"}</div></td>
                    <td className="text-right">{c.viajes}</td><td className="text-right">{num(c.km)}</td>
                    <td className="text-right">{$(c.comp.ingresos)}</td><td className="text-right">{$(c.comp.chofer)}</td><td className="text-right">{$(c.comp.combustible)}</td>
                    <td className="text-right">{$(c.comp.peajes.add(c.comp.viaticos).add(c.comp.gastosViaje))}</td><td className="text-right">{$(c.comp.mantenimiento)}</td><td className="text-right">{$(c.comp.cubiertas)}</td>
                    <td className="text-right">{$(c.comp.segurosImpuestos)}</td><td className="text-right">{$(c.comp.otros)}</td>
                    <td className={`text-right font-semibold ${rojo(c.ind.margen)}`}>{$(c.ind.margen)}<div className="text-xs font-normal text-gray-500">{c.ind.margenPorc ? `${num(c.ind.margenPorc.toString())} %` : ""}</div></td>
                    <td className="text-right">{$(c.ind.costoKm)}</td><td className="text-right">{$(c.ind.ingresoKm)}</td>
                    <td className="text-right">{num(c.ind.diasTrabajando)} / {num(c.ind.diasParado)}</td><td className="text-right">{num(c.ind.productivoPorc)} %</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="p-3 text-xs text-gray-500">Ingresos: lo facturado (neto) de los viajes del camión a clientes que no son Campo Fértil, sin los movimientos internos (su costo sí cuenta). Km: los informados en «Km por mes» (Flota) según las fechas elegidas (un mes tomado en parte cuenta la parte proporcional a sus días); si un camión no los tiene, el odómetro de las cargas de combustible. Los costos del acoplado se reparten entre los tractores con los que viajó. Días trabajando = días con viaje; % productivo = días con viaje / días del período. Km cargados y vacíos no se calculan porque los viajes no registran km (cambio FB-008).</p>
        </section>
      )}

      {(vista === "choferes" || vista === "clientes" || vista === "circuitos" || vista === "fleteros") && (() => {
        const filas = t[vista];
        const titulo = { choferes: "Chofer", clientes: "Cliente", circuitos: "Origen → destino", fleteros: "Fletero" }[vista];
        return (
          <section className="tarjeta overflow-x-auto">
            {filas.length === 0 ? <Vacio>Sin viajes en el período.</Vacio> : (
              <table className="tabla">
                <thead><tr><th>{titulo}</th><th className="text-right">Viajes</th><th className="text-right">Toneladas</th><th className="text-right">Ingresos</th><th className="text-right">Costo directo</th><th className="text-right">Costo total</th><th className="text-right">Margen</th><th className="text-right">Margen %</th><th className="text-right">Margen por t</th></tr></thead>
                <tbody>
                  {filas.map((g) => (
                    <tr key={g.clave}>
                      <td className="font-medium">{vista === "clientes" ? <Link className="text-marca-700 hover:underline" href={`/viajes?cliente=${g.clave}`}>{g.nombre}</Link> : vista === "choferes" ? <Link className="text-marca-700 hover:underline" href={`/choferes/${g.clave}`}>{g.nombre}</Link> : g.nombre}</td>
                      <td className="text-right">{g.viajes}</td><td className="text-right">{num(g.toneladas.toDecimalPlaces(2).toString())}</td>
                      <td className="text-right">{$(g.ingreso)}</td><td className="text-right">{$(g.costoDirecto)}</td><td className="text-right">{$(g.costo)}</td>
                      <td className={`text-right font-semibold ${rojo(g.margen)}`}>{$(g.margen)}</td><td className="text-right">{porc(g.margen, g.ingreso)}</td>
                      <td className="text-right">{g.toneladas.isZero() ? "—" : $(g.margen.div(g.toneladas).toDecimalPlaces(2))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="p-3 text-xs text-gray-500">Costo directo: lo propio de cada viaje (fletero, comisión, peajes, viáticos, combustible cargado al viaje). Costo total: además el sueldo fijo del chofer y los costos del camión (mantenimiento, cubiertas, seguros, combustible no imputado) repartidos entre sus viajes según lo facturado.</p>
          </section>
        );
      })()}

      {vista === "viajes" && (
        <section className="tarjeta overflow-x-auto">
          {t.viajes.length === 0 ? <Vacio>Sin viajes en el período.</Vacio> : (
            <table className="tabla">
              <thead><tr><th>Viaje</th><th>Fecha</th><th>Cliente</th><th>Recorrido</th><th>Transporte</th><th className="text-right">Ingreso</th><th className="text-right">Directo</th><th className="text-right">Sueldo</th><th className="text-right">Camión</th><th className="text-right">Margen</th></tr></thead>
              <tbody>
                {[...t.viajes].sort((a, b) => a.margen.cmp(b.margen)).slice(0, 300).map((x) => (
                  <tr key={x.v.id}>
                    <td className="font-medium"><Link className="text-marca-700 hover:underline" href={`/viajes/${x.v.id}`}>{x.numero}</Link></td>
                    <td className="whitespace-nowrap">{fecha(x.v.fecha)}</td><td>{x.v.cliente.razonSocial}</td><td className="text-xs">{x.v.origen.nombre} → {x.v.destino.nombre}</td>
                    <td className="text-xs">{x.v.tipoTransporte === "CONTRATADO" ? `Fletero: ${x.v.transportista?.razonSocial ?? "—"}` : nombreUnidad(x.v.camion, x.v.acoplado)}</td>
                    <td className="text-right">{$(x.r.ingreso)}</td><td className="text-right">{$(x.r.costoTotal)}</td><td className="text-right">{$(x.sueldo)}</td><td className="text-right">{$(x.flota)}</td>
                    <td className={`text-right font-semibold ${rojo(x.margen)}`}>{$(x.margen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="p-3 text-xs text-gray-500">Ordenados del menor al mayor margen. Total de ingresos del período: {$(ingresos)}.</p>
        </section>
      )}
    </>
  );
}
