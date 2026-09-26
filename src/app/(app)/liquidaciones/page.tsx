import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { ESTADOS_LIQUIDACION, infoLiquidacion, numeroLiquidacion } from "@/lib/liquidaciones";
import { Encabezado, Insignia, Vacio } from "@/components/ui";

export const metadata = { title: "Liquidaciones" };

export default async function Liquidaciones({ searchParams }: { searchParams: Promise<{ estado?: string; chofer?: string }> }) {
  const u = await requerirPermisoPagina("liquidaciones.ver");
  const sp = await searchParams;
  const [liqs, choferes, pendientes] = await Promise.all([
    prisma.liquidacion.findMany({ where: { ...(sp.estado ? { estado: sp.estado } : {}), ...(sp.chofer ? { choferId: Number(sp.chofer) } : {}) }, include: { chofer: true }, orderBy: { numero: "desc" }, take: 200 }),
    prisma.chofer.findMany({ orderBy: { apellido: "asc" } }),
    prisma.viaje.groupBy({ by: ["choferId"], where: { estado: "FINALIZADO", tipoTransporte: "PROPIO", liquidacionId: null, choferId: { not: null } }, _count: true, _sum: { comisionImporte: true } }),
  ]);
  const nombre = (id: number | null) => { const c = choferes.find((x) => x.id === id); return c ? `${c.apellido}, ${c.nombre}` : "—"; };
  return (
    <>
      <Encabezado titulo="Liquidaciones de choferes">
        {tienePermiso(u, "liquidaciones.crear") && <Link href="/liquidaciones/nueva" className="btn-primario">+ Nueva liquidación</Link>}
      </Encabezado>
      {pendientes.length > 0 && (
        <section className="tarjeta mb-5 p-4 text-sm">
          <h2 className="mb-2 font-semibold">Choferes con viajes pendientes de liquidar</h2>
          <ul className="space-y-1">{pendientes.map((p) => <li key={p.choferId}><Insignia color="amber">{p._count} viajes</Insignia> {nombre(p.choferId)} — comisión acumulada {pesos(p._sum.comisionImporte ?? 0)}</li>)}</ul>
        </section>
      )}
      <form className="mb-4 flex flex-wrap gap-2">
        <select name="estado" defaultValue={sp.estado ?? ""} className="input w-auto"><option value="">Todos los estados</option>{ESTADOS_LIQUIDACION.map((e) => <option key={e.codigo} value={e.codigo}>{e.nombre}</option>)}</select>
        <select name="chofer" defaultValue={sp.chofer ?? ""} className="input w-auto"><option value="">Todos los choferes</option>{choferes.map((c) => <option key={c.id} value={c.id}>{c.apellido}, {c.nombre}</option>)}</select>
        <button className="btn-secundario">Filtrar</button>
      </form>
      <div className="tarjeta overflow-x-auto">
        {liqs.length === 0 ? <Vacio>No hay liquidaciones.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>N°</th><th>Chofer</th><th>Período</th><th className="text-right">Viajes</th><th className="text-right">t</th><th className="text-right">Facturación</th><th className="text-right">Comisión</th><th className="text-right">Total</th><th>Estado</th></tr></thead>
            <tbody>
              {liqs.map((l) => (
                <tr key={l.id} className={l.estado === "ANULADA" ? "opacity-50" : ""}>
                  <td><Link className="font-medium text-marca-700 hover:underline" href={`/liquidaciones/${l.id}`}>{numeroLiquidacion(l.numero)}</Link></td>
                  <td>{l.chofer.apellido}, {l.chofer.nombre}</td><td className="whitespace-nowrap">{fecha(l.desde)} – {fecha(l.hasta)}</td>
                  <td className="text-right">{l.cantidadViajes}</td><td className="text-right">{num(l.toneladas)}</td><td className="text-right">{pesos(l.facturacion)}</td><td className="text-right">{pesos(l.comision)}</td>
                  <td className="text-right font-medium">{pesos(l.total)}</td><td><Insignia color={infoLiquidacion(l.estado).color}>{infoLiquidacion(l.estado).nombre}</Insignia></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
