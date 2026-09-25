import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { FormRol } from "./FormRol";

export const metadata = { title: "Roles y permisos" };

export default async function Roles() {
  const u = await requerirPermisoPagina("roles.ver");
  const roles = await prisma.rol.findMany({ include: { _count: { select: { usuarios: true, permisos: true } } }, orderBy: { id: "asc" } });
  return (
    <>
      <Encabezado titulo="Roles y permisos" subtitulo="Los permisos se validan siempre en el servidor. Ocultar un botón no alcanza: sin permiso, la operación se rechaza." />
      <div className="tarjeta overflow-x-auto">
        <table className="tabla">
          <thead><tr><th>Rol</th><th>Descripción</th><th>Usuarios</th><th>Permisos</th></tr></thead>
          <tbody>
            {roles.map((r) => (
              <tr key={r.id}>
                <td className="font-medium"><Link href={`/roles/${r.id}`} className="text-marca-700 hover:underline">{r.nombre}</Link></td>
                <td className="text-gray-600">{r.descripcion}</td>
                <td>{r._count.usuarios}</td>
                <td>{r._count.permisos}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tienePermiso(u, "roles.crear") && <FormRol />}
    </>
  );
}
