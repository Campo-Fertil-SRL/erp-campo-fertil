import { prisma } from "@/lib/db";
import { formatearCuit } from "@/lib/validaciones";
import { agregarChoferFleteroAccion, agregarEquipoFleteroAccion, asignarEquipoChoferAccion, quitarDeFleteroAccion } from "./accionesFletero";
import { SelectEnviar } from "./SelectEnviar";

/** FB-313: choferes y equipos del fletero (se eligen después en el viaje y en la orden de carga). */
export async function SeccionFletero({ proveedorId, puedeEditar }: { proveedorId: number; puedeEditar: boolean }) {
  const [choferes, equipos] = await Promise.all([
    prisma.choferFletero.findMany({ where: { proveedorId, activo: true }, orderBy: { nombre: "asc" }, include: { equipo: true } }),
    prisma.equipoFletero.findMany({ where: { proveedorId, activo: true }, orderBy: { dominio: "asc" } }),
  ]);
  // FB-349: el equipo (camión + acoplado) que maneja cada chofer
  const opEquipos = equipos.map((e) => ({ valor: String(e.id), etiqueta: `${e.dominio}${e.acoplado ? ` + ${e.acoplado}` : ""}` }));
  return (
    <section id="choferes-equipos" className="mt-6 grid scroll-mt-20 gap-5 lg:grid-cols-2">
      <div className="tarjeta p-4">
        <h2 className="mb-2 font-semibold">Choferes del fletero</h2>
        <p className="mb-2 text-xs text-gray-500">Con el equipo que maneja cada uno, al elegir el chofer en la orden de carga o en el viaje se completan el fletero y los dominios.</p>
        {!choferes.length ? <p className="mb-2 text-sm text-gray-500">Todavía no hay choferes.</p> : (
          <table className="tabla mb-3 text-sm"><thead><tr><th>Nombre y apellido</th><th>CUIL</th><th>Equipo que maneja</th>{puedeEditar && <th />}</tr></thead>
            <tbody>{choferes.map((c) => (
              <tr key={c.id}><td>{c.nombre}</td><td className="whitespace-nowrap">{c.cuil ? formatearCuit(c.cuil) : "—"}</td>
                <td>{puedeEditar && equipos.length ? <form action={asignarEquipoChoferAccion.bind(null, c.id, proveedorId)}><SelectEnviar name="equipoId" valor={c.equipo?.activo ? String(c.equipoId) : ""} opciones={opEquipos} vacio="— Ninguno —" etiqueta={`Equipo de ${c.nombre}`} /></form> : c.equipo?.activo ? `${c.equipo.dominio}${c.equipo.acoplado ? ` + ${c.equipo.acoplado}` : ""}` : "—"}</td>
                {puedeEditar && <td className="text-right"><form action={quitarDeFleteroAccion.bind(null, "chofer", c.id, proveedorId)}><button className="text-xs text-red-700 hover:underline">Quitar</button></form></td>}</tr>
            ))}</tbody></table>
        )}
        {puedeEditar && (
          <form action={agregarChoferFleteroAccion.bind(null, proveedorId)} className="flex flex-wrap items-end gap-2">
            <label className="block flex-1"><span className="etiqueta">Nombre y apellido</span><input name="nombre" required maxLength={80} className="input" placeholder="Ej. Juan Pérez" /></label>
            <label className="block w-40"><span className="etiqueta">CUIL</span><input name="cuil" className="input" placeholder="20-12345678-9" /></label>
            {equipos.length > 0 && <label className="block w-44"><span className="etiqueta">Equipo que maneja</span><select name="equipoId" className="input"><option value="">— Ninguno —</option>{opEquipos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></label>}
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
