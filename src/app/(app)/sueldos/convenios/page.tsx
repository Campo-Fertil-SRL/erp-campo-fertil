import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado } from "@/components/ui";
import { GREMIOS, etiquetaPeriodo, periodoAnterior, periodoLargo, periodoValido } from "@/lib/sueldos/tipos";
import { PestanasSueldos } from "../Pestanas";
import { guardarPorcentajesAccion } from "../acciones";

export const metadata = { title: "% de convenios" };

/** FB-350: % de aumento de cada convenio (gremio) por mes, para el Plus. */
export default async function Convenios({ searchParams }: { searchParams: Promise<{ mes?: string; ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("sueldos.ver");
  const sp = await searchParams;
  const mes = periodoValido(sp.mes) ? sp.mes : new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 7);
  const meses = [mes]; for (let i = 0; i < 11; i++) meses.push(periodoAnterior(meses[meses.length - 1]));
  const [pcts, usados] = await Promise.all([
    prisma.porcentajeConvenio.findMany({ where: { periodo: { in: meses } } }),
    prisma.empleado.findMany({ where: { gremio: { not: null } }, distinct: ["gremio"], select: { gremio: true } }),
  ]);
  const gremios = [...new Set([...Object.keys(GREMIOS), ...usados.map((x) => x.gremio!), ...pcts.map((p) => p.gremio)])].filter((g) => g !== "TRA").sort();
  const pct = (g: string, p: string) => pcts.find((x) => x.gremio === g && x.periodo === p)?.porcentaje;
  const puede = tienePermiso(u, "sueldos.editar");
  return (
    <>
      <Encabezado titulo="% de convenios (Plus)" subtitulo="El Plus de cada mes = Plus del mes anterior × (1 + % del convenio del mes). Sin % cargado se toma 0 % (el Plus queda igual)" />
      <PestanasSueldos activa="convenios" />
      {sp.ok && <Aviso>{sp.ok}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <form className="mb-4 flex items-end gap-2"><label className="block"><span className="etiqueta">Mes</span><input type="month" name="mes" defaultValue={mes} className="input" /></label><button className="btn-secundario">Ver</button></form>
      <form action={guardarPorcentajesAccion} className="tarjeta max-w-xl p-4">
        <input type="hidden" name="periodo" value={mes} />
        <h2 className="mb-3 font-semibold">% de {periodoLargo(mes)}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {gremios.map((g) => (
            <label key={g} className="block"><span className="etiqueta">{GREMIOS[g] ?? g}</span>
              <span className="flex items-center gap-1"><input name={`pct_${g}`} defaultValue={pct(g, mes)?.toString().replace(".", ",") ?? ""} className="input" inputMode="decimal" placeholder="0" disabled={!puede} /> %</span></label>
          ))}
        </div>
        {puede && <button className="btn-primario mt-4">Guardar</button>}
        <p className="mt-2 text-xs text-gray-500">Los choferes (camioneros) no llevan Plus acá. Después de cargar los % de un mes que ya está importado, entrá a ese mes y tocá «Recalcular el Plus».</p>
      </form>
      <section className="tarjeta mt-5 overflow-x-auto p-4">
        <h2 className="mb-2 font-semibold">Últimos 12 meses</h2>
        <table className="tabla text-sm"><thead><tr><th>Convenio</th>{meses.map((m) => <th key={m} className="text-right">{etiquetaPeriodo(m)}</th>)}</tr></thead>
          <tbody>{gremios.map((g) => <tr key={g}><td>{GREMIOS[g] ?? g}</td>{meses.map((m) => <td key={m} className="text-right">{pct(g, m) !== undefined ? `${Number(pct(g, m)).toLocaleString("es-AR")} %` : "—"}</td>)}</tr>)}</tbody></table>
      </section>
    </>
  );
}
