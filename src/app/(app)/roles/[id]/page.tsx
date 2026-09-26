import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ACCIONES, modulosConItems } from "@/lib/permisos-catalogo";
import { Aviso, Encabezado } from "@/components/ui";
import { MatrizPermisos } from "@/components/MatrizPermisos";
import { guardarPermisos } from "../acciones";

export default async function PermisosRol({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const u = await requerirPermisoPagina("roles.ver");
  const id = Number((await params).id);
  const rol = Number.isInteger(id) ? await prisma.rol.findUnique({ where: { id }, include: { permisos: { include: { permiso: true } }, _count: { select: { usuarios: true } } } }) : null;
  if (!rol) notFound();
  const esAdmin = rol.codigo === "ADMINISTRADOR";
  const editable = !esAdmin && tienePermiso(u, "roles.configurar");
  return (
    <>
      <Encabezado titulo={`Permisos del rol: ${rol.nombre}`} subtitulo={`${rol.descripcion ?? ""} · ${rol._count.usuarios} usuario(s)`} volver="/roles" />
      {(await searchParams).ok && <Aviso>Permisos guardados. Se aplican en la próxima acción de cada usuario con este rol.</Aviso>}
      {esAdmin && <Aviso tipo="info">El rol Administrador tiene siempre todos los permisos y no se puede modificar (evita que el sistema quede sin acceso).</Aviso>}
      <p className="mb-3 text-sm text-gray-600">Organizado por <b>módulo</b> y, dentro de cada módulo, por <b>ítem</b>. La casilla del módulo marca o desmarca todo el módulo; la de cada ítem, todas sus acciones. A cada usuario se le pueden agregar o quitar permisos puntuales desde su ficha.</p>
      <form action={guardarPermisos.bind(null, id)}>
        <MatrizPermisos modulos={modulosConItems()} acciones={{ ...ACCIONES }} seleccionados={rol.permisos.map((p) => p.permiso.codigo)} editable={editable} />
        {editable && <button className="btn-primario mt-4">Guardar permisos del rol</button>}
      </form>
    </>
  );
}
