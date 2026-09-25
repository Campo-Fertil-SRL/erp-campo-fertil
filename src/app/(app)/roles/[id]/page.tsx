import { Fragment } from "react";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ACCIONES, MODULOS, type Accion } from "@/lib/permisos-catalogo";
import { Aviso, Encabezado } from "@/components/ui";
import { guardarPermisos } from "../acciones";

export default async function PermisosRol({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const u = await requerirPermisoPagina("roles.ver");
  const id = Number((await params).id);
  const rol = Number.isInteger(id) ? await prisma.rol.findUnique({ where: { id }, include: { permisos: { include: { permiso: true } } } }) : null;
  if (!rol) notFound();
  const tiene = new Set(rol.permisos.map((p) => p.permiso.codigo));
  const esAdmin = rol.codigo === "ADMINISTRADOR";
  const editable = !esAdmin && tienePermiso(u, "roles.configurar");
  const acciones = Object.keys(ACCIONES) as Accion[];
  const grupos = [...new Set(MODULOS.map((m) => m.grupo))];
  return (
    <>
      <Encabezado titulo={`Permisos: ${rol.nombre}`} subtitulo={rol.descripcion ?? undefined} volver="/roles" />
      {(await searchParams).ok && <Aviso>Permisos guardados. Se aplican en la próxima acción de cada usuario con este rol.</Aviso>}
      {esAdmin && <Aviso tipo="info">El rol Administrador tiene siempre todos los permisos y no se puede modificar (evita que el sistema quede sin acceso).</Aviso>}
      <form action={guardarPermisos.bind(null, id)}>
        <div className="tarjeta overflow-x-auto">
          <table className="tabla">
            <thead>
              <tr><th>Módulo</th>{acciones.map((a) => <th key={a} className="text-center">{ACCIONES[a]}</th>)}</tr>
            </thead>
            <tbody>
              {grupos.map((g) => (
                <Fragment key={g}>
                  <tr><td colSpan={acciones.length + 1} className="bg-gray-50 text-xs font-semibold uppercase text-gray-500">{g}</td></tr>
                  {MODULOS.filter((m) => m.grupo === g).map((m) => (
                    <tr key={m.codigo}>
                      <td className="font-medium">{m.nombre}</td>
                      {acciones.map((a) => (
                        <td key={a} className="text-center">
                          {m.acciones.includes(a) ? (
                            <input type="checkbox" name="permiso" value={`${m.codigo}.${a}`} defaultChecked={tiene.has(`${m.codigo}.${a}`)} disabled={!editable} className="h-4 w-4 accent-marca-600" />
                          ) : <span className="text-gray-300">·</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {editable && <button className="btn-primario mt-4">Guardar permisos</button>}
      </form>
    </>
  );
}
