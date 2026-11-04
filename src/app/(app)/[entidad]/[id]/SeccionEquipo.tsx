import { prisma } from "@/lib/db";
import { diasParado, estadosManualesPermitidos } from "@/lib/flota/estados";
import { fechaHora } from "@/lib/formato";
import { CambioEstado } from "@/components/CambioEstado";
import { Insignia } from "@/components/ui";
import { cambiarEstado } from "../acciones";

function duracion(desde: Date, hasta: Date | null) {
  const ms = (hasta ?? new Date()).getTime() - desde.getTime();
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  return d > 0 ? `${d} d ${h} h` : `${h} h`;
}

export async function SeccionEquipo({ slug, equipoId, puedeEditar }: { slug: string; equipoId: number; puedeEditar: boolean }) {
  const [equipo, historial, estados] = await Promise.all([
    prisma.equipo.findUniqueOrThrow({ where: { id: equipoId }, include: { estado: true } }),
    prisma.historialEstadoEquipo.findMany({ where: { equipoId }, include: { estado: true, usuario: { select: { nombre: true } } }, orderBy: { desde: "desc" } }),
    prisma.estadoEquipo.findMany({ where: { activo: true }, orderBy: { orden: "asc" } }),
  ]);
  const ahora = new Date();
  const tramos = historial.map((h) => ({ desde: h.desde, hasta: h.hasta, cuentaParado: h.estado.cuentaParado }));
  const d30 = diasParado(tramos, new Date(ahora.getTime() - 30 * 86400000), ahora);
  const dAnio = diasParado(tramos, new Date(Date.UTC(ahora.getUTCFullYear(), 0, 1)), ahora);
  const vigente = historial.find((h) => !h.hasta);

  return (
    <section className="tarjeta mb-5 p-4 md:p-5">
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2">
        <div>
          <p className="text-xs text-gray-500">Estado actual</p>
          <p className="mt-0.5"><Insignia color={equipo.estado.color}>{equipo.estado.nombre}</Insignia>{vigente && <span className="ml-2 text-xs text-gray-500">hace {duracion(vigente.desde, null)}</span>}</p>
        </div>
        <div><p className="text-xs text-gray-500">Días parado (últimos 30 días)</p><p className="font-semibold">{d30}</p></div>
        <div><p className="text-xs text-gray-500">Días parado (año en curso)</p><p className="font-semibold">{dAnio}</p></div>
      </div>
      {/* FB-145: en tractores y acoplados el estado lo cambian los viajes; a mano, solo taller o fuera de servicio (y volver a Disponible) */}
      {puedeEditar && (slug === "equipos"
        ? <CambioEstado accion={cambiarEstado.bind(null, slug, equipoId)} estados={estados.map((e) => ({ valor: String(e.id), etiqueta: e.nombre }))} actualId={equipo.estadoId} />
        : <>
            <p className="mb-2 text-xs text-gray-600">El estado lo cambian los viajes (En viaje / Disponible). A mano solo se marca si entra al taller o queda fuera de servicio{/taller|mantenimiento|fuera de servicio/i.test(equipo.estado.nombre) ? ", y se vuelve a Disponible cuando sale" : ""}.</p>
            <CambioEstado accion={cambiarEstado.bind(null, slug, equipoId)} estados={estadosManualesPermitidos(estados, equipo.estado.nombre).map((e) => ({ valor: String(e.id), etiqueta: e.nombre }))} actualId={equipo.estadoId} />
          </>)}
      <details className="mt-4">
        <summary className="cursor-pointer text-sm font-semibold text-gray-700">Historial de estados ({historial.length})</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="tabla">
            <thead><tr><th>Estado</th><th>Desde</th><th>Hasta</th><th>Duración</th><th>Motivo</th><th>Usuario</th></tr></thead>
            <tbody>
              {historial.map((h) => (
                <tr key={h.id}>
                  <td><Insignia color={h.estado.color}>{h.estado.nombre}</Insignia></td>
                  <td className="whitespace-nowrap">{fechaHora(h.desde)}</td>
                  <td className="whitespace-nowrap">{h.hasta ? fechaHora(h.hasta) : "vigente"}</td>
                  <td>{duracion(h.desde, h.hasta)}</td>
                  <td>{h.motivo ?? "—"}</td>
                  <td>{h.usuario?.nombre ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
