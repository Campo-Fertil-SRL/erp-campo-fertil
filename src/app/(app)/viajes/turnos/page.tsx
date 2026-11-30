import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { fecha } from "@/lib/formato";
import { infoEstado, numeroViaje } from "@/lib/viajes/calculos";
import { equipoChofer, viajesParaTurnos, type FiltrosTurnos } from "@/lib/viajes/turnos";
import { guardarTurnoAccion } from "./acciones";

export const metadata = { title: "Turnos / cupos" };

/** FB-304: a cada viaje que todavía no terminó se le carga el turno (fecha, hora y N° de cupo); se baja en Excel. */
export default async function Turnos({ searchParams }: { searchParams: Promise<FiltrosTurnos & { ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("viajes.ver");
  const sp = await searchParams;
  const puede = tienePermiso(u, "viajes.editar");
  const filtros: FiltrosTurnos = { destino: sp.destino, cliente: sp.cliente, sinTurno: sp.sinTurno, turnoDesde: sp.turnoDesde, turnoHasta: sp.turnoHasta };
  const [viajes, destinos, clientes] = await Promise.all([
    viajesParaTurnos(filtros),
    prisma.lugar.findMany({ where: { viajesDestino: { some: { estado: { notIn: ["FINALIZADO", "CANCELADO"] } } } }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    prisma.cliente.findMany({ where: { viajes: { some: { estado: { notIn: ["FINALIZADO", "CANCELADO"] } } } }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
  ]);
  const q = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v) as [string, string][]).toString();
  const conTurno = viajes.filter((v) => v.turnoFecha).length;
  return (
    <>
      <Encabezado titulo="Turnos / cupos" subtitulo="Viajes que todavía no terminaron: cargales el turno de descarga (fecha, hora y N° de cupo) y bajá el listado en Excel" volver="/viajes">
        <a href={`/api/turnos/exportar${q ? `?${q}` : ""}`} className="btn-primario">Descargar Excel</a>
      </Encabezado>
      {sp.ok && <Aviso>Turno guardado.</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <form className="tarjeta mb-4 flex flex-wrap items-end gap-2 p-3">
        <label className="flex flex-col"><span className="text-xs text-gray-500">Destino</span><select name="destino" defaultValue={sp.destino ?? ""} className="input w-auto"><option value="">Todos</option>{destinos.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}</select></label>
        <label className="flex flex-col"><span className="text-xs text-gray-500">Cliente</span><select name="cliente" defaultValue={sp.cliente ?? ""} className="input w-auto"><option value="">Todos</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}</select></label>
        <label className="flex flex-col"><span className="text-xs text-gray-500">Turno desde</span><input type="date" name="turnoDesde" defaultValue={sp.turnoDesde ?? ""} className="input w-auto" /></label>
        <label className="flex flex-col"><span className="text-xs text-gray-500">Turno hasta</span><input type="date" name="turnoHasta" defaultValue={sp.turnoHasta ?? ""} className="input w-auto" /></label>
        <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" name="sinTurno" value="1" defaultChecked={sp.sinTurno === "1"} className="h-4 w-4 accent-marca-600" /> Solo sin turno</label>
        <button className="btn-secundario">Filtrar</button>
        {q && <Link href="/viajes/turnos" className="pb-2 text-sm text-marca-700 underline">Limpiar</Link>}
        <span className="ml-auto pb-2 text-sm text-gray-600">{viajes.length} viaje(s) · {conTurno} con turno · {viajes.length - conTurno} sin turno</span>
      </form>
      <div className="tarjeta overflow-x-auto p-0">
        {!viajes.length ? <div className="p-4"><Vacio>No hay viajes sin terminar con esos filtros.</Vacio></div> : (
          <table className="tabla text-sm">
            <thead><tr><th>Viaje</th><th>Cliente</th><th>Recorrido</th><th>Camión / acoplado</th><th>Chofer</th><th>Fecha turno</th><th>Hora</th><th>N° de cupo</th>{puede && <th />}</tr></thead>
            <tbody>{viajes.map((v) => {
              const e = equipoChofer(v);
              const est = infoEstado(v.estado);
              const fid = `t${v.id}`;
              return (
                <tr key={v.id} id={`v${v.id}`} className={`scroll-mt-24 ${sp.ok === String(v.id) ? "bg-green-50" : !v.turnoFecha ? "bg-amber-50/40" : ""}`}>
                  <td className="whitespace-nowrap"><Link className="font-medium text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{numeroViaje(v.numero)}</Link><span className="block text-xs text-gray-500">{fecha(v.fecha)} · <Insignia color={est.color}>{est.nombre}</Insignia></span></td>
                  <td>{v.cliente.razonSocial}{v.producto && <span className="block text-xs text-gray-500">{v.producto.nombre}</span>}</td>
                  <td className="text-xs">{v.origen.nombre} → <b>{v.destino.nombre}</b>{v.cartaPorte && <span className="block text-gray-500">CTG {v.cartaPorte}</span>}</td>
                  <td className="whitespace-nowrap text-xs">{[e.camion, e.acoplado].filter(Boolean).join(" / ") || <span className="text-gray-400">sin asignar</span>}{v.tipoTransporte === "CONTRATADO" && <span className="block text-gray-500">{e.transporte}</span>}</td>
                  <td className="text-xs">{e.chofer || <span className="text-gray-400">—</span>}{e.dni && <span className="block text-gray-500">DNI {e.dni}</span>}</td>
                  {puede ? (
                    <>
                      <td><input form={fid} type="date" name="fecha" defaultValue={v.turnoFecha?.toISOString().slice(0, 10) ?? ""} className="input w-36 !py-1" /></td>
                      <td><input form={fid} type="time" name="hora" defaultValue={v.turnoHora ?? ""} className="input w-24 !py-1" /></td>
                      <td><input form={fid} name="cupo" defaultValue={v.turnoCupo ?? ""} maxLength={40} className="input w-32 !py-1" placeholder="N° cupo" /></td>
                      <td><form id={fid} action={guardarTurnoAccion.bind(null, v.id)}><input type="hidden" name="volver" value={q ? `?${q}` : ""} /><button className="btn-secundario !py-1 text-xs">Guardar</button></form></td>
                    </>
                  ) : (
                    <><td className="whitespace-nowrap">{v.turnoFecha ? fecha(v.turnoFecha) : "—"}</td><td>{v.turnoHora ?? "—"}</td><td>{v.turnoCupo ?? "—"}</td></>
                  )}
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </div>
      <p className="mt-2 text-xs text-gray-500">Para borrar un turno, vaciá la fecha, la hora y el cupo y tocá Guardar. Los viajes finalizados o anulados no aparecen.</p>
    </>
  );
}
