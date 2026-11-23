import { notFound } from "next/navigation";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado } from "@/components/ui";
import { CRITERIOS_REPARTO, RUBROS_CICLO } from "@/lib/agro/estadoResultados";
import { fecha, pesos } from "@/lib/formato";
import { guardarRepartoAccion } from "../../acciones";

export const metadata = { title: "Reparto de un gasto de la campaña" };

/** FB-262: criterio de reparto de un gasto de la campaña sin campo (y el % de cada campo, si es manual). */
export default async function RepartoGasto({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  await requerirPermisoPagina("gastos_agricolas.editar");
  const id = Number((await params).id);
  const sp = await searchParams;
  const g = Number.isInteger(id) ? await prisma.gastoAgroCiclo.findUnique({ where: { id } }) : null;
  if (!g || g.anulado || g.campoId) notFound();
  const campos = await prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } });
  const manual = (g.repartoManual ?? {}) as Record<string, number>;
  return (
    <>
      <Encabezado titulo="Reparto de un gasto de la campaña" subtitulo={`${RUBROS_CICLO[g.rubro] ?? g.rubro} · ${g.descripcion} · ${fecha(g.fecha)} · campaña ${g.ciclo} · ${pesos(g.importe)}`} volver={`/resultado-agricola?vista=config&ciclo=${encodeURIComponent(g.ciclo)}`} />
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <form action={guardarRepartoAccion.bind(null, g.id)} className="tarjeta max-w-2xl space-y-4 p-4">
        <fieldset className="space-y-1">
          <legend className="mb-1 text-sm font-medium">¿Cómo se reparte entre los campos?</legend>
          {Object.entries(CRITERIOS_REPARTO).map(([k, n]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="radio" name="criterio" value={k} defaultChecked={g.criterio === k} /> {n}</label>)}
        </fieldset>
        <div>
          <p className="mb-1 text-sm font-medium">% de cada campo <span className="font-normal text-gray-500">(solo para «Por % manual»; lo que falte para llegar a 100 % queda sin imputar)</span></p>
          <div className="grid gap-2 sm:grid-cols-2">
            {campos.map((c) => <label key={c.id} className="flex items-center justify-between gap-2 text-sm"><span>{c.nombre}</span><span className="flex items-center gap-1"><input name={`pct__${c.id}`} defaultValue={manual[String(c.id)] ?? ""} inputMode="decimal" className="input w-24 py-1 text-right" /> %</span></label>)}
          </div>
        </div>
        <label className="block text-sm"><span className="text-gray-600">Motivo del cambio (queda en Auditoría)</span><input name="motivo" className="input mt-1" /></label>
        <button className="btn-primario">Guardar reparto</button>
      </form>
    </>
  );
}
