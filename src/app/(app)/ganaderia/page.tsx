import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado, Kpi, Vacio } from "@/components/ui";
import { ciclosDisponibles, ganaderiaCampania } from "@/lib/agro/arrendamiento";
import { cicloActual } from "@/lib/agro/importarCampos";
import { enMonedaTxt, fecha, num } from "@/lib/formato";
import { leerFiltroRs, razonesSociales } from "@/lib/razonesSociales";
import { FiltroRazonSocial } from "@/components/FiltroRazonSocial";

export const metadata = { title: "Ganadería" };

/** Ganadería (FB-078): la llevan personas distintas que la agricultura. Lotes con ganado por campaña y su costo del campo. */
export default async function Ganaderia({ searchParams }: { searchParams: Promise<{ ciclo?: string; moneda?: string; rs?: string }> }) {
  await requerirPermisoPagina("ganaderia.ver");
  const sp = await searchParams;
  const ciclos = await ciclosDisponibles();
  const actual = cicloActual();
  const ciclo = sp.ciclo && /^\d{4}\/\d{4}$/.test(sp.ciclo) ? sp.ciclo : ciclos.includes(actual) ? actual : ciclos[0] ?? actual;
  const moneda = sp.moneda === "USD" ? "USD" : "ARS";
  // FB-179: filtro por razón social (contratos de ganadería o de campo entero a su nombre)
  const rss = await razonesSociales();
  const rs = leerFiltroRs(sp.rs, rss.lista);
  const g = await ganaderiaCampania(ciclo, new Date(), rs);
  const link = (p: Record<string, string>) => `/ganaderia?${new URLSearchParams({ ciclo, moneda, ...(rs ? { rs: String(rs) } : {}), ...p })}`;
  const linkRs = (v: string | null) => `/ganaderia?${new URLSearchParams({ ciclo, moneda, ...(v ? { rs: v } : {}) })}`;
  const txt = (i: { ars: { toString(): string }; usd: { toString(): string } | null }) => (moneda === "USD" ? (i.usd === null ? "—" : enMonedaTxt(i.usd.toString(), "USD")) : enMonedaTxt(i.ars.toString(), "ARS"));
  return (
    <>
      <Encabezado titulo="Ganadería" subtitulo="Lotes con ganado en la campaña y la parte del costo del campo que les corresponde (no entra en el costo agrícola)">
        <Link href="/importar/lotes" className="btn-secundario">Importar lotes por campaña</Link>
      </Encabezado>
      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <div className="flex flex-wrap items-center gap-1"><span className="text-gray-500">Campaña:</span>
          {(ciclos.includes(ciclo) ? ciclos : [ciclo, ...ciclos]).map((c) => <Link key={c} href={link({ ciclo: c })} className={`rounded-full px-2.5 py-0.5 ${c === ciclo ? "bg-marca-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-marca-50"}`}>{c}</Link>)}
        </div>
        <FiltroRazonSocial lista={rss.lista} actual={rs} link={linkRs} />
        <div className="flex items-center gap-1"><span className="text-gray-500">Ver en:</span>
          {(["ARS", "USD"] as const).map((m) => <Link key={m} href={link({ moneda: m })} className={`rounded-full px-2.5 py-0.5 ${m === moneda ? "bg-acento-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-acento-50"}`}>{m === "ARS" ? "$ Pesos" : "US$ Dólares"}</Link>)}
        </div>
      </div>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Kpi titulo={`Hectáreas con ganado ${ciclo}`} valor={`${num(g.ha.toString())} ha`} detalle={`${g.filas.length} lote(s)`} />
        <Kpi titulo="Costo del campo (ganadería)" valor={txt(g.total)} detalle="arrendamiento o valor estimado, según las ha que usa" />
      </div>
      {!g.filas.length ? <Vacio>No hay lotes con ganado en {ciclo}. Se cargan con la planilla de lotes por campaña (uso «Ganadería») o desde la ficha del campo.</Vacio> : (
        <div className="tarjeta overflow-x-auto p-0">
          <table className="tabla">
            <thead><tr><th>Campo</th><th>Lote</th><th className="text-right">Ha</th><th>Período</th><th className="text-right">% del campo</th><th className="text-right">Costo del campo</th><th>Observaciones</th></tr></thead>
            <tbody>{g.filas.map((f) => (
              <tr key={f.usoId}>
                <td><Link className="text-marca-700 hover:underline" href={`/campos/${f.campoId}?ciclo=${encodeURIComponent(ciclo)}`}>{f.campo}</Link></td>
                <td>{f.lote}</td><td className="text-right">{num(f.ha.toString())}</td>
                <td className="whitespace-nowrap text-xs">{fecha(f.desde)} → {f.hasta ? fecha(new Date(f.hasta.getTime() - 86400000)) : "sigue"}</td>
                <td className="text-right">{num(f.pct.toString())} %</td><td className="text-right">{txt(f.costo)}</td>
                <td className="text-xs text-gray-600">{f.observaciones ?? ""}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-gray-500">Los ingresos y el resto de los costos de la ganadería (por mes) se van a sumar más adelante.</p>
    </>
  );
}
