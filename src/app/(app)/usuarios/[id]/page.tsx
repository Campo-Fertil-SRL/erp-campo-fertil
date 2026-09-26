import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { permisosEfectivos } from "@/lib/auth-core";
import { ACCIONES, modulosConItems } from "@/lib/permisos-catalogo";
import { Aviso, Encabezado } from "@/components/ui";
import { HistorialAuditoria } from "@/components/HistorialAuditoria";
import { MatrizPermisos } from "@/components/MatrizPermisos";
import { FormUsuario } from "../FormUsuario";
import { guardarUsuario, guardarPermisosUsuarioAccion } from "../acciones";

export default async function EditarUsuario({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const u = await requerirPermisoPagina("usuarios.editar");
  const id = Number((await params).id);
  const x = Number.isInteger(id)
    ? await prisma.usuario.findUnique({ where: { id }, include: { rol: { include: { permisos: { include: { permiso: true } } } }, permisosPropios: { include: { permiso: true } } } })
    : null;
  if (!x) notFound();
  const ok = (await searchParams).ok ?? "";
  const roles = await prisma.rol.findMany({ orderBy: { id: "asc" }, select: { id: true, nombre: true } });
  const delRol = x.rol.permisos.map((p) => p.permiso.codigo);
  const efectivos = permisosEfectivos(x.rol.codigo, delRol, x.permisosPropios.map((p) => ({ codigo: p.permiso.codigo, tipo: p.tipo })));
  const esAdmin = x.rol.codigo === "ADMINISTRADOR";
  const esUnoMismo = x.id === u.id;
  return (
    <>
      <Encabezado titulo={x.nombre} subtitulo={`${x.email} · rol ${x.rol.nombre}`} volver="/usuarios" />
      <FormUsuario accion={guardarUsuario.bind(null, id)} roles={roles} valores={{ nombre: x.nombre, email: x.email, rolId: x.rolId, activo: x.activo }} />

      <section id="permisos" className="mt-6">
        <h2 className="mb-1 text-lg font-semibold">Permisos de este usuario</h2>
        <p className="mb-3 text-sm text-gray-600">Parte de los permisos del rol <b>{x.rol.nombre}</b>. Podés agregarle o quitarle módulos, ítems o acciones solo a este usuario, sin cambiar el rol.</p>
        {ok === "permisos" && <Aviso>Permisos del usuario guardados.</Aviso>}
        {ok.startsWith("error:") && <Aviso tipo="error">{decodeURIComponent(ok.slice(6))}</Aviso>}
        {esAdmin ? (
          <Aviso tipo="info">Es Administrador: tiene siempre todos los permisos. Para restringirlo, cambiale el rol.</Aviso>
        ) : esUnoMismo ? (
          <Aviso tipo="info">No podés modificar tus propios permisos.</Aviso>
        ) : (
          <form action={guardarPermisosUsuarioAccion.bind(null, id)}>
            <MatrizPermisos modulos={modulosConItems()} acciones={{ ...ACCIONES }} seleccionados={efectivos} base={delRol} editable />
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn-primario">Guardar permisos del usuario</button>
              {x.permisosPropios.length > 0 && <button name="restablecer" value="1" className="btn-secundario">Volver a los permisos del rol</button>}
            </div>
          </form>
        )}
      </section>
      {tienePermiso(u, "auditoria.ver") && <HistorialAuditoria modulos={["usuarios", "auth"]} registroId={id} />}
    </>
  );
}
