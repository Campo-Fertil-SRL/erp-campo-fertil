import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { FormUsuario } from "../FormUsuario";
import { guardarUsuario } from "../acciones";

export default async function NuevoUsuario() {
  await requerirPermisoPagina("usuarios.crear");
  const roles = await prisma.rol.findMany({ orderBy: { id: "asc" }, select: { id: true, nombre: true } });
  return (
    <>
      <Encabezado titulo="Nuevo usuario" volver="/usuarios" />
      <FormUsuario accion={guardarUsuario.bind(null, null)} roles={roles} />
    </>
  );
}
