import { prisma } from "@/lib/db";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { Encabezado, Vacio } from "@/components/ui";
import { FormRapido } from "@/components/FormRapido";
import { fecha, num } from "@/lib/formato";
import { guardarDistanciaAccion } from "./acciones";

export const metadata = { title: "Distancias" };

/** Km por recorrido (FB-100): se aprenden de los viajes y se proponen al cargar uno nuevo. */
export default async function Distancias({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const u = await requerirPermisoPagina("lugares.ver");
  const q = ((await searchParams).q ?? "").trim().toLowerCase();
  const [distancias, lugares] = await Promise.all([
    prisma.distancia.findMany({ include: { lugarA: true, lugarB: true } }),
    prisma.lugar.findMany({ where: { activo: true, nombre: { notIn: ["Origen sin especificar", "Destino sin especificar"] } }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
  ]);
  const filas = distancias
    .map((d) => ({ ...d, texto: `${d.lugarA.nombre} ↔ ${d.lugarB.nombre}` }))
    .filter((d) => !q || d.texto.toLowerCase().includes(q))
    .sort((a, b) => a.texto.localeCompare(b.texto));
  const opciones = lugares.map((l) => ({ valor: String(l.id), etiqueta: l.nombre }));
  return (
    <>
      <Encabezado titulo="Distancias" subtitulo="Km de cada recorrido (sirve para la ida y la vuelta) · se proponen al cargar un viaje" volver="/lugares" />
      {tienePermiso(u, "lugares.editar") && (
        <section className="tarjeta mb-4 p-4">
          <h2 className="mb-2 text-sm font-semibold">Cargar o corregir</h2>
          <FormRapido accion={guardarDistanciaAccion} boton="Guardar" campos={[
            { nombre: "origenId", etiqueta: "Origen", tipo: "opcion", requerido: true, opciones, ancho: "w-64" },
            { nombre: "destinoId", etiqueta: "Destino", tipo: "opcion", requerido: true, opciones, ancho: "w-64" },
            { nombre: "km", etiqueta: "Km", tipo: "numero", requerido: true, ancho: "w-28" },
          ]} />
          <p className="mt-2 text-xs text-gray-500">Se guardan solas con el primer viaje de cada recorrido que tenga km (cargado a mano o importado). Si ya existe, la que cargues acá la reemplaza.</p>
        </section>
      )}
      <form className="mb-3"><input name="q" defaultValue={q} placeholder="Buscar por lugar" className="input w-72" /></form>
      <div className="tarjeta overflow-x-auto p-0">
        {!filas.length ? <div className="p-4"><Vacio>Todavía no hay distancias. Se van guardando con los viajes que tienen km.</Vacio></div> : (
          <table className="tabla">
            <thead><tr><th>Recorrido</th><th className="text-right">Km</th><th>Origen del dato</th><th>Actualizada</th></tr></thead>
            <tbody>{filas.map((d) => <tr key={d.id}><td>{d.texto}</td><td className="text-right font-medium">{num(d.km)}</td><td>{d.fuente === "MANUAL" ? "Cargada a mano" : "De un viaje"}</td><td>{fecha(d.actualizadoEn)}</td></tr>)}</tbody>
          </table>
        )}
      </div>
    </>
  );
}
