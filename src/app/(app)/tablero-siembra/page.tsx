import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { num } from "@/lib/formato";
import { tableroSiembra } from "@/lib/agro/tableroSiembra";
import { Encabezado, Insignia, Kpi, Vacio } from "@/components/ui";

export const metadata = { title: "Tablero de siembra" };

const ESTADO: Record<string, { nombre: string; color: string }> = {
  PLANIFICADA: { nombre: "Planificada", color: "gray" }, SEMBRADA: { nombre: "Sembrada", color: "green" },
  COSECHADA: { nombre: "Cosechada", color: "amber" }, CERRADA: { nombre: "Cerrada", color: "gray" },
};
const ha = (v: number) => `${num(v)} ha`;
const pct = (v: number) => `${num(v)} %`;

/** Barra de proporción (un solo color: la magnitud la dice el largo y el número escrito al lado). */
function Barra({ valor, titulo }: { valor: number; titulo: string }) {
  return (
    <div className="h-3 w-full rounded-full bg-gray-100" title={titulo} role="img" aria-label={titulo}>
      <div className="h-3 rounded-full bg-marca-600" style={{ width: `${Math.max(0, Math.min(100, valor))}%`, minWidth: valor > 0 ? 4 : 0 }} />
    </div>
  );
}

/** Tablero de siembra (FB-070): composición de la siembra por cultivo y, de cada cultivo, en qué campos y lotes está. */
export default async function TableroSiembra({ searchParams }: { searchParams: Promise<{ ciclo?: string }> }) {
  await requerirPermisoPagina("siembras.ver");
  const sp = await searchParams;
  const t = await tableroSiembra(sp.ciclo);

  return (
    <>
      <Encabezado titulo="Tablero de siembra" subtitulo={t.ciclo ? `Campaña ${t.ciclo} · superficie sembrada por cultivo y por campo` : "Superficie sembrada por cultivo y por campo"}>
        {t.ciclos.length > 1 && (
          <form className="flex items-center gap-2">
            <label className="text-sm text-gray-600" htmlFor="ciclo">Campaña</label>
            <select id="ciclo" name="ciclo" defaultValue={t.ciclo ?? ""} className="input w-auto">{t.ciclos.map((c) => <option key={c}>{c}</option>)}</select>
            <button className="btn-secundario">Ver</button>
          </form>
        )}
      </Encabezado>

      {!t.cultivos.length ? <div className="tarjeta"><Vacio>No hay siembras cargadas{t.ciclo ? ` en la campaña ${t.ciclo}` : ""}. Se cargan con Campos → «Importar lotes por campaña» (uso Agricultura con su cultivo) o en Agricultura → Siembras.</Vacio></div> : (
        <>
          <section className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi titulo="Hectáreas sembradas" valor={ha(t.totalHa)} />
            <Kpi titulo="Cultivos" valor={t.cultivos.length} />
            <Kpi titulo="Campos" valor={t.cantidadCampos} />
            <Kpi titulo="Lotes" valor={t.cantidadLotes} />
          </section>

          <section className="tarjeta mb-5 p-4">
            <h2 className="mb-3 font-titulo text-lg font-semibold uppercase tracking-wide">Cómo está conformada la siembra</h2>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase tracking-wide text-gray-500"><th className="pb-2 font-medium">Cultivo</th><th className="hidden w-1/2 pb-2 font-medium sm:table-cell">Proporción</th><th className="pb-2 text-right font-medium">%</th><th className="pb-2 text-right font-medium">Hectáreas</th></tr></thead>
              <tbody>
                {t.cultivos.map((c) => (
                  <tr key={c.cultivoId} className="border-t border-gray-100">
                    <td className="py-2 pr-3 font-medium"><a href={`#cultivo-${c.cultivoId}`} className="hover:text-marca-700 hover:underline">{c.cultivo}</a></td>
                    <td className="hidden py-2 pr-3 sm:table-cell"><Barra valor={c.pct} titulo={`${c.cultivo}: ${pct(c.pct)} (${ha(c.ha)})`} /></td>
                    <td className="py-2 text-right font-semibold tabular-nums">{pct(c.pct)}</td>
                    <td className="py-2 pl-3 text-right tabular-nums">{ha(c.ha)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-gray-200 font-semibold"><td className="py-2">Total</td><td className="hidden sm:table-cell" /><td className="py-2 text-right tabular-nums">100 %</td><td className="py-2 pl-3 text-right tabular-nums">{ha(t.totalHa)}</td></tr>
              </tbody>
            </table>
          </section>

          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Dónde está sembrado cada cultivo</h2>
          <div className="space-y-4">
            {t.cultivos.map((c) => (
              <section key={c.cultivoId} id={`cultivo-${c.cultivoId}`} className="tarjeta scroll-mt-20 p-4">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-titulo text-lg font-semibold uppercase tracking-wide">{c.cultivo}</h3>
                  <p className="text-sm text-gray-600"><b className="text-gray-900">{ha(c.ha)}</b> · {pct(c.pct)} de la siembra · {c.campos.length} campo(s)</p>
                </div>
                <div className="overflow-x-auto"><table className="tabla">
                  <thead><tr><th>Campo</th><th>Lotes</th><th className="w-1/4">Del cultivo</th><th className="text-right">%</th><th className="text-right">Hectáreas</th></tr></thead>
                  <tbody>
                    {c.campos.map((k) => (
                      <tr key={k.campoId}>
                        <td className="font-medium"><Link href={`/campos/${k.campoId}`} className="hover:text-marca-700 hover:underline">{k.campo}</Link></td>
                        <td className="text-xs">
                          {k.lotes.map((l) => (
                            <span key={l.siembraId} className="mb-1 mr-2 inline-flex items-center gap-1 whitespace-nowrap">Lote {l.lote}: {ha(l.ha)} <Insignia color={ESTADO[l.estado]?.color}>{ESTADO[l.estado]?.nombre ?? l.estado}</Insignia></span>
                          ))}
                        </td>
                        <td><Barra valor={k.pctDelCultivo} titulo={`${k.campo}: ${pct(k.pctDelCultivo)} de ${c.cultivo}`} /></td>
                        <td className="text-right tabular-nums">{pct(k.pctDelCultivo)}</td>
                        <td className="text-right font-medium tabular-nums">{ha(k.ha)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}
