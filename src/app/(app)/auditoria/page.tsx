import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fechaHora } from "@/lib/formato";
import { nombreOperacion, whereAuditoria, type FiltroAuditoria } from "@/lib/auditoria-consulta";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { Cambios } from "@/components/HistorialAuditoria";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";
import { avisoPendiente, conectadosAhora, MINUTOS_CONECTADO } from "@/lib/conectados";
import { avisoActualizacionAccion } from "./acciones";
import { FormAviso } from "./FormAviso";

export const metadata = { title: "Auditoría" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "fecha", titulo: "Fecha", fija: true }, { clave: "usuario", titulo: "Usuario" }, { clave: "operacion", titulo: "Operación" }, { clave: "modulo", titulo: "Módulo" },
  { clave: "registro", titulo: "Registro" }, { clave: "cambios", titulo: "Cambios" },
];
const POR_PAGINA = 50;
const COLOR: Record<string, string> = { LOGIN_FALLIDO: "orange", BLOQUEO: "red", ANULAR: "red", DESCARGAR_BACKUP: "purple", PERMISOS: "purple", CAMBIO_CLAVE: "purple" };

export default async function Auditoria({ searchParams }: { searchParams: Promise<FiltroAuditoria & { pagina?: string; vista?: string }> }) {
  const u = await requerirPermisoPagina("auditoria.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const fl = await prepararFiltros(u.id, "auditoria", await searchParams, { usuario: ["usuario"], modulo: ["modulo"], operacion: ["operacion"], registro: ["registro"], seguridad: ["seguridad"], desde: ["desde", "hasta"] });
  const sp = fl.sp;
  const vistas = await vistasPantalla(u, "auditoria", sp as Record<string, string | undefined>, "/auditoria");
  const pagina = Math.max(1, Number(sp.pagina) || 1);
  const where = whereAuditoria(sp);
  const [filas, total, modulos, operaciones, usuarios] = await Promise.all([
    prisma.auditoria.findMany({ where, include: { usuario: { select: { nombre: true } } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], skip: (pagina - 1) * POR_PAGINA, take: POR_PAGINA }),
    prisma.auditoria.count({ where }),
    prisma.auditoria.findMany({ distinct: ["modulo"], select: { modulo: true }, orderBy: { modulo: "asc" } }),
    prisma.auditoria.findMany({ distinct: ["operacion"], select: { operacion: true }, orderBy: { operacion: "asc" } }),
    prisma.usuario.findMany({ select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }),
  ]);
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  // FB-286: quién tiene el sistema abierto ahora y aviso de actualización
  const [conectados, aviso] = await Promise.all([conectadosAhora(), avisoPendiente()]);
  const puedeAvisar = tienePermiso(u, "configuracion.configurar");
  const hhmm = (d: Date) => d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });
  const hace = (d: Date) => { const s = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000)); return s < 60 ? "recién" : `hace ${Math.round(s / 60)} min`; };
  const filtros = Object.fromEntries(Object.entries(sp).filter(([k, v]) => v && k !== "pagina" && k !== "vista")) as Record<string, string>;
  const qs = (extra: Record<string, string>) => `?${new URLSearchParams({ ...filtros, ...extra })}`;
  return (
    <>
      <Encabezado titulo="Auditoría" subtitulo={`${total} operación(es) con los filtros elegidos · quién hizo qué y cuándo`}>
        {tienePermiso(u, "auditoria.exportar") && <a className="btn-secundario" href={`/api/exportar-auditoria${qs({})}`}>Exportar CSV</a>}
      </Encabezado>
      <section className="tarjeta mb-4 p-4">
        <h2 className="mb-2 font-semibold">Conectados ahora <span className="text-sm font-normal text-gray-500">({conectados.length} · con el sistema abierto en los últimos {MINUTOS_CONECTADO} minutos)</span></h2>
        {conectados.length ? (
          <div className="overflow-x-auto">
            <table className="tabla text-sm">
              <thead><tr><th>Usuario</th><th>Rol</th><th>Ingresó</th><th>Última actividad</th><th>Dispositivo</th></tr></thead>
              <tbody>{conectados.map((c) => (
                <tr key={c.usuarioId}><td><b>{c.nombre}</b> <span className="text-xs text-gray-500">{c.email}</span></td><td>{c.rol}</td><td className="whitespace-nowrap">{fechaHora(c.desde)}</td><td className="whitespace-nowrap">{hace(c.ultima)} ({hhmm(c.ultima)})</td><td>{c.navegador}{c.dispositivos > 1 ? ` · ${c.dispositivos} sesiones` : ""}</td></tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="text-sm text-gray-500">Nadie tiene el sistema abierto en este momento.</p>}
        {puedeAvisar && (
          <div className="mt-4 border-t border-gray-100 pt-4">
            <h3 className="mb-2 font-medium">Avisar que se va a actualizar el sistema</h3>
            <FormAviso accion={avisoActualizacionAccion} pendiente={aviso ? { mensaje: aviso.mensaje, hora: hhmm(aviso.hora) } : null} />
          </div>
        )}
      </section>
      <BarraFiltros pantalla="auditoria" elegidos={fl.elegidos} porDefecto={fl.porDefecto} className="tarjeta mb-4    p-4"
        ocultos={<>{sp.vista && <input type="hidden" name="vista" value={sp.vista} />}</>}
        extra={<><Link href="/auditoria" className="self-center text-sm text-marca-700 hover:underline">Limpiar</Link></>}
        filtros={[
          { clave: "desde", etiqueta: "Fecha (desde / hasta)", nodo: <><span className="flex gap-1"><input type="date" name="desde" defaultValue={sp.desde ?? ""} className="input"  title="Desde" /><input type="date" name="hasta" defaultValue={sp.hasta ?? ""} className="input"  title="Hasta" /></span></> },
          { clave: "usuario", etiqueta: "Usuario", nodo: <> <select name="usuario" defaultValue={sp.usuario ?? ""} className="input"><option value="">Todos</option>{usuarios.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></> },
          { clave: "modulo", etiqueta: "Módulo", nodo: <> <select name="modulo" defaultValue={sp.modulo ?? ""} className="input"><option value="">Todos</option>{modulos.map((m) => <option key={m.modulo} value={m.modulo}>{m.modulo}</option>)}</select></> },
          { clave: "operacion", etiqueta: "Operación", nodo: <> <select name="operacion" defaultValue={sp.operacion ?? ""} className="input"><option value="">Todas</option>{operaciones.map((o) => <option key={o.operacion} value={o.operacion}>{nombreOperacion(o.operacion)}</option>)}</select></> },
          { clave: "registro", etiqueta: "N° de registro", nodo: <><input name="registro" defaultValue={sp.registro ?? ""} className="input w-28" /></> },
          { clave: "seguridad", etiqueta: "Solo seguridad (ingresos, bloqueos, contraseñas, permisos, backups)", nodo: <><label className="flex items-center gap-2 self-center text-sm"><input type="checkbox" name="seguridad" value="1" defaultChecked={!!sp.seguridad} /> Solo seguridad (ingresos, bloqueos, contraseñas, permisos, backups)</label></> },
        ]} />
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>No hay operaciones con esos filtros.</Vacio>}
        filas={filas.map((f) => ({
          id: f.id,
          celdas: {
            fecha: cel(<span className="whitespace-nowrap">{fechaHora(f.fecha)}</span>, f.fecha),
            usuario: cel(f.usuario?.nombre ?? "—", f.usuario?.nombre ?? null),
            operacion: cel(<Insignia color={COLOR[f.operacion] ?? "gray"}>{nombreOperacion(f.operacion)}</Insignia>, nombreOperacion(f.operacion)),
            modulo: cel(f.modulo), registro: cel(f.registroId ?? "—", f.registroId ? Number(f.registroId) || f.registroId : null),
            cambios: cel(<span className="text-xs text-gray-600"><Cambios antes={f.antes} despues={f.despues} /></span>, null),
          },
        }))}
      />
      {paginas > 1 && (
        <div className="mt-3 flex items-center justify-end gap-2 text-sm">
          {pagina > 1 && <Link className="btn-secundario" href={qs({ pagina: String(pagina - 1) })}>← Anterior</Link>}
          <span className="text-gray-500">Página {pagina} de {paginas}</span>
          {pagina < paginas && <Link className="btn-secundario" href={qs({ pagina: String(pagina + 1) })}>Siguiente →</Link>}
        </div>
      )}
    </>
  );
}
