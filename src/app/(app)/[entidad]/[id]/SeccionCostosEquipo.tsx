import Link from "next/link";
import { prisma } from "@/lib/db";
import { costosEquipo } from "@/lib/flota/consultas";
import { nivelVencimiento, COLOR_NIVEL } from "@/lib/flota/calculos";
import { umbralesAviso } from "@/lib/flota/vencimientos";
import { diasHasta, fecha, num, pesos } from "@/lib/formato";
import { Insignia } from "@/components/ui";

/** Costos y control del equipo (Etapa 5): combustible, mantenimiento, cubiertas, gastos, documentos. */
export async function SeccionCostosEquipo({ equipoId }: { equipoId: number }) {
  const hasta = new Date();
  const desde = new Date(hasta.getTime() - 365 * 86400000);
  const [c, cubiertas, documentos, mants, umbrales] = await Promise.all([
    costosEquipo(equipoId, desde, hasta),
    prisma.cubierta.findMany({ where: { equipoId, estado: "INSTALADA" }, orderBy: { posicion: "asc" } }),
    prisma.documento.findMany({ where: { equipoId, activo: true }, include: { tipoDocumento: true }, orderBy: { vencimiento: "desc" } }),
    prisma.mantenimiento.findMany({ where: { equipoId, anulado: false }, orderBy: { fecha: "desc" }, take: 5 }),
    umbralesAviso(),
  ]);
  const vistos = new Set<number>();
  const docs = documentos.filter((d) => (vistos.has(d.tipoDocumentoId) ? false : (vistos.add(d.tipoDocumentoId), true)));
  const Dato = ({ t, v }: { t: string; v: string }) => <div><p className="text-xs text-gray-500">{t}</p><p className="font-semibold">{v}</p></div>;
  return (
    <section className="tarjeta mb-5 p-4 md:p-5">
      <h2 className="mb-3 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Costos de los últimos 12 meses</h2>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <Dato t="Combustible" v={`${pesos(c.combustible.toString())} · ${num(c.litros.toString())} l`} />
        <Dato t="Mantenimiento" v={pesos(c.mantenimiento.toString())} />
        <Dato t="Cubiertas" v={pesos(c.cubiertas.toString())} />
        <Dato t="Otros gastos" v={pesos(c.otros.toString())} />
        <Dato t="Total" v={pesos(c.total.toString())} />
        <Dato t="Costo por km" v={c.costoKm ? `${pesos(c.costoKm.toString())} (${num(c.km)} km)` : "—"} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div>
          <p className="mb-1 text-sm font-semibold">Documentación</p>
          {docs.length === 0 ? <p className="text-sm text-gray-500">Sin documentos. <Link className="text-marca-700 hover:underline" href="/documentos/nuevo">Cargar</Link></p> : (
            <ul className="space-y-1 text-sm">{docs.map((d) => { const n = nivelVencimiento(diasHasta(d.vencimiento), umbrales); return <li key={d.id}><Link className="text-marca-700 hover:underline" href={`/documentos/${d.id}`}>{d.tipoDocumento.nombre}</Link> · vence {fecha(d.vencimiento)} {n && <Insignia color={COLOR_NIVEL[n]}>{n === "VENCIDO" ? "Vencido" : `${diasHasta(d.vencimiento)} d`}</Insignia>}</li>; })}</ul>
          )}
        </div>
        <div>
          <p className="mb-1 text-sm font-semibold">Cubiertas instaladas ({cubiertas.length})</p>
          {cubiertas.length === 0 ? <p className="text-sm text-gray-500">—</p> : <p className="text-sm">{cubiertas.map((x) => `${x.posicion}: ${x.codigo}`).join(" · ")}</p>}
          <Link className="text-xs text-marca-700 hover:underline" href={`/flota/cubiertas?equipo=${equipoId}`}>Ver cubiertas →</Link>
        </div>
        <div>
          <p className="mb-1 text-sm font-semibold">Últimos mantenimientos</p>
          {mants.length === 0 ? <p className="text-sm text-gray-500">—</p> : <ul className="space-y-1 text-sm">{mants.map((m) => <li key={m.id}>{fecha(m.fecha)} · {m.servicio} · {pesos(m.costoTotal)}</li>)}</ul>}
          <Link className="text-xs text-marca-700 hover:underline" href={`/flota/mantenimiento?equipo=${equipoId}`}>Ver mantenimientos →</Link>
        </div>
      </div>
    </section>
  );
}
