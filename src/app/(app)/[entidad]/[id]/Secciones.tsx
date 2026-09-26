import Link from "next/link";
import { prisma } from "@/lib/db";
import { num } from "@/lib/formato";
import { CATEGORIA_A_SLUG } from "@/lib/flota/estados";
import { Insignia } from "@/components/ui";

export async function SeccionCampo({ campoId }: { campoId: number }) {
  const [campo, lotes] = await Promise.all([
    prisma.campo.findUniqueOrThrow({ where: { id: campoId } }),
    prisma.lote.findMany({ where: { campoId }, orderBy: { nombre: "asc" } }),
  ]);
  const activos = lotes.filter((l) => l.activo);
  const sumaLotes = activos.reduce((a, l) => a + Number(l.superficie), 0);
  const excede = sumaLotes > Number(campo.superficieTotal);
  return (
    <section className="tarjeta mt-5 p-4 md:p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold">Lotes del campo ({activos.length})</h2>
        <Link href="/lotes/nuevo" className="text-sm text-marca-700 hover:underline">+ Nuevo lote</Link>
      </div>
      {excede && <p className="mb-2 text-sm text-orange-700">⚠ La suma de los lotes ({num(sumaLotes)} ha) supera la superficie total del campo ({num(campo.superficieTotal)} ha).</p>}
      {lotes.length === 0 ? <p className="text-sm text-gray-500">Todavía no hay lotes cargados.</p> : (
        <table className="tabla">
          <thead><tr><th>Lote</th><th>Superficie (ha)</th><th>Productivas (ha)</th><th></th></tr></thead>
          <tbody>
            {lotes.map((l) => (
              <tr key={l.id} className={l.activo ? "" : "opacity-60"}>
                <td><Link className="text-marca-700 hover:underline" href={`/lotes/${l.id}`}>{l.nombre}</Link></td>
                <td>{num(l.superficie)}</td><td>{num(l.superficieProductiva)}</td>
                <td>{!l.activo && <Insignia>Inactivo</Insignia>}</td>
              </tr>
            ))}
            <tr className="font-semibold"><td>Total activos</td><td>{num(sumaLotes)}</td><td>{num(activos.reduce((a, l) => a + Number(l.superficieProductiva ?? 0), 0))}</td><td /></tr>
          </tbody>
        </table>
      )}
    </section>
  );
}

export async function SeccionChofer({ choferId }: { choferId: number }) {
  const equipos = await prisma.equipo.findMany({ where: { choferHabitualId: choferId, activo: true }, include: { estado: true } });
  return (
    <section className="tarjeta mt-5 p-4 md:p-5">
      <h2 className="mb-2 text-sm font-semibold">Camión habitual</h2>
      {equipos.length === 0 ? (
        <p className="text-sm text-gray-500">No tiene camión habitual asignado. Se asigna desde la ficha del camión (campo “Chofer habitual”).</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {equipos.map((e) => (
            <li key={e.id}><Link className="text-marca-700 hover:underline" href={`/${CATEGORIA_A_SLUG[e.categoria]}/${e.id}`}>{e.interno} · {e.patente}</Link> <Insignia color={e.estado.color}>{e.estado.nombre}</Insignia></li>
          ))}
        </ul>
      )}
    </section>
  );
}

export async function SeccionCosecha({ cosechaId }: { cosechaId: number }) {
  const c = await prisma.cosecha.findUniqueOrThrow({ where: { id: cosechaId }, include: { siembra: true, viajes: { where: { estado: { not: "CANCELADO" } }, include: { camion: true, destino: true }, orderBy: { fecha: "asc" } } } });
  const tnViajes = c.viajes.reduce((a, v) => a + Number(v.toneladas ?? 0), 0);
  return (
    <section className="tarjeta mt-5 p-4 text-sm">
      <p className="mb-2">Siembra: <Link className="text-marca-700 hover:underline" href={`/siembras/${c.siembraId}`}>{c.siembra.nombre}</Link></p>
      <h2 className="mb-2 font-semibold">Viajes que transportan esta cosecha ({c.viajes.length}) · {num(tnViajes)} t de {num(c.toneladas)} t</h2>
      {c.viajes.length === 0 ? <p className="text-gray-500">Para vincular un viaje, elegí esta cosecha en el campo “Cosecha” del viaje.</p> : (
        <ul className="space-y-1">{c.viajes.map((v) => <li key={v.id}><Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>V-{String(v.numero).padStart(5, "0")}</Link> · {num(v.toneladas)} t → {v.destino.nombre} · {v.tipoTransporte === "CONTRATADO" ? "contratado" : v.camion?.interno ?? "propio"}</li>)}</ul>
      )}
    </section>
  );
}
