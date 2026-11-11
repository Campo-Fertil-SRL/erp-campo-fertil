import Link from "next/link";
import { prisma } from "@/lib/db";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { Encabezado, Vacio } from "@/components/ui";
import { FormRapido } from "@/components/FormRapido";
import { num } from "@/lib/formato";
import { kmInformados } from "@/lib/flota/kmMensual";
import { guardarKmAccion } from "./acciones";

export const metadata = { title: "Km por camión y mes" };
const NOMBRE_MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

/** Km totales de cada camión por mes (FB-088). Solo Administración (permiso km_equipos). */
export default async function KmEquipos({ searchParams }: { searchParams: Promise<{ anio?: string }> }) {
  const u = await requerirPermisoPagina("km_equipos.ver");
  const sp = await searchParams;
  const hoy = new Date();
  const anio = /^\d{4}$/.test(sp.anio ?? "") ? Number(sp.anio) : hoy.getUTCFullYear();
  const meses = Array.from({ length: 12 }, (_, i) => `${anio}-${String(i + 1).padStart(2, "0")}`);
  const [camiones, km] = await Promise.all([
    prisma.equipo.findMany({ where: { categoria: "CAMION" }, orderBy: [{ activo: "desc" }, { interno: "asc" }], select: { id: true, interno: true, patente: true, activo: true } }),
    kmInformados(meses[0], meses[11]),
  ]);
  const visibles = camiones.filter((c) => c.activo || meses.some((m) => km.has(`${c.id}|${m}`)));
  const totalMes = (m: string) => visibles.reduce((a, c) => a + (km.get(`${c.id}|${m}`) ?? 0), 0);
  const totalCamion = (id: number) => meses.reduce((a, m) => a + (km.get(`${id}|${m}`) ?? 0), 0);
  const puede = tienePermiso(u, "km_equipos.editar");
  const actual = `${hoy.getUTCFullYear()}-${String(hoy.getUTCMonth() + 1).padStart(2, "0")}`;

  return (
    <>
      <Encabezado titulo="Km por camión y mes" subtitulo="Kilómetros totales recorridos por cada camión en el mes · los usa el estado de resultados de camiones">
        {puede && <Link href="/importar/flota?solapa=km" className="btn-primario">Importar km</Link>}
        <Link href="/km-equipos/sin-viaje" className="btn-secundario">Km sin viaje</Link>
        <Link href="/resultado-camiones" className="btn-secundario">Resultado de camiones</Link>
      </Encabezado>
      {puede && (
        <section className="tarjeta mb-4 p-4">
          <h2 className="mb-2 text-sm font-semibold">Cargar o corregir a mano</h2>
          <FormRapido accion={guardarKmAccion} boton="Guardar" campos={[
            { nombre: "equipoId", etiqueta: "Camión", tipo: "opcion", requerido: true, opciones: camiones.filter((c) => c.activo).map((c) => ({ valor: String(c.id), etiqueta: `${c.interno}${c.patente ? ` · ${c.patente}` : ""}` })), ancho: "w-56" },
            { nombre: "mes", etiqueta: "Mes", tipo: "mes", requerido: true, valor: actual, ancho: "w-44" },
            { nombre: "km", etiqueta: "Km del mes", tipo: "numero", ancho: "w-36" },
            { nombre: "observaciones", etiqueta: "Observaciones", ancho: "w-64" },
          ]} />
          <p className="mt-2 text-xs text-gray-500">Si el mes ya tenía km, se reemplazan. Para quitar el dato de un mes, guardalo con los km vacíos. Todo queda en la auditoría.</p>
        </section>
      )}
      <form className="mb-3 flex flex-wrap items-end gap-2">
        <label><span className="etiqueta">Año</span>
          <select name="anio" defaultValue={anio} className="input w-28">{[hoy.getUTCFullYear() - 2, hoy.getUTCFullYear() - 1, hoy.getUTCFullYear()].map((a) => <option key={a}>{a}</option>)}</select>
        </label>
        <button className="btn-secundario">Ver</button>
      </form>
      <div className="tarjeta overflow-x-auto p-0">
        {visibles.length === 0 ? <div className="p-4"><Vacio>No hay camiones cargados en Flota.</Vacio></div> : (
          <table className="tabla">
            <thead><tr><th className="sticky left-0 z-10 bg-white">Camión</th>{meses.map((m, i) => <th key={m} className="text-right">{NOMBRE_MES[i]}</th>)}<th className="text-right">Total</th></tr></thead>
            <tbody>
              {visibles.map((c) => (
                <tr key={c.id}>
                  <td className="sticky left-0 z-10 whitespace-nowrap bg-white font-medium">{c.interno}{c.patente ? <span className="text-xs text-gray-500"> · {c.patente}</span> : null}{c.activo ? "" : <span className="text-xs text-gray-500"> (inactivo)</span>}</td>
                  {meses.map((m) => { const v = km.get(`${c.id}|${m}`); return <td key={m} className="text-right tabular-nums">{v === undefined ? <span className="text-gray-300">—</span> : num(v)}</td>; })}
                  <td className="text-right font-semibold tabular-nums">{num(totalCamion(c.id))}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-marca-700 font-semibold"><td className="sticky left-0 z-10 bg-white">Total</td>{meses.map((m) => <td key={m} className="text-right tabular-nums">{totalMes(m) ? num(totalMes(m)) : "—"}</td>)}<td className="text-right tabular-nums">{num(meses.reduce((a, m) => a + totalMes(m), 0))}</td></tr>
            </tbody>
          </table>
        )}
      </div>
      <p className="mt-2 text-xs text-gray-500">«—» = sin km informados: ese mes el estado de resultados toma los km del odómetro de las cargas de combustible (si los hay).</p>
    </>
  );
}
