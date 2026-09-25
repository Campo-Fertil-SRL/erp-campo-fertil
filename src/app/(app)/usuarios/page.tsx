import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fechaHora } from "@/lib/formato";
import { Aviso, Encabezado, Insignia } from "@/components/ui";

export const metadata = { title: "Usuarios" };

export default async function Usuarios({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const u = await requerirPermisoPagina("usuarios.ver");
  const ok = (await searchParams).ok;
  const usuarios = await prisma.usuario.findMany({ include: { rol: true }, orderBy: { nombre: "asc" } });
  return (
    <>
      <Encabezado titulo="Usuarios" subtitulo={`${usuarios.length} usuarios`}>
        {tienePermiso(u, "usuarios.crear") && <Link href="/usuarios/nuevo" className="btn-primario">+ Nuevo usuario</Link>}
      </Encabezado>
      {ok && <Aviso>{ok === "creado" ? "Usuario creado." : "Cambios guardados."}</Aviso>}
      <div className="tarjeta overflow-x-auto">
        <table className="tabla">
          <thead><tr><th>Nombre</th><th>Email</th><th>Rol</th><th>Último acceso</th><th>Estado</th></tr></thead>
          <tbody>
            {usuarios.map((x) => (
              <tr key={x.id}>
                <td className="font-medium">{tienePermiso(u, "usuarios.editar") ? <Link href={`/usuarios/${x.id}`} className="text-marca-700 hover:underline">{x.nombre}</Link> : x.nombre}</td>
                <td>{x.email}</td>
                <td>{x.rol.nombre}</td>
                <td>{fechaHora(x.ultimoAcceso)}</td>
                <td>
                  {x.activo ? <Insignia color="green">Activo</Insignia> : <Insignia>Inactivo</Insignia>}
                  {x.bloqueadoHasta && x.bloqueadoHasta > new Date() && <Insignia color="red">Bloqueado</Insignia>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
