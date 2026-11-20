import { prisma } from "@/lib/db";
import { FormRapido } from "@/components/FormRapido";
import { amortizacionesVigentes, amortizacionDelMes, costoKmDelMes } from "@/lib/costos/resultadoCamiones";
import { choferesDeCamiones, unidadesDeCamiones } from "@/lib/flota/choferCamion";
import { num, pesosEnteros } from "@/lib/formato";
import { guardarAmortizacionAccion, guardarCostoKmAccion } from "./acciones-estimados";

const NOMBRE_MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const etiquetaMes = (m: string) => { const [y, mm] = m.split("-"); return `${NOMBRE_MES[Number(mm) - 1]} ${y.slice(2)}`; };
const mesDe = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

/**
 * FB-244: amortizaciones de cada camión y service/cubiertas estimados por km (antes en «Resultado de camiones»).
 * Se cargan acá, en Gastos de flota → Gasto a mano; la Rentabilidad de flota los toma solos.
 */
export async function Estimados({ puedeEditar }: { puedeEditar: boolean }) {
  const [amort, costosKm] = await Promise.all([amortizacionesVigentes(), prisma.costoKmEstimado.findMany({ orderBy: { desde: "desc" } })]);
  const ids = amort.map((c) => c.id);
  const [choferCamion, unidad] = await Promise.all([choferesDeCamiones(ids), unidadesDeCamiones(ids)]);
  const nomCamion = (c: { id: number; interno: string; patente: string | null }) => `${c.interno} · ${unidad.get(c.id) ?? c.patente ?? ""}`;
  const actual = mesDe(new Date());
  const inicioMes = new Date(`${actual}-01T00:00:00Z`);
  return (
    <>
      <section id="amortizaciones" className="tarjeta mt-6 p-4">
        <h2 className="mb-1 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Amortizaciones</h2>
        <p className="mb-3 text-sm text-gray-600">Valor mensual de cada camión desde el mes que elijas: se repite la cantidad de meses indicada o, si la dejás vacía, todos los meses hasta que cargues uno nuevo (los meses anteriores no cambian). Para dejar de amortizar, cargá 0. Lo toma la Rentabilidad de flota.</p>
        {puedeEditar && (
          <div className="mb-3 rounded-md border border-dashed border-marca-300 p-3">
            <FormRapido accion={guardarAmortizacionAccion} boton="Guardar" campos={[
              { nombre: "equipoId", etiqueta: "Camión", tipo: "opcion", requerido: true, opciones: amort.map((c) => ({ valor: String(c.id), etiqueta: nomCamion(c) })), ancho: "w-56" },
              { nombre: "desde", etiqueta: "Desde el mes", tipo: "mes", requerido: true, valor: actual, ancho: "w-44" },
              { nombre: "valor", etiqueta: "Valor mensual ($)", tipo: "numero", requerido: true, ancho: "w-40" },
              { nombre: "cuotas", etiqueta: "Cantidad de meses (opcional)", tipo: "numero", ancho: "w-48" },
            ]} />
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="tabla [&_tbody_td]:py-3 [&_tbody_tr]:border-b [&_tbody_tr]:border-gray-200">
            <thead><tr><th>Camión</th><th className="text-right">Este mes</th><th>Historial</th></tr></thead>
            <tbody>
              {amort.map((c) => (
                <tr key={c.id}>
                  <td className="font-medium">{nomCamion(c)}<div className="whitespace-nowrap text-xs font-normal text-gray-600">{choferCamion.get(c.id) ?? "Sin chofer asignado"}</div></td>
                  <td className="text-right">{c.historial.length ? pesosEnteros(amortizacionDelMes(c.historial, inicioMes).toString()) : <span className="text-xs text-gray-500">sin cargar</span>}</td>
                  <td className="text-xs text-gray-600">{c.historial.map((h) => `desde ${etiquetaMes(mesDe(h.desde))}: ${pesosEnteros(h.valorMensual.toString())}${h.cuotas ? ` × ${h.cuotas} mes(es)` : ""}`).join(" · ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="service" className="tarjeta mt-5 p-4">
        <h2 className="mb-1 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Service y cubiertas por km (estimado)</h2>
        <p className="mb-3 text-sm text-gray-600">Valor general en $ por km, para todos los camiones, desde el mes que elijas: cada mes suma km del mes («Km por mes» o el odómetro) × $/km en mantenimiento o en cubiertas. Sirve hasta tener el dato real: desde el mes en que cargues los reales, cargá 0 (los meses anteriores no cambian).</p>
        {puedeEditar && (
          <div className="mb-3 rounded-md border border-dashed border-marca-300 p-3">
            <FormRapido accion={guardarCostoKmAccion} boton="Guardar" campos={[
              { nombre: "tipo", etiqueta: "Qué es", tipo: "opcion", requerido: true, opciones: [{ valor: "SERVICE", etiqueta: "Service (mantenimiento)" }, { valor: "CUBIERTAS", etiqueta: "Cubiertas" }], ancho: "w-56" },
              { nombre: "desde", etiqueta: "Desde el mes", tipo: "mes", requerido: true, valor: actual, ancho: "w-44" },
              { nombre: "valor", etiqueta: "$ por km", tipo: "numero", requerido: true, ancho: "w-40" },
            ]} />
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {([["SERVICE", "Service"], ["CUBIERTAS", "Cubiertas"]] as const).map(([tipo, nombre]) => {
            const regs = costosKm.filter((c) => c.tipo === tipo);
            return (
              <div key={tipo}>
                <p className="mb-1 text-sm font-semibold">{nombre}: {regs.length ? <>este mes <b>$ {num(costoKmDelMes(regs, inicioMes).toString())}/km</b></> : <span className="font-normal text-gray-500">sin cargar</span>}</p>
                <p className="text-xs text-gray-600">{regs.map((r) => `desde ${etiquetaMes(mesDe(r.desde))}: $ ${num(r.valor.toString())}/km`).join(" · ") || "—"}</p>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}
