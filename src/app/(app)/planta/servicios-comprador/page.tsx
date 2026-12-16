import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha } from "@/lib/formato";
import { Aviso, Encabezado, Kpi, Vacio } from "@/components/ui";
import { numeroEgreso } from "@/lib/planta/egresos";
import { CONCEPTOS_GASTO_COMPRADOR, nombreConceptoGasto } from "@/lib/planta/serviciosCalculo";
import { listarServiciosComprador } from "@/lib/planta/serviciosComprador";
import { TablaServicios } from "./TablaServicios";
import { facturaServiciosAccion } from "./acciones";

export const metadata = { title: "Servicios de los compradores" };
type SP = { comprador?: string; desde?: string; hasta?: string; estado?: string; servicio?: string; q?: string; ok?: string; error?: string };

/** FB-430: los servicios que cobran los compradores por cada CTG: lo pendiente de facturar, con factura y dólar. */
export default async function ServiciosComprador({ searchParams }: { searchParams: Promise<SP> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const sp = await searchParams;
  const estado = sp.estado === "con" || sp.estado === "todos" ? sp.estado : "sin";
  const compradorId = Number(sp.comprador) || null;
  const [ss, compradores, pend, dolar] = await Promise.all([
    listarServiciosComprador({ compradorId, desde: sp.desde, hasta: sp.hasta, estado, concepto: sp.servicio, q: sp.q }),
    prisma.cliente.findMany({ where: { egresosComprados: { some: { servicios: { some: {} } } } }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.servicioEgreso.groupBy({ by: ["moneda"], where: { factura: null, egreso: { anulado: false, ...(compradorId ? { compradorId } : {}) } }, _sum: { importe: true }, _count: true }),
    prisma.cotizacion.findFirst({ where: { tipo: "DOLAR_DIVISA" }, orderBy: { fecha: "desc" }, select: { valor: true } }),
  ]);
  const volver = `?${new URLSearchParams(Object.entries({ comprador: sp.comprador, desde: sp.desde, hasta: sp.hasta, estado: sp.estado, servicio: sp.servicio, q: sp.q }).filter(([, v]) => v) as [string, string][]).toString()}`;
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
      <form className="tarjeta mb-3 flex flex-wrap items-end gap-2 p-3 text-sm">
        <label className="block"><span className="etiqueta">Comprador</span><select name="comprador" defaultValue={sp.comprador ?? ""} className="input w-auto"><option value="">Todos</option>{compradores.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Mostrar</span><select name="estado" defaultValue={estado} className="input w-auto"><option value="sin">Pendientes de facturar</option><option value="con">Con factura</option><option value="todos">Todos</option></select></label>
        <label className="block"><span className="etiqueta">Servicio</span><select name="servicio" defaultValue={sp.servicio ?? ""} className="input w-auto"><option value="">Todos</option>{CONCEPTOS_GASTO_COMPRADOR.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={sp.desde} className="input w-auto" /></label>
        <label className="block"><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={sp.hasta} className="input w-auto" /></label>
        <label className="block"><span className="etiqueta">CTG / carta de porte</span><input name="q" defaultValue={sp.q} className="input w-40" /></label>
        <button className="btn-secundario">Ver</button>
      </form>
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
