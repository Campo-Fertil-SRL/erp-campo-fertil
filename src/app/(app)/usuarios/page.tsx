import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fechaHora } from "@/lib/formato";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Usuarios" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "nombre", titulo: "Nombre", fija: true }, { clave: "email", titulo: "Email" }, { clave: "rol", titulo: "Rol" }, { clave: "acceso", titulo: "Último acceso" }, { clave: "estado", titulo: "Estado" },
];

export default async function Usuarios({ searchParams }: { searchParams: Promise<{ ok?: string; vista?: string }> }) {
  const u = await requerirPermisoPagina("usuarios.ver");
  const sp = await searchParams;
  const vistas = await vistasPantalla(u, "usuarios", sp, "/usuarios");
  const ok = sp.ok;
  const usuarios = await prisma.usuario.findMany({ include: { rol: true }, orderBy: { nombre: "asc" } });
  return (
    <>
      <Encabezado titulo="Usuarios" subtitulo={`${usuarios.length} usuarios`}>
        {tienePermiso(u, "usuarios.crear") && <Link href="/usuarios/nuevo" className="btn-primario">+ Nuevo usuario</Link>}
      </Encabezado>
      {ok && <Aviso>{ok === "creado" ? "Usuario creado." : "Cambios guardados."}</Aviso>}
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        filas={usuarios.map((x) => ({
          id: x.id,
          celdas: {
            nombre: cel(<span className="font-medium">{tienePermiso(u, "usuarios.editar") ? <Link href={`/usuarios/${x.id}`} className="text-marca-700 hover:underline">{x.nombre}</Link> : x.nombre}</span>, x.nombre),
            email: cel(x.email), rol: cel(x.rol.nombre),
            acceso: cel(fechaHora(x.ultimoAcceso), x.ultimoAcceso),
            estado: cel(<>{x.activo ? <Insignia color="green">Activo</Insignia> : <Insignia>Inactivo</Insignia>}{x.bloqueadoHasta && x.bloqueadoHasta > new Date() && <Insignia color="red">Bloqueado</Insignia>}</>, x.activo ? 1 : 0),
          },
        }))}
      />
    </>
  );
}
