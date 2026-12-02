import { prisma } from "@/lib/db";
import { formatearCuit } from "@/lib/validaciones";
import { agregarChoferFleteroAccion, agregarEquipoFleteroAccion, quitarDeFleteroAccion } from "./accionesFletero";

/** FB-313: choferes y equipos del fletero (se eligen después en el viaje y en la orden de carga). */
export async function SeccionFletero({ proveedorId, puedeEditar }: { proveedorId: number; puedeEditar: boolean }) {
  const [choferes, equipos] = await Promise.all([
    prisma.choferFletero.findMany({ where: { proveedorId, activo: true }, orderBy: { nombre: "asc" } }),
    prisma.equipoFletero.findMany({ where: { proveedorId, activo: true }, orderBy: { dominio: "asc" } }),
  ]);
  return (
    <section id="choferes-equipos" className="mt-6 grid scroll-mt-20 gap-5 lg:grid-cols-2">
      <div className="tarjeta p-4">
        <h2 className="mb-2 font-semibold">Choferes del fletero</h2>
        {!choferes.length ? <p className="mb-2 text-sm text-gray-500">Todavía no hay choferes.</p> : (
          <table className="tabla mb-3 text-sm"><thead><tr><th>Nombre y apellido</th><th>CUIL</th>{puedeEditar && <th />}</tr></thead>
            <tbody>{choferes.map((c) => (
              <tr key={c.id}><td>{c.nombre}</td><td className="whitespace-nowrap">{c.cuil ? formatearCuit(c.cuil) : "—"}</td>
                {puedeEditar && <td className="text-right"><form action={quitarDeFleteroAccion.bind(null, "chofer", c.id, proveedorId)}><button className="text-xs text-red-700 hover:underline">Quitar</button></form></td>}</tr>
            ))}</tbody></table>
        )}
        {puedeEditar && (
          <form action={agregarChoferFleteroAccion.bind(null, proveedorId)} className="flex flex-wrap items-end gap-2">
            <label className="block flex-1"><span className="etiqueta">Nombre y apellido</span><input name="nombre" required maxLength={80} className="input" placeholder="Ej. Juan Pérez" /></label>
            <label className="block w-40"><span className="etiqueta">CUIL</span><input name="cuil" className="input" placeholder="20-12345678-9" /></label>
            <button className="btn-secundario">Agregar chofer</button>
          </form>
        )}
      </div>
      <div className="tarjeta p-4">
        <h2 className="mb-2 font-semibold">Equipos del fletero</h2>
        {!equipos.length ? <p className="mb-2 text-sm text-gray-500">Todavía no hay equipos.</p> : (
          <table className="tabla mb-3 text-sm"><thead><tr><th>Dominio camión</th><th>Dominio acoplado</th>{puedeEditar && <th />}</tr></thead>
            <tbody>{equipos.map((e) => (
              <tr key={e.id}><td>{e.dominio}</td><td>{e.acoplado ?? "—"}</td>
                {puedeEditar && <td className="text-right"><form action={quitarDeFleteroAccion.bind(null, "equipo", e.id, proveedorId)}><button className="text-xs text-red-700 hover:underline">Quitar</button></form></td>}</tr>
            ))}</tbody></table>
        )}
        {puedeEditar && (
          <form action={agregarEquipoFleteroAccion.bind(null, proveedorId)} className="flex flex-wrap items-end gap-2">
            <label className="block w-36"><span className="etiqueta">Dominio camión</span><input name="dominio" required className="input" placeholder="AB123CD" /></label>
            <label className="block w-36"><span className="etiqueta">Dominio acoplado</span><input name="acoplado" className="input" placeholder="opcional" /></label>
            <button className="btn-secundario">Agregar equipo</button>
          </form>
        )}
      </div>
    </section>
  );
}
