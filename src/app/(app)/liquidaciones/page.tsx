import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { ESTADOS_LIQUIDACION, infoLiquidacion, numeroLiquidacion } from "@/lib/liquidaciones";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Liquidaciones" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "numero", titulo: "N°", fija: true }, { clave: "chofer", titulo: "Chofer" }, { clave: "periodo", titulo: "Período" },
  { clave: "viajes", titulo: "Viajes", numerica: true }, { clave: "toneladas", titulo: "t", numerica: true }, { clave: "facturacion", titulo: "Base (tarifa chofer)", numerica: true },
  { clave: "comision", titulo: "Comisión", numerica: true }, { clave: "sueldo", titulo: "Sueldo", numerica: true, oculta: true }, { clave: "viaticos", titulo: "Viáticos", numerica: true, oculta: true },
  { clave: "adicionales", titulo: "Adicionales", numerica: true, oculta: true }, { clave: "descuentos", titulo: "Descuentos", numerica: true, oculta: true },
  { clave: "total", titulo: "Total", numerica: true }, { clave: "estado", titulo: "Estado" },
];

export default async function Liquidaciones({ searchParams }: { searchParams: Promise<{ estado?: string; chofer?: string; vista?: string }> }) {
  const u = await requerirPermisoPagina("liquidaciones.ver");
  const sp = await searchParams;
  const vistas = await vistasPantalla(u, "liquidaciones", sp, "/liquidaciones");
  const [liqs, choferes, pendientes] = await Promise.all([
    prisma.liquidacion.findMany({ where: { ...(sp.estado ? { estado: sp.estado } : {}), ...(sp.chofer ? { choferId: Number(sp.chofer) } : {}) }, include: { chofer: true }, orderBy: { numero: "desc" }, take: 200 }),
    prisma.chofer.findMany({ orderBy: { apellido: "asc" } }),
    prisma.viaje.groupBy({ by: ["choferId"], where: { estado: "FINALIZADO", tipoTransporte: "PROPIO", liquidacionId: null, choferId: { not: null } }, _count: true, _sum: { comisionImporte: true } }),
  ]);
  const nombre = (id: number | null) => { const c = choferes.find((x) => x.id === id); return c ? `${c.apellido}, ${c.nombre}` : "—"; };
  return (
    <>
      <Encabezado titulo="Liquidaciones de choferes" volver="/cuenta-corriente-choferes">
        {tienePermiso(u, "liquidaciones.crear") && <Link href="/liquidaciones/nueva" className="btn-primario">+ Nueva liquidación</Link>}
      </Encabezado>
      {pendientes.length > 0 && (
        <section className="tarjeta mb-5 p-4 text-sm">
          <h2 className="mb-2 font-semibold">Choferes con viajes pendientes de liquidar</h2>
          <ul className="space-y-1">{pendientes.map((p) => <li key={p.choferId}><Insignia color="amber">{p._count} viajes</Insignia> {nombre(p.choferId)} — comisión acumulada {pesos(p._sum.comisionImporte ?? 0)}</li>)}</ul>
        </section>
      )}
      <form className="mb-4 flex flex-wrap gap-2">
        {sp.vista && <input type="hidden" name="vista" value={sp.vista} />}
        <select name="estado" defaultValue={sp.estado ?? ""} className="input w-auto"><option value="">Todos los estados</option>{ESTADOS_LIQUIDACION.map((e) => <option key={e.codigo} value={e.codigo}>{e.nombre}</option>)}</select>
        <select name="chofer" defaultValue={sp.chofer ?? ""} className="input w-auto"><option value="">Todos los choferes</option>{choferes.map((c) => <option key={c.id} value={c.id}>{c.apellido}, {c.nombre}</option>)}</select>
        <button className="btn-secundario">Filtrar</button>
      </form>
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>No hay liquidaciones.</Vacio>}
        filas={liqs.map((l) => ({
          id: l.id, clase: l.estado === "ANULADA" ? "opacity-50" : undefined,
          celdas: {
            numero: cel(<Link className="font-medium text-marca-700 hover:underline" href={`/liquidaciones/${l.id}`}>{numeroLiquidacion(l.numero)}</Link>, l.numero),
            chofer: cel(`${l.chofer.apellido}, ${l.chofer.nombre}`),
            periodo: cel(<span className="whitespace-nowrap">{fecha(l.desde)} – {fecha(l.hasta)}</span>, l.desde),
            viajes: cel(l.cantidadViajes), toneladas: cel(num(l.toneladas), l.toneladas),
            facturacion: cel(pesos(l.facturacion), l.facturacion), comision: cel(pesos(l.comision), l.comision),
            sueldo: cel(pesos(l.sueldo), l.sueldo), viaticos: cel(pesos(l.viaticos), l.viaticos), adicionales: cel(pesos(l.adicionales), l.adicionales), descuentos: cel(pesos(l.descuentos), l.descuentos),
            total: cel(<span className="font-medium">{pesos(l.total)}</span>, l.total),
            estado: cel(<Insignia color={infoLiquidacion(l.estado).color}>{infoLiquidacion(l.estado).nombre}</Insignia>, infoLiquidacion(l.estado).nombre),
          },
        }))}
      />
    </>
  );
}
