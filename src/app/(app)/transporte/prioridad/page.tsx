import Link from "next/link";
import { prisma } from "@/lib/db";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { nombreUnidad } from "@/lib/flota/choferCamion";
import { repararEquiposSinViaje } from "@/lib/viajes/servicio";
import { COLOR_ESTADO_UNIDAD, ESTADOS_AUTOMATICOS_UNIDAD, ESTADOS_MANUALES_UNIDAD } from "@/lib/flota/estadosUnidad";
import { guardarEstadoPrioridadAccion } from "./acciones";

export const metadata = { title: "Estado y prioridad de carga" };

/** FB-172: estado y prioridad de carga de cada unidad propia (tractor + acoplado), por sus dominios. */
export default async function EstadoPrioridad({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("viajes.ver");
  await repararEquiposSinViaje(u.id);
  const sp = await searchParams;
  const puede = tienePermiso(u, "viajes.editar");
  const unidades = await prisma.unidad.findMany({
    where: { activo: true },
    include: { camion: { include: { estado: true } }, acoplado: true, chofer: true },
  });
  const orden = unidades.sort((a, b) => (a.prioridadCarga ?? 1e9) - (b.prioridadCarga ?? 1e9) || nombreUnidad(a.camion, a.acoplado).localeCompare(nombreUnidad(b.camion, b.acoplado)));
  return (
    <>
      <Encabezado titulo="Estado y prioridad de carga" subtitulo="Unidades propias. Prioridad 1 = la primera en cargar; sin prioridad, al final. Al cargarle un viaje pierde la prioridad y las demás suben; al volver a quedar disponible va al final." volver="/viajes">
        <Link href="/transporte" className="btn-secundario">Tablero de transporte</Link>
      </Encabezado>
      {sp.ok && <Aviso>Guardado. Las prioridades quedaron correlativas.</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      {!orden.length ? <Vacio>No hay unidades (tractor + acoplado) armadas. Se arman en Flota → Equipos.</Vacio> : (
        <form action={guardarEstadoPrioridadAccion} className="tarjeta overflow-x-auto p-0">
          <table className="tabla">
            <thead><tr><th className="w-28">Prioridad</th><th>Unidad</th><th>Chofer</th><th>Estado</th></tr></thead>
            <tbody>
              {orden.map((un) => {
                const estado = un.camion.estado.nombre;
                const automatico = ESTADOS_AUTOMATICOS_UNIDAD.includes(estado);
                return (
                  <tr key={un.id}>
                    <td>{puede ? <input name={`prioridad_${un.id}`} defaultValue={un.prioridadCarga ?? ""} inputMode="numeric" className="input w-20 text-center text-base font-semibold" placeholder="—" aria-label="Prioridad de carga" /> : un.prioridadCarga ?? "—"}</td>
                    <td className="whitespace-nowrap font-medium">{nombreUnidad(un.camion, un.acoplado)}</td>
                    <td>{un.chofer ? `${un.chofer.apellido}, ${un.chofer.nombre}` : <span className="text-gray-500">—</span>}</td>
                    <td>
                      {puede && !automatico ? (
                        <select name={`estado_${un.id}`} defaultValue={ESTADOS_MANUALES_UNIDAD.includes(estado) ? estado : ""} className="input w-48">
                          {!ESTADOS_MANUALES_UNIDAD.includes(estado) && <option value="">{estado}</option>}
                          {ESTADOS_MANUALES_UNIDAD.map((e) => <option key={e} value={e}>{e}</option>)}
                        </select>
                      ) : <><Insignia color={COLOR_ESTADO_UNIDAD[estado] ?? "gray"}>{estado}</Insignia>{automatico && <span className="ml-2 text-xs text-gray-600">lo pone el viaje</span>}</>}
                      {puede && automatico && <select name={`estado_${un.id}`} defaultValue="" className="input ml-2 inline-block w-44"><option value="">(sin cambio)</option><option value="Descargando">Descargando</option><option value="Taller">Taller</option></select>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {puede && <div className="flex items-center gap-3 border-t border-gray-100 p-3"><button className="btn-primario">Guardar</button><span className="text-xs text-gray-600">En viaje y Cargado los pone el viaje; Descargando, Taller y los de parada se ponen acá. Descargando vuelve sola a Disponible al finalizar el viaje.</span></div>}
        </form>
      )}
    </>
  );
}
