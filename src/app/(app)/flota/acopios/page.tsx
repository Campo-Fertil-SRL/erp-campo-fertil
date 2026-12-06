import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { num, pesos } from "@/lib/formato";
import { Encabezado, Vacio } from "@/components/ui";
import { FormNuevoAcopio } from "./FormAcopio";

export const metadata = { title: "Acopio de combustible" };

export default async function Acopios({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const u = await requerirPermisoPagina("combustible.ver");
  // FB-327: «Cisternas» (menú de Flota) es esta misma pantalla con solo las cisternas
  const tipo = (await searchParams).tipo === "CISTERNA" ? "CISTERNA" : (await searchParams).tipo === "TANQUE" ? "TANQUE" : null;
  const acopios = await prisma.acopioCombustible.findMany({ where: tipo ? { tipo } : {}, orderBy: [{ activo: "desc" }, { nombre: "asc" }] });
  const total = acopios.reduce((a, x) => ({ l: a.l + Number(x.litros), $: a.$ + Number(x.litros) * Number(x.costoPromedio) }), { l: 0, $: 0 });
  const cis = tipo === "CISTERNA";
  return (
    <>
      <Encabezado titulo={cis ? "Cisternas" : "Acopio de combustible"} subtitulo={`${acopios.length} ${cis ? "cisternas" : "acopios"} · ${num(total.l)} l · ${pesos(total.$)}`} volver="/flota/combustible">
        <Link href="/flota/acopios" className={tipo ? "btn-secundario" : "btn-primario"}>Todos</Link>
        <Link href="/flota/acopios?tipo=TANQUE" className={tipo === "TANQUE" ? "btn-primario" : "btn-secundario"}>Tanques</Link>
        <Link href="/flota/acopios?tipo=CISTERNA" className={cis ? "btn-primario" : "btn-secundario"}>Cisternas</Link>
      </Encabezado>
      {cis && <p className="mb-3 text-sm text-gray-600">Cada cisterna lleva sus litros y su costo. Se carga con una salida de un acopio («¿Para qué se usó?» → Cisterna) o con un ingreso de litros, y desde su ficha se informa cada uso.</p>}
      {tienePermiso(u, "combustible.crear") && <div className="mb-5"><FormNuevoAcopio tipo={cis ? "CISTERNA" : "TANQUE"} /></div>}
      <section className="tarjeta overflow-x-auto p-4">
        {acopios.length === 0 ? <Vacio>Todavía no hay acopios. Creá uno y cargale el primer ingreso de litros.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Acopio</th><th>Tipo</th><th>Ubicación</th><th className="text-right">Litros</th><th className="text-right">Costo promedio $/l</th><th className="text-right">Valor</th><th></th></tr></thead>
            <tbody>
              {acopios.map((a) => (
                <tr key={a.id}>
                  <td className="font-medium"><Link href={`/flota/acopios/${a.id}`} className="text-marca-700 underline">{a.nombre}</Link></td>
                  <td>{a.tipo === "CISTERNA" ? "Cisterna" : "Tanque"}</td>
                  <td>{a.ubicacion ?? "—"}</td>
                  <td className="text-right">{num(a.litros.toString())}</td>
                  <td className="text-right">{pesos(a.costoPromedio.toString())}</td>
                  <td className="text-right">{pesos(Number(a.litros) * Number(a.costoPromedio))}</td>
                  <td><Link href={`/flota/acopios/${a.id}`} className="btn-secundario">Movimientos</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
