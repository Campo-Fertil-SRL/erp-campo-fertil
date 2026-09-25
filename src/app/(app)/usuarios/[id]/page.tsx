import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { HistorialAuditoria } from "@/components/HistorialAuditoria";
import { FormUsuario } from "../FormUsuario";
import { guardarUsuario } from "../acciones";

export default async function EditarUsuario({ params }: { params: Promise<{ id: string }> }) {
  const u = await requerirPermisoPagina("usuarios.editar");
  const id = Number((await params).id);
  const x = Number.isInteger(id) ? await prisma.usuario.findUnique({ where: { id } }) : null;
  if (!x) notFound();
  const roles = await prisma.rol.findMany({ orderBy: { id: "asc" }, select: { id: true, nombre: true } });
  return (
    <>
      <Encabezado titulo={x.nombre} subtitulo={x.email} volver="/usuarios" />
      <FormUsuario accion={guardarUsuario.bind(null, id)} roles={roles} valores={{ nombre: x.nombre, email: x.email, rolId: x.rolId, activo: x.activo }} />
      {tienePermiso(u, "auditoria.ver") && <HistorialAuditoria modulos={["usuarios", "auth"]} registroId={id} />}
    </>
  );
}
