import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fechaHora } from "@/lib/formato";
import { nombreOperacion, whereAuditoria, type FiltroAuditoria } from "@/lib/auditoria-consulta";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { Cambios } from "@/components/HistorialAuditoria";

export const metadata = { title: "Auditoría" };
const POR_PAGINA = 50;
const COLOR: Record<string, string> = { LOGIN_FALLIDO: "orange", BLOQUEO: "red", ANULAR: "red", DESCARGAR_BACKUP: "purple", PERMISOS: "purple", CAMBIO_CLAVE: "purple" };

export default async function Auditoria({ searchParams }: { searchParams: Promise<FiltroAuditoria & { pagina?: string }> }) {
  const u = await requerirPermisoPagina("auditoria.ver");
  const sp = await searchParams;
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
  const filtros = Object.fromEntries(Object.entries(sp).filter(([k, v]) => v && k !== "pagina")) as Record<string, string>;
  const qs = (extra: Record<string, string>) => `?${new URLSearchParams({ ...filtros, ...extra })}`;
  return (
    <>
      <Encabezado titulo="Auditoría" subtitulo={`${total} operación(es) con los filtros elegidos · quién hizo qué y cuándo`}>
        {tienePermiso(u, "auditoria.exportar") && <a className="btn-secundario" href={`/api/exportar-auditoria${qs({})}`}>Exportar CSV</a>}
      </Encabezado>
      <form className="tarjeta mb-4 flex flex-wrap items-end gap-3 p-4">
        <label className="block"><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={sp.desde ?? ""} className="input" /></label>
        <label className="block"><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={sp.hasta ?? ""} className="input" /></label>
        <label className="block"><span className="etiqueta">Usuario</span>
          <select name="usuario" defaultValue={sp.usuario ?? ""} className="input"><option value="">Todos</option>{usuarios.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Módulo</span>
          <select name="modulo" defaultValue={sp.modulo ?? ""} className="input"><option value="">Todos</option>{modulos.map((m) => <option key={m.modulo} value={m.modulo}>{m.modulo}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Operación</span>
          <select name="operacion" defaultValue={sp.operacion ?? ""} className="input"><option value="">Todas</option>{operaciones.map((o) => <option key={o.operacion} value={o.operacion}>{nombreOperacion(o.operacion)}</option>)}</select></label>
        <label className="block"><span className="etiqueta">N° de registro</span><input name="registro" defaultValue={sp.registro ?? ""} className="input w-28" /></label>
        <label className="flex items-center gap-2 self-center text-sm"><input type="checkbox" name="seguridad" value="1" defaultChecked={!!sp.seguridad} /> Solo seguridad (ingresos, bloqueos, contraseñas, permisos, backups)</label>
        <button className="btn-primario">Filtrar</button>
        <Link href="/auditoria" className="self-center text-sm text-marca-700 hover:underline">Limpiar</Link>
      </form>
      <div className="tarjeta overflow-x-auto">
        {filas.length === 0 ? <Vacio>No hay operaciones con esos filtros.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Usuario</th><th>Operación</th><th>Módulo</th><th>Registro</th><th>Cambios</th></tr></thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id}>
                  <td className="whitespace-nowrap">{fechaHora(f.fecha)}</td>
                  <td>{f.usuario?.nombre ?? "—"}</td>
                  <td><Insignia color={COLOR[f.operacion] ?? "gray"}>{nombreOperacion(f.operacion)}</Insignia></td>
                  <td>{f.modulo}</td>
                  <td>{f.registroId ?? "—"}</td>
                  <td className="text-xs text-gray-600"><Cambios antes={f.antes} despues={f.despues} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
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
