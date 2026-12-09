import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { num, pesos } from "@/lib/formato";
import { Encabezado, Vacio } from "@/components/ui";
import { FormNuevoAcopio } from "./FormAcopio";
import { BotonesAcopio } from "./BotonesAcopio";

export const metadata = { title: "Acopio de combustible" };

type Acopio = Awaited<ReturnType<typeof prisma.acopioCombustible.findMany>>[number] & { _count: { movimientos: number } };

function Tabla({ titulo, filas, vacio, puedeBorrar, puedeCambiar }: { titulo: string; filas: Acopio[]; vacio: string; puedeBorrar: boolean; puedeCambiar: boolean }) {
  const tot = filas.reduce((a, x) => ({ l: a.l + Number(x.litros), $: a.$ + Number(x.litros) * Number(x.costoPromedio) }), { l: 0, $: 0 });
  return (
    <section className="tarjeta mb-5 overflow-x-auto p-4">
      <h2 className="mb-2 font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">{titulo} <span className="text-sm font-normal normal-case text-gray-500">· {filas.length} · {num(tot.l)} l · {pesos(tot.$)}</span></h2>
      {filas.length === 0 ? <Vacio>{vacio}</Vacio> : (
        <table className="tabla">
          <thead><tr><th>Nombre</th><th>Ubicación</th><th className="text-right">Litros</th><th className="text-right">Costo promedio $/l</th><th className="text-right">Valor</th><th></th></tr></thead>
          <tbody>
            {filas.map((a) => (
              <tr key={a.id} className={a.activo ? "" : "text-gray-400"}>
                <td className="font-medium"><Link href={`/flota/acopios/${a.id}`} className="text-marca-700 underline">{a.nombre}</Link></td>
                <td>{a.ubicacion ?? "—"}</td>
                <td className="text-right">{num(a.litros.toString())}</td>
                <td className="text-right">{pesos(a.costoPromedio.toString())}</td>
                <td className="text-right">{pesos(Number(a.litros) * Number(a.costoPromedio))}</td>
                <td><span className="flex flex-wrap gap-2"><Link href={`/flota/acopios/${a.id}`} className="btn-secundario">Movimientos</Link>
                  <BotonesAcopio id={a.id} nombre={a.nombre} tipo={a.tipo} puedeBorrar={puedeBorrar && a._count.movimientos === 0 && Number(a.litros) === 0} puedeCambiar={puedeCambiar} /></span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** FB-314 / FB-327: control de acopio de combustible: los tanques y, en su propia sección, las cisternas. */
export default async function Acopios() {
  const u = await requerirPermisoPagina("combustible.ver");
  const acopios = await prisma.acopioCombustible.findMany({ orderBy: [{ activo: "desc" }, { nombre: "asc" }], include: { _count: { select: { movimientos: true } } } });
  const puedeBorrar = tienePermiso(u, "combustible.anular"), puedeCambiar = tienePermiso(u, "combustible.crear");
  const total = acopios.reduce((a, x) => ({ l: a.l + Number(x.litros), $: a.$ + Number(x.litros) * Number(x.costoPromedio) }), { l: 0, $: 0 });
  return (
    <>
      <Encabezado titulo="Acopio de combustible" subtitulo={`${num(total.l)} l en total · ${pesos(total.$)}`} volver="/flota/combustible" />
      {tienePermiso(u, "combustible.crear") && <div className="mb-5"><FormNuevoAcopio /></div>}
      <Tabla puedeBorrar={puedeBorrar} puedeCambiar={puedeCambiar} titulo="Tanques (acopios)" filas={acopios.filter((a) => a.tipo !== "CISTERNA")} vacio="Todavía no hay tanques. Creá uno y cargale el primer ingreso de litros." />
      <Tabla puedeBorrar={puedeBorrar} puedeCambiar={puedeCambiar} titulo="Cisternas" filas={acopios.filter((a) => a.tipo === "CISTERNA")} vacio="Todavía no hay cisternas. Creá una (tipo «Cisterna»): se carga con una salida de un tanque y desde su ficha se informa cada uso." />
    </>
  );
}
