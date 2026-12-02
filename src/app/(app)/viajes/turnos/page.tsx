import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { infoEstado, numeroViaje } from "@/lib/viajes/calculos";
import { equipoChofer, porOrigen, rangoTurnos, viajesTurnos } from "@/lib/viajes/turnos";
import { guardarTurnosAccion, numerarAccion } from "./acciones";
import { anularOrdenAccion } from "./orden/acciones";
import { TIPOS_EQUIPO_ORDEN } from "@/lib/viajes/ordenCargaTipos";

export const metadata = { title: "Turnos / cupos" };
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MSJ: Record<string, string> = { guardado: "Turnos guardados.", numerado: "Turnos numerados 1, 2, 3…" };

/** FB-304/305/310: turnos por día y origen (N° correlativo en cada uno), con filtros y descarga en Excel. */
export default async function Turnos({ searchParams }: { searchParams: Promise<{ dia?: string; desde?: string; hasta?: string; destino?: string; cliente?: string; campo?: string; producto?: string; ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("viajes.ver");
  const sp = await searchParams;
  const puede = tienePermiso(u, "viajes.editar");
  const hoy = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const { desde, hasta } = rangoTurnos(sp, hoy);
  const unDia = desde === hasta;
  const mover = (d: string, n: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
  const filtros = { desde, hasta, destino: sp.destino, cliente: sp.cliente, campo: sp.campo, producto: sp.producto };
  const rango = { fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) }, estado: { not: "CANCELADO" } };
  const [viajes, destinos, clientes, campos, productos] = await Promise.all([
    viajesTurnos(filtros),
    prisma.lugar.findMany({ where: { viajesDestino: { some: rango } }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    prisma.cliente.findMany({ where: { viajes: { some: rango } }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    prisma.productoCarga.findMany({ where: { viajes: { some: rango } }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
  ]);
  const grupos = porOrigen(viajes);
  const q = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v) as [string, string][]).toString();
  const enlace = (d: string, h: string) => `/viajes/turnos?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(q)), desde: d, hasta: h }).toString()}`;
  const largo = (d: string) => { const x = new Date(`${d}T12:00:00Z`); return `${DIAS[x.getUTCDay()]} ${x.getUTCDate()}/${x.getUTCMonth() + 1}/${x.getUTCFullYear()}`; };
  const dias = Math.round((new Date(`${hasta}T00:00:00Z`).getTime() - new Date(`${desde}T00:00:00Z`).getTime()) / 86400000) + 1;
  const hayFiltros = !!(sp.destino || sp.cliente || sp.campo || sp.producto);
  return (
    <>
      <Encabezado titulo="Turnos / cupos" subtitulo="Los viajes por día y origen: en cada origen los turnos de cada día son correlativos (1, 2, 3…). Se bajan en Excel." volver="/viajes">
        <Link href={enlace(mover(desde, -dias), mover(hasta, -dias))} className="btn-secundario" aria-label="Anterior">‹</Link>
        <span className="min-w-44 self-center text-center font-semibold">{unDia ? largo(desde) : `${largo(desde)} al ${largo(hasta)}`}</span>
        <Link href={enlace(mover(desde, dias), mover(hasta, dias))} className="btn-secundario" aria-label="Siguiente">›</Link>
        {!(unDia && desde === hoy) && <Link href={enlace(hoy, hoy)} className="btn-secundario">Hoy</Link>}
        <a href={`/api/turnos/exportar?${q}`} className="btn-secundario">Descargar Excel</a>
        {tienePermiso(u, "viajes.crear") && <Link href={`/viajes/turnos/orden?dia=${unDia ? desde : hoy}`} className="btn-primario">+ Orden de carga</Link>}
      </Encabezado>
      {sp.ok && <Aviso>{MSJ[sp.ok] ?? sp.ok}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <form className="tarjeta mb-4 flex flex-wrap items-end gap-2 p-3">
        <label className="flex flex-col"><span className="text-xs text-gray-500">Desde</span><input type="date" name="desde" defaultValue={desde} className="input w-auto" /></label>
        <label className="flex flex-col"><span className="text-xs text-gray-500">Hasta</span><input type="date" name="hasta" defaultValue={hasta} className="input w-auto" /></label>
        <label className="flex flex-col"><span className="text-xs text-gray-500">Cliente</span><select name="cliente" defaultValue={sp.cliente ?? ""} className="input w-auto"><option value="">Todos</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}</select></label>
        <label className="flex flex-col"><span className="text-xs text-gray-500">Campo</span><select name="campo" defaultValue={sp.campo ?? ""} className="input w-auto"><option value="">Todos</option>{campos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label className="flex flex-col"><span className="text-xs text-gray-500">Producto</span><select name="producto" defaultValue={sp.producto ?? ""} className="input w-auto"><option value="">Todos</option>{productos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label className="flex flex-col"><span className="text-xs text-gray-500">Destino</span><select name="destino" defaultValue={sp.destino ?? ""} className="input w-auto"><option value="">Todos</option>{destinos.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}</select></label>
        <button className="btn-secundario">Filtrar</button>
        {hayFiltros && <Link href={enlace(desde, hasta).replace(/&?(cliente|campo|producto|destino)=[^&]*/g, "")} className="pb-2 text-sm text-marca-700 underline">Sacar filtros</Link>}
        <span className="ml-auto pb-2 text-sm text-gray-600">{viajes.length} viaje(s) · {viajes.filter((v) => v.turnoNumero).length} con turno</span>
      </form>
      {!grupos.length && <div className="tarjeta p-4"><Vacio>No hay viajes {unDia ? "ese día" : "en esas fechas"}{hayFiltros ? " con esos filtros" : ""}.</Vacio></div>}
      <div className="space-y-5">
        {grupos.map((g) => {
          const fid = `g${g.dia}-${g.origenId}`;
          const sinTurno = g.viajes.filter((v) => !v.turnoNumero).length;
          return (
            <section key={`${g.dia}-${g.origenId}`} id={`o${g.dia}-${g.origenId}`} className="tarjeta scroll-mt-24 overflow-x-auto p-0">
              <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-4 py-3">
                <h2 className="font-semibold">{!unDia && <span className="mr-2 text-marca-800">{largo(g.dia)} ·</span>}Origen: {g.origen}</h2>
                <span className="text-sm text-gray-600">{g.viajes.length} viaje(s){sinTurno ? ` · ${sinTurno} sin turno` : ""}</span>
                {puede && (
                  <div className="ml-auto flex gap-2">
                    <form action={numerarAccion.bind(null, g.dia, g.origenId)}><input type="hidden" name="volver" value={`?${q}`} /><button className="btn-secundario !py-1 text-sm" title="Numera 1, 2, 3… en el orden de la lista">Numerar 1, 2, 3…</button></form>
                    <button form={fid} className="btn-primario !py-1 text-sm">Guardar</button>
                  </div>
                )}
              </div>
              <form id={fid} action={guardarTurnosAccion.bind(null, g.dia, g.origenId)}><input type="hidden" name="volver" value={`?${q}`} /></form>
              <table className="tabla text-sm">
                <thead><tr><th className="w-24">Turno N°</th><th>Hora</th><th>N° de cupo</th><th>Viaje</th><th>Orden de carga</th><th>Cliente</th><th>Destino</th><th>Camión / acoplado</th><th>Chofer</th></tr></thead>
                <tbody>{g.viajes.map((v) => {
                  const e = equipoChofer(v);
                  const est = infoEstado(v.estado);
                  return (
                    <tr key={v.id} className={!v.turnoNumero ? "bg-amber-50/40" : ""}>
                      {puede ? (
                        <>
                          <td><input form={fid} type="hidden" name="id" value={v.id} /><input form={fid} name={`numero_${v.id}`} inputMode="numeric" defaultValue={v.turnoNumero ?? ""} className="input w-16 !py-1 text-center text-lg font-bold" aria-label={`Turno de ${numeroViaje(v.numero)}`} /></td>
                          <td><input form={fid} type="time" name={`hora_${v.id}`} defaultValue={v.turnoHora ?? ""} className="input w-24 !py-1" /></td>
                          <td><input form={fid} name={`cupo_${v.id}`} defaultValue={v.turnoCupo ?? ""} maxLength={40} className="input w-32 !py-1" placeholder="opcional" /></td>
                        </>
                      ) : (
                        <><td className="text-center text-lg font-bold">{v.turnoNumero ?? "—"}</td><td>{v.turnoHora ?? "—"}</td><td>{v.turnoCupo ?? "—"}</td></>
                      )}
                      <td className="whitespace-nowrap"><Link className="font-medium text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{numeroViaje(v.numero)}</Link> <Insignia color={est.color}>{est.nombre}</Insignia>{v.cartaPorte && <span className="block text-xs text-gray-500">CTG {v.cartaPorte}</span>}</td>
                      <td className="whitespace-nowrap text-xs">{v.ordenCarga && !v.ordenCarga.anulada ? <>
                        <b>OC-{String(v.ordenCarga.numero).padStart(5, "0")}</b> · {TIPOS_EQUIPO_ORDEN[v.ordenCarga.tipoEquipo] ?? v.ordenCarga.tipoEquipo}{v.ordenCarga.contratista && <span className="block text-gray-500">{v.ordenCarga.contratista}</span>}
                        {tienePermiso(u, "viajes.anular") && <form action={anularOrdenAccion.bind(null, v.ordenCarga.id, g.dia)}><button className="text-red-700 hover:underline">Anular orden</button></form>}
                      </> : <span className="text-gray-400">—</span>}</td>
                      <td>{v.aCompletar ? <Insignia color="amber">A completar</Insignia> : v.cliente.razonSocial}{v.producto && <span className="block text-xs text-gray-500">{v.producto.nombre}</span>}</td>
                      <td className="text-xs">{v.destino.nombre}</td>
                      <td className="whitespace-nowrap text-xs">{[e.camion, e.acoplado].filter(Boolean).join(" / ") || <span className="text-gray-400">sin asignar</span>}{v.tipoTransporte === "CONTRATADO" && <span className="block text-gray-500">{e.transporte}</span>}</td>
                      <td className="text-xs">{e.chofer || <span className="text-gray-400">—</span>}{e.dni && <span className="block text-gray-500">DNI {e.dni}</span>}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </section>
          );
        })}
      </div>
      {puede && grupos.length > 0 && <p className="mt-3 text-xs text-gray-500">«Numerar 1, 2, 3…» numera los viajes de ese origen en el orden de la lista. Para cambiar el orden, cambiá los números a mano y tocá Guardar (no se pueden repetir en el mismo origen). Un número vacío le saca el turno al viaje.</p>}
    </>
  );
}
