import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fechaHora } from "@/lib/formato";
import { Encabezado } from "@/components/ui";
import { Cambios } from "@/components/HistorialAuditoria";

export const metadata = { title: "Auditoría" };
const POR_PAGINA = 50;

export default async function Auditoria({ searchParams }: { searchParams: Promise<{ modulo?: string; usuario?: string; pagina?: string }> }) {
  await requerirPermisoPagina("auditoria.ver");
  const sp = await searchParams;
  const pagina = Math.max(1, Number(sp.pagina) || 1);
  const where = {
    ...(sp.modulo ? { modulo: sp.modulo } : {}),
    ...(sp.usuario ? { usuarioId: Number(sp.usuario) } : {}),
  };
  const [filas, total, modulos, usuarios] = await Promise.all([
    prisma.auditoria.findMany({ where, include: { usuario: { select: { nombre: true } } }, orderBy: { fecha: "desc" }, skip: (pagina - 1) * POR_PAGINA, take: POR_PAGINA }),
    prisma.auditoria.count({ where }),
    prisma.auditoria.findMany({ distinct: ["modulo"], select: { modulo: true }, orderBy: { modulo: "asc" } }),
    prisma.usuario.findMany({ select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }),
  ]);
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const qs = (p: number) => `?${new URLSearchParams({ ...(sp.modulo ? { modulo: sp.modulo } : {}), ...(sp.usuario ? { usuario: sp.usuario } : {}), pagina: String(p) })}`;
  return (
    <>
      <Encabezado titulo="Auditoría" subtitulo={`${total} operaciones registradas`} />
      <form className="mb-4 flex flex-wrap gap-2">
        <select name="modulo" defaultValue={sp.modulo ?? ""} className="input w-auto">
          <option value="">Todos los módulos</option>
          {modulos.map((m) => <option key={m.modulo} value={m.modulo}>{m.modulo}</option>)}
        </select>
        <select name="usuario" defaultValue={sp.usuario ?? ""} className="input w-auto">
          <option value="">Todos los usuarios</option>
          {usuarios.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
        </select>
        <button className="btn-secundario">Filtrar</button>
      </form>
      <div className="tarjeta overflow-x-auto">
        <table className="tabla">
          <thead><tr><th>Fecha</th><th>Usuario</th><th>Operación</th><th>Módulo</th><th>Registro</th><th>Cambios</th></tr></thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.id}>
                <td className="whitespace-nowrap">{fechaHora(f.fecha)}</td>
                <td>{f.usuario?.nombre ?? "—"}</td>
                <td>{f.operacion}</td>
                <td>{f.modulo}</td>
                <td>{f.registroId ?? "—"}</td>
                <td className="text-xs text-gray-600"><Cambios antes={f.antes} despues={f.despues} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {paginas > 1 && (
        <div className="mt-3 flex items-center justify-end gap-2 text-sm">
          {pagina > 1 && <Link className="btn-secundario" href={qs(pagina - 1)}>← Anterior</Link>}
          <span className="text-gray-500">Página {pagina} de {paginas}</span>
          {pagina < paginas && <Link className="btn-secundario" href={qs(pagina + 1)}>Siguiente →</Link>}
        </div>
      )}
    </>
  );
}
