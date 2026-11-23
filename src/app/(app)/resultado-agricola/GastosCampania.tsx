// FB-262/273: gastos e ingresos de la campaña (globales o de un campo): alta, lista, reparto y anulación. Se usa en el
// Estado de resultados agrícola (Configuración) y en Labores (pestaña «Gastos globales y manuales").
import Link from "next/link";
import { prisma } from "@/lib/db";
import { FormRapido } from "@/components/FormRapido";
import { CRITERIOS_REPARTO, RUBROS_CICLO } from "@/lib/agro/estadoResultados";
import { fecha, pesos } from "@/lib/formato";
import { rsEfectiva, type razonesSociales } from "@/lib/razonesSociales";
import { anularGastoCicloAccion, guardarGastoCicloAccion } from "./acciones";

export async function GastosCampania({ ciclos, todosCiclos, rs, puede, anular, editar, rss }: {
  ciclos: string[]; todosCiclos: string[]; rs: number | null; puede: boolean; anular: boolean; editar: boolean; rss: Awaited<ReturnType<typeof razonesSociales>>;
}) {
  const [campos, gastosTodos] = await Promise.all([
    prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    prisma.gastoAgroCiclo.findMany({ where: { ciclo: { in: ciclos }, anulado: false }, include: { campo: true }, orderBy: [{ ciclo: "asc" }, { fecha: "asc" }] }),
  ]);
  const gastos = gastosTodos.filter((g) => !rs || rsEfectiva(g.razonSocialId, rss.predeterminada) === rs);
  const varias = rss.lista.length > 1;
  const nombreRs = (id: number | null) => rss.lista.find((x) => x.id === rsEfectiva(id, rss.predeterminada))?.nombre ?? "";
  const ciclo = ciclos[ciclos.length - 1];
  const c = { ciclos, todosCiclos, rs };
  return (
      <section className="tarjeta mb-5 p-4">
        <h2 className="mb-1 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Gastos e ingresos de la campaña</h2>
        <p className="mb-3 text-sm text-gray-600">Personal, luz, impuestos, seguros, administración y otros gastos que no son de un cultivo (también otros ingresos: servicios, cobro de seguros, compensaciones). <b>Con campo</b>: es de ese campo. <b>Sin campo</b>: se reparte con el criterio que elijas (ha sembradas, ha totales, cantidad de lotes, % manual) o queda sin imputar.</p>
        {puede && (
          <div className="mb-3 rounded-md border border-dashed border-marca-300 p-3">
            <FormRapido accion={guardarGastoCicloAccion} boton="Agregar" campos={[
              { nombre: "ciclo", etiqueta: "Campaña", tipo: "opcion", requerido: true, valor: ciclo, opciones: c.todosCiclos.map((x) => ({ valor: x, etiqueta: x })), ancho: "w-32" },
              { nombre: "fecha", etiqueta: "Fecha", tipo: "fecha", requerido: true, valor: new Date().toISOString().slice(0, 10), ancho: "w-40" },
              { nombre: "rubro", etiqueta: "Rubro", tipo: "opcion", requerido: true, opciones: Object.entries(RUBROS_CICLO).map(([v, e]) => ({ valor: v, etiqueta: e })), ancho: "w-56" },
              { nombre: "campoId", etiqueta: "Campo (vacío = repartir)", tipo: "opcion", opciones: campos.map((x) => ({ valor: String(x.id), etiqueta: x.nombre })), ancho: "w-48" },
              { nombre: "criterio", etiqueta: "Sin campo: cómo repartir", tipo: "opcion", valor: "HA_SEMBRADAS", opciones: Object.entries(CRITERIOS_REPARTO).map(([v, e]) => ({ valor: v, etiqueta: e })), ancho: "w-56" },
              ...(varias ? [{ nombre: "razonSocialId", etiqueta: "Imputa a (razón social)", tipo: "opcion" as const, valor: String(c.rs ?? rss.predeterminada ?? ""), opciones: rss.lista.map((x) => ({ valor: String(x.id), etiqueta: x.nombre })), ancho: "w-52" }] : []),
              { nombre: "importe", etiqueta: "Importe ($)", tipo: "numero", requerido: true, ancho: "w-36" },
              { nombre: "descripcion", etiqueta: "Descripción", ancho: "w-56" },
            ]} />
          </div>
        )}
        {!gastos.length ? <p className="text-sm text-gray-500">Sin gastos de la campaña cargados en {c.ciclos.join(", ")}.</p> : (
          <div className="overflow-x-auto"><table className="tabla text-sm">
            <thead><tr><th>Campaña</th><th>Fecha</th><th>Rubro</th><th>Campo / reparto</th>{varias && <th>Imputa a</th>}<th>Descripción</th><th className="text-right">Importe</th><th></th></tr></thead>
            <tbody>{gastos.map((g) => (
              <tr key={g.id}>
                <td>{g.ciclo}</td><td>{fecha(g.fecha)}</td><td>{RUBROS_CICLO[g.rubro] ?? g.rubro}</td>
                <td>{g.campo?.nombre ?? <span className={g.criterio === "SIN_REPARTIR" ? "text-amber-700" : "text-gray-600"}>{CRITERIOS_REPARTO[g.criterio] ?? g.criterio}{g.criterio === "MANUAL" && g.repartoManual ? `: ${Object.entries(g.repartoManual as Record<string, number>).map(([k, v]) => `${campos.find((x) => x.id === Number(k))?.nombre ?? k} ${v} %`).join(", ")}` : ""}</span>}</td>
                {varias && <td>{nombreRs(g.razonSocialId)}</td>}
                <td>{g.descripcion}</td><td className="text-right">{pesos(g.importe)}</td>
                <td className="whitespace-nowrap text-right">
                  {editar && !g.campoId && <Link className="mr-3 text-xs text-marca-700 hover:underline" href={`/resultado-agricola/gasto/${g.id}`}>Reparto</Link>}
                  {anular && <form className="inline" action={anularGastoCicloAccion.bind(null, g.id)}><button className="text-xs text-red-700 hover:underline">Anular</button></form>}
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
  );
}
