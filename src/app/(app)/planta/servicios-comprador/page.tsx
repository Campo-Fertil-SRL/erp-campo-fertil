import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha } from "@/lib/formato";
import { Aviso, Encabezado, Kpi, Vacio } from "@/components/ui";
import { numeroEgreso } from "@/lib/planta/egresos";
import { CONCEPTOS_GASTO_COMPRADOR, nombreConceptoGasto } from "@/lib/planta/serviciosCalculo";
import { egresosSinServicios, listarServiciosComprador, totalesPorFactura } from "@/lib/planta/serviciosComprador";
import Link from "next/link";
import { TablaServicios } from "./TablaServicios";
import { agregarFaltantesAccion, calcularFaltantesAccion, facturaServiciosAccion } from "./acciones";

export const metadata = { title: "Servicios de los compradores" };
type SP = { comprador?: string; desde?: string; hasta?: string; estado?: string; servicio?: string; q?: string; factura?: string; ok?: string; error?: string };

/** FB-430: los servicios que cobran los compradores por cada CTG: lo pendiente de facturar, con factura y dólar. */
export default async function ServiciosComprador({ searchParams }: { searchParams: Promise<SP> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const sp = await searchParams;
  const estado = sp.estado === "con" || sp.estado === "todos" ? sp.estado : "sin";
  const compradorId = Number(sp.comprador) || null;
  const [ss, compradores, pend, dolar, sinSrv, porFactura] = await Promise.all([
    listarServiciosComprador({ compradorId, desde: sp.desde, hasta: sp.hasta, estado, concepto: sp.servicio, q: sp.q, factura: sp.factura }),
    prisma.cliente.findMany({ where: { egresosComprados: { some: { servicios: { some: {} } } } }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.servicioEgreso.groupBy({ by: ["moneda"], where: { factura: null, egreso: { anulado: false, ...(compradorId ? { compradorId } : {}) } }, _sum: { importe: true }, _count: true }),
    prisma.cotizacion.findFirst({ where: { tipo: "DOLAR_DIVISA" }, orderBy: { fecha: "desc" }, select: { valor: true } }),
    egresosSinServicios(compradorId), // FB-434
    totalesPorFactura(compradorId), // FB-444
  ]);
  const calculables = sinSrv.filter((e) => e.calculable).length;
  const volver = `?${new URLSearchParams(Object.entries({ comprador: sp.comprador, desde: sp.desde, hasta: sp.hasta, estado: sp.estado, servicio: sp.servicio, q: sp.q, factura: sp.factura }).filter(([, v]) => v) as [string, string][]).toString()}`;
  const p = (m: string) => pend.find((x) => x.moneda === m);
  const fmt = (v: number) => v.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <>
      <Encabezado titulo="Servicios de los compradores" subtitulo="Lo que cobra cada comprador por cada CTG (se calcula en el egreso con su lista de precios). Tildá los que vienen en una factura y asignale el N° y el dólar para pasarlos a pesos." volver="/planta" />
      {sp.ok && <Aviso>{sp.ok}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Kpi titulo="Pendiente de facturar (US$)" valor={`US$ ${fmt(Number(p("USD")?._sum.importe ?? 0))}`} detalle={`${p("USD")?._count ?? 0} servicio(s)`} />
        <Kpi titulo="Pendiente de facturar ($)" valor={`$ ${fmt(Number(p("ARS")?._sum.importe ?? 0))}`} detalle={`${p("ARS")?._count ?? 0} servicio(s)`} />
        <Kpi titulo="Pendiente en pesos, aprox." valor={!dolar && Number(p("USD")?._sum.importe ?? 0) > 0 ? "—" : `$ ${fmt(Number(p("USD")?._sum.importe ?? 0) * Number(dolar?.valor ?? 0) + Number(p("ARS")?._sum.importe ?? 0))}`} detalle={dolar ? `con el dólar divisa $ ${fmt(Number(dolar.valor))}` : "sin dólar cargado: falta para pasar lo de US$"} />
      </div>
      {/* FB-441: un servicio nuevo en la lista de precios: agregarlo a los egresos que ya tienen servicios */}
      {tienePermiso(u, "planta.editar") && (
        <form action={agregarFaltantesAccion} className="tarjeta mb-4 flex flex-wrap items-center gap-2 p-3 text-sm">
          <input type="hidden" name="comprador" value={compradorId ?? ""} />
          <span className="font-medium">¿Agregaste un servicio a la lista de precios?</span>
          <select name="concepto" required className="input w-auto !py-1" defaultValue=""><option value="">Elegí el servicio…</option>{CONCEPTOS_GASTO_COMPRADOR.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
          <button className="btn-secundario">Agregarlo a los egresos</button>
          <span className="text-xs text-gray-500">Se agrega solo ese servicio a cada egreso{compradorId ? " de este comprador" : ""} que no lo tiene, calculado con sus kg y humedad. Los demás servicios de cada egreso (y sus facturas) no se tocan.</span>
        </form>
      )}
      {/* FB-434: los egresos que todavía no tienen servicios cargados, con el motivo */}
      {sinSrv.length > 0 && (
        <details className="tarjeta mb-4 p-3 text-sm" open={!!calculables}>
          <summary className="cursor-pointer font-medium">Egresos sin servicios cargados: {sinSrv.length}{calculables ? ` (${calculables} se pueden calcular)` : ""}</summary>
          {tienePermiso(u, "planta.editar") && calculables > 0 && (
            <form action={calcularFaltantesAccion} className="mt-2"><input type="hidden" name="comprador" value={compradorId ?? ""} /><button className="btn-primario">Calcular los servicios de los {calculables} egreso(s) que se pueden</button><span className="ml-2 text-xs text-gray-500">Con la lista de precios de cada comprador; no toca los que ya tienen servicios.</span></form>
          )}
          <div className="mt-2 max-h-96 overflow-auto">
            <table className="tabla text-sm">
              <thead><tr><th>Fecha</th><th>Egreso · CTG</th><th>De quién</th><th>Comprador</th><th>Cereal</th><th className="text-right">Kg descarga</th><th className="text-right">Humedad</th><th>Motivo</th></tr></thead>
              <tbody>{sinSrv.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap">{fecha(e.fecha)}</td>
                  <td className="text-xs"><Link className="text-marca-700 hover:underline" href={`/planta/egresos/${e.id}`}>{numeroEgreso(e.numero)}</Link><span className="block text-gray-500">{e.ctg ?? e.cartaPorte ?? "—"}</span></td>
                  <td className="text-xs">{e.titular.razonSocial}</td><td className="text-xs">{e.comprador?.razonSocial ?? "—"}</td><td className="text-xs">{e.producto.nombre}</td>
                  <td className="text-right">{e.kgDescargados === null ? "—" : e.kgDescargados.toLocaleString("es-AR")}</td>
                  <td className="text-right">{e.humedadDescarga === null ? "—" : `${Number(e.humedadDescarga).toLocaleString("es-AR")} %`}</td>
                  <td className={`text-xs ${e.calculable ? "text-green-800" : "text-amber-700"}`}>{e.motivo}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      )}
      {/* FB-444: cuánto suma cada factura (y lo que no tiene factura); clic para ver sus servicios */}
      {porFactura.length > 0 && (
        <details className="tarjeta mb-4 p-3 text-sm" open>
          <summary className="cursor-pointer font-medium">Por factura{compradorId ? " (de este comprador)" : ""}: {porFactura.filter((x) => x.factura).length} factura(s)</summary>
          <div className="mt-2 max-h-80 overflow-auto">
            <table className="tabla text-sm">
              <thead className="sticky top-0"><tr><th className="!bg-marca-50">Factura</th><th className="!bg-marca-50">Fecha</th><th className="!bg-marca-50 text-right">Servicios</th><th className="!bg-marca-50 text-right">US$</th><th className="!bg-marca-50 text-right">$</th><th className="!bg-marca-50 text-right">En pesos</th></tr></thead>
              <tbody>{porFactura.map((x) => {
                const href = `/planta/servicios-comprador?${new URLSearchParams({ ...(compradorId ? { comprador: String(compradorId) } : {}), ...(x.factura ? { factura: x.factura, estado: "todos" } : { estado: "sin" }) }).toString()}`;
                const activa = x.factura ? sp.factura === x.factura : !sp.factura && estado === "sin";
                return (
                  <tr key={x.factura ?? "-"} className={activa ? "bg-marca-50" : ""}>
                    <td><Link className="text-marca-700 hover:underline" href={href}>{x.factura ?? "Sin factura (pendiente)"}</Link></td>
                    <td className="whitespace-nowrap">{x.fecha ? fecha(x.fecha) : ""}</td>
                    <td className="text-right">{x.servicios}</td>
                    <td className="whitespace-nowrap text-right">{x.usd ? `US$ ${fmt(x.usd)}` : "—"}</td>
                    <td className="whitespace-nowrap text-right">{x.ars ? `$ ${fmt(x.ars)}` : "—"}</td>
                    <td className="whitespace-nowrap text-right">{x.faltaDolar ? (x.factura ? <span className="text-amber-700" title="Hay servicios en US$ sin el dólar de la factura">falta el dólar</span> : dolar ? <span title={`aprox., con el dólar divisa $ ${fmt(Number(dolar.valor))}`}>≈ $ {fmt(x.pesos + x.usd * Number(dolar.valor))}</span> : "—") : `$ ${fmt(x.pesos)}`}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        </details>
      )}
      {/* key: al ir a una factura desde el resumen, los filtros muestran lo que se está viendo */}
      <form key={volver} className="tarjeta mb-3 flex flex-wrap items-end gap-2 p-3 text-sm">
        <label className="block"><span className="etiqueta">Comprador</span><select name="comprador" defaultValue={sp.comprador ?? ""} className="input w-auto"><option value="">Todos</option>{compradores.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Mostrar</span><select name="estado" defaultValue={estado} className="input w-auto"><option value="sin">Pendientes de facturar</option><option value="con">Con factura</option><option value="todos">Todos</option></select></label>
        <label className="block"><span className="etiqueta">Servicio</span><select name="servicio" defaultValue={sp.servicio ?? ""} className="input w-auto"><option value="">Todos</option>{CONCEPTOS_GASTO_COMPRADOR.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={sp.desde} className="input w-auto" /></label>
        <label className="block"><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={sp.hasta} className="input w-auto" /></label>
        <label className="block"><span className="etiqueta">CTG / carta de porte</span><input name="q" defaultValue={sp.q} className="input w-40" /></label>
        <label className="block"><span className="etiqueta">N° de factura</span><input name="factura" defaultValue={sp.factura} list="facturas-servicios" className="input w-44" placeholder="todas" /><datalist id="facturas-servicios">{porFactura.filter((x) => x.factura).map((x) => <option key={x.factura} value={x.factura!} />)}</datalist></label>
        <button className="btn-secundario">Ver</button>
      </form>
      {/* FB-444: el total de lo que se ve (arriba, sin bajar hasta el final de la lista) */}
      {ss.length > 0 && (() => {
        const usd = ss.filter((x) => x.moneda === "USD").reduce((a, x) => a + Number(x.importe), 0), ars = ss.filter((x) => x.moneda !== "USD").reduce((a, x) => a + Number(x.importe), 0);
        const conDolar = ss.every((x) => x.moneda !== "USD" || x.cotizacion), pesos = ss.reduce((a, x) => a + (x.moneda === "USD" ? Number(x.importe) * Number(x.cotizacion ?? 0) : Number(x.importe)), 0);
        return <p className="mb-2 text-sm">{sp.factura ? <>Factura <b>{sp.factura}</b>: </> : estado === "sin" ? "Sin factura: " : ""}{ss.length} servicio(s) · <b>{[usd ? `US$ ${fmt(usd)}` : null, ars ? `$ ${fmt(ars)}` : null].filter(Boolean).join(" + ") || "—"}</b>{conDolar && usd ? <> · en pesos <b>$ {fmt(pesos)}</b> (con el dólar de cada factura)</> : !conDolar && dolar ? <> · en pesos ≈ $ {fmt(ars + usd * Number(dolar.valor))} (con el dólar divisa de hoy)</> : null}</p>;
      })()}
      {!ss.length ? <Vacio>{estado === "sin" ? "No hay servicios pendientes de facturar con estos filtros." : "No hay servicios con estos filtros."}</Vacio> : (
        <TablaServicios accion={facturaServiciosAccion} volver={volver} dolar={dolar ? Number(dolar.valor) : null} hoy={new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10)} puede={tienePermiso(u, "planta.editar")}
          filas={ss.map((s) => {
            const n = (v: { toString(): string } | null) => (v === null ? "" : Number(v.toString()).toLocaleString("es-AR", { maximumFractionDigits: 4 }));
            const unidad = s.calculo === "UNIDAD" ? "" : " t";
            return { id: s.id, egresoId: s.egresoId, egreso: numeroEgreso(s.egreso.numero), fecha: fecha(s.egreso.fecha), ctg: s.egreso.ctg ?? s.egreso.cartaPorte ?? "—", comprador: s.egreso.comprador?.razonSocial ?? "—", cereal: s.egreso.producto.nombre,
              servicio: nombreConceptoGasto(s.concepto), detalle: `${n(s.precio)} × ${s.puntos ? `${n(s.puntos)} pts × ` : ""}${n(s.cantidad)}${unidad}`, importe: Number(s.importe), moneda: s.moneda, factura: s.factura ?? "", cotizacion: s.cotizacion ? Number(s.cotizacion) : null, fechaFactura: s.fechaFactura ? fecha(s.fechaFactura) : "" };
          })} />
      )}
    </>
  );
}
