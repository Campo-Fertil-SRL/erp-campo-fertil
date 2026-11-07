import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado, Vacio } from "@/components/ui";
import { fecha, num, pesos } from "@/lib/formato";
import { ESTADOS_SERVICIO } from "@/lib/planta/calculos";
import { numeroIngreso } from "@/lib/planta/servicio";
import { estadoServiciosAccion } from "../acciones";

export const metadata = { title: "Planta · Servicios a productores" };

/** Cuenta de servicios de planta por productor (FB-160): paritaria, secado, fumigación e inhibidor de olor de cada ingreso, con su estado.
 *  Se tildan y se pasan a facturado (con N° de factura), cobrado o descontado. */
export default async function ServiciosPlanta({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const sp = await searchParams;
  const estado = ESTADOS_SERVICIO.some(([k]) => k === sp.estado) ? sp.estado : sp.estado === "todos" ? undefined : "PENDIENTE";
  // FB-165: lo de Campo Fértil (propio) no se factura: no aparece acá (va como gasto del campo)
  const where = { anulado: false, totalUsd: { gt: 0 }, estadoServicios: { not: "INTERNO" }, ...(sp.productor ? { productorId: Number(sp.productor) } : {}), ...(estado ? { estadoServicios: estado } : {}) };
  const [ingresos, productores, resumen] = await Promise.all([
    prisma.ingresoPlanta.findMany({ where, include: { productor: true, producto: true }, orderBy: [{ fecha: "asc" }, { numero: "asc" }], take: 2000 }),
    prisma.cliente.findMany({ where: { ingresosPlanta: { some: { totalUsd: { gt: 0 }, estadoServicios: { not: "INTERNO" } } } }, orderBy: { razonSocial: "asc" } }),
    prisma.ingresoPlanta.groupBy({ by: ["productorId", "estadoServicios"], where: { anulado: false, totalUsd: { gt: 0 }, estadoServicios: { not: "INTERNO" } }, _sum: { totalServicios: true } }),
  ]);
  const volver = `/planta/servicios?${new URLSearchParams(Object.entries({ productor: sp.productor ?? "", estado: sp.estado ?? "" }).filter(([, x]) => x))}`;
  const total = ingresos.reduce((a, i) => a + Number(i.totalServicios), 0);
  return (
    <>
      <Encabezado titulo="Planta · Servicios a productores" subtitulo="Paritaria, secado, fumigación e inhibidor de olor de cada ingreso, por productor y estado. El precio de cada cliente se ajusta acá, al facturar." volver="/planta" />
      {sp.ok && <Aviso>{sp.ok}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <section className="tarjeta mb-4 overflow-x-auto p-4">
        <h2 className="mb-2 text-sm font-semibold">Saldo por productor (final con IVA)</h2>
        {!productores.length ? <Vacio>Sin servicios cargados.</Vacio> : (
          <table className="tabla text-sm">
            <thead><tr><th>Productor</th>{ESTADOS_SERVICIO.map(([k, t]) => <th key={k} className="text-right">{t}</th>)}</tr></thead>
            <tbody>{productores.map((p) => (
              <tr key={p.id}><td><Link className="text-marca-700 hover:underline" href={`/planta/servicios?productor=${p.id}&estado=todos`}>{p.razonSocial}</Link></td>
                {ESTADOS_SERVICIO.map(([k]) => { const v = resumen.find((r) => r.productorId === p.id && r.estadoServicios === k)?._sum.totalServicios; return <td key={k} className={`text-right ${k === "PENDIENTE" && v ? "font-semibold text-amber-800" : ""}`}>{v ? pesos(v) : "—"}</td>; })}</tr>
            ))}</tbody>
          </table>
        )}
      </section>
      <form className="mb-3 flex flex-wrap items-end gap-2">
        <label><span className="etiqueta">Productor</span><select name="productor" defaultValue={sp.productor ?? ""} className="input w-64"><option value="">Todos</option>{productores.map((p) => <option key={p.id} value={p.id}>{p.razonSocial}</option>)}</select></label>
        <label><span className="etiqueta">Estado</span><select name="estado" defaultValue={sp.estado ?? "PENDIENTE"} className="input w-auto">{ESTADOS_SERVICIO.map(([k, t]) => <option key={k} value={k}>{t}</option>)}<option value="todos">Todos</option></select></label>
        <button className="btn-secundario">Ver</button>
      </form>
      <form action={estadoServiciosAccion} className="tarjeta overflow-x-auto p-0">
        <input type="hidden" name="volver" value={volver} />
        {!ingresos.length ? <div className="p-4"><Vacio>No hay servicios con esos filtros.</Vacio></div> : (
          <table className="tabla text-sm">
            <thead><tr><th></th><th>Ingreso</th><th>Fecha</th><th>Productor</th><th>Cereal</th><th className="text-right">Kg s/merma</th><th className="text-right">Puntos</th><th className="text-right">Paritaria</th><th className="text-right">Secado</th><th className="text-right">Fumig.</th><th className="text-right">Inhib.</th><th className="text-right">U$D</th><th className="text-right">TC</th><th className="text-right">Final</th><th>Estado</th><th>Factura</th></tr></thead>
            <tbody>{ingresos.map((i) => (
              <tr key={i.id}>
                <td><input type="checkbox" name="ingreso" value={i.id} /></td>
                <td><Link className="text-marca-700 hover:underline" href={`/planta/${i.id}`}>{numeroIngreso(i.numero)}</Link></td>
                <td className="whitespace-nowrap">{fecha(i.fecha)}</td><td>{i.productor.razonSocial}</td><td>{i.producto.nombre}</td>
                <td className="text-right">{num(i.kgSinMerma)}</td><td className="text-right">{i.puntos ? num(i.puntos.toString()) : "—"}</td>
                <td className="text-right">{num(i.usdParitaria.toString())}</td><td className="text-right">{num(i.usdSecado.toString())}</td><td className="text-right">{num(i.usdFumigacion.toString())}</td><td className="text-right">{num(i.usdInhibidor.toString())}</td>
                <td className="text-right font-medium">{num(i.totalUsd.toString())}</td><td className="text-right">{i.tipoCambio ? num(i.tipoCambio.toString()) : "—"}</td>
                <td className="text-right font-medium">{pesos(i.totalServicios)}</td>
                <td className="text-xs">{ESTADOS_SERVICIO.find(([k]) => k === i.estadoServicios)?.[1]}</td><td className="text-xs">{i.numeroFactura ?? "—"}</td>
              </tr>
            ))}</tbody>
            <tfoot><tr className="border-t-2 font-semibold"><td colSpan={13}>Total ({ingresos.length})</td><td className="text-right">{pesos(total)}</td><td colSpan={2} /></tr></tfoot>
          </table>
        )}
        {ingresos.length > 0 && tienePermiso(u, "planta.editar") && (
          <div className="flex flex-wrap items-end gap-2 border-t border-gray-100 p-3">
            <label><span className="etiqueta">Pasar los tildados a</span><select name="estado" className="input w-auto" defaultValue="FACTURADO">{ESTADOS_SERVICIO.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
            <label><span className="etiqueta">N° de factura (si se facturó)</span><input name="numeroFactura" className="input w-48" /></label>
            <span className="w-full text-xs font-medium text-gray-700">Precio para este cliente (opcional, U$D por tonelada; secado por punto). Lo que dejes vacío queda como estaba en cada ingreso:</span>
            {([["precioParitaria", "Paritaria"], ["precioSecado", "Secado"], ["precioFumigacion", "Fumigación"], ["precioInhibidor", "Inhibidor de olor"], ["tipoCambio", "Dólar oficial BNA"]] as const).map(([k, t]) => (
              <label key={k}><span className="etiqueta">{t}</span><input name={k} className="input w-28 text-right" inputMode="decimal" /></label>
            ))}
            <button className="btn-primario">Aplicar</button>
          </div>
        )}
      </form>
    </>
  );
}
