import Link from "next/link";
import { Fragment } from "react";
import { notFound } from "next/navigation";
import { requerirPermisoPagina } from "@/lib/auth";
import { Aviso, Encabezado, Kpi } from "@/components/ui";
import { cicloActual } from "@/lib/agro/importarCampos";
import { esIngreso, estadoAgricola, GRUPOS_AGRO, LINEAS_AGRO } from "@/lib/agro/estadoResultados";
import { enMonedaTxt, fecha, num } from "@/lib/formato";
import type { Importe } from "@/lib/agro/arrendamiento";

export const metadata = { title: "Estado de resultados del campo" };
type Moneda = "ARS" | "USD";
const val = (i: Importe, m: Moneda) => (m === "USD" ? i.usd : i.ars);
const txt = (i: Importe, m: Moneda) => { const v = val(i, m); return v === null ? "—" : enMonedaTxt(v.toString(), m); };

/** Detalle del estado de resultados de un campo (FB-084): cada línea con los movimientos que la forman. */
export default async function ResultadoCampo({ params, searchParams }: { params: Promise<{ campoId: string }>; searchParams: Promise<{ ciclo?: string; moneda?: string; rs?: string }> }) {
  await requerirPermisoPagina("campos.ver");
  const campoId = Number((await params).campoId);
  const sp = await searchParams;
  const ciclo = sp.ciclo && /^\d{4}\/\d{4}$/.test(sp.ciclo) ? sp.ciclo : cicloActual();
  const moneda: Moneda = sp.moneda === "USD" ? "USD" : "ARS";
  const rs = sp.rs && /^\d+$/.test(sp.rs) ? Number(sp.rs) : null; // FB-179: el filtro de razón social del listado
  const r = await estadoAgricola(ciclo, { rs, ingreso: "contratos" }); // FB-385
  const c = r.campos.find((x) => x.campoId === campoId);
  if (!c) notFound();
  const volver = `/resultado-agricola?${new URLSearchParams({ vista: "campo", ciclo, moneda })}`;
  const neg = (i: Importe) => (val(i, moneda)?.isNegative() ? "text-red-700" : "");
  return (
    <>
      <Encabezado titulo={`${c.campo} · ${ciclo}`} subtitulo={`Estado de resultados agrícola · ${num(c.ha.toString())} ha sembradas · ${moneda === "USD" ? "en dólares" : "en pesos"}`} volver={volver}>
        <Link href={`/campos/${campoId}?ciclo=${encodeURIComponent(ciclo)}`} className="btn-secundario">Ficha del campo</Link>
      </Encabezado>
      {c.avisos.length > 0 && <div className="mb-3"><Aviso tipo="info">{c.avisos.map((a) => <span key={a} className="block">{a}</span>)}</Aviso></div>}
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Kpi titulo="Ingresos" valor={txt(c.ingresos, moneda)} />
        <Kpi titulo="Costos" valor={txt(c.costos, moneda)} />
        <Kpi titulo="Resultado" valor={<span className={neg(c.resultado)}>{txt(c.resultado, moneda)}</span>} detalle={c.ha.gt(0) && val(c.resultado, moneda) !== null ? `${enMonedaTxt(val(c.resultado, moneda)!.div(c.ha).toDecimalPlaces(0).toString(), moneda)} por ha` : undefined} />
      </div>
      <div className="space-y-3">
        {LINEAS_AGRO.map(([k, nombre, grupo], i) => {
          const l = c.lineas[k];
          if (!l.items.length && grupo !== "A") return null;
          const titulo = i === 0 || LINEAS_AGRO[i - 1][2] !== grupo ? <h2 className="pt-2 font-titulo text-sm font-semibold uppercase tracking-wide text-marca-900">{grupo}. {GRUPOS_AGRO[grupo]}</h2> : null;
          return (<Fragment key={k}>{titulo}
            <details className="tarjeta p-0" open={k === "ingreso"}>
              <summary className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
                <span className={esIngreso(k) ? "font-semibold text-marca-900" : "font-medium"}>{esIngreso(k) ? nombre : `− ${nombre}`} <span className="text-xs font-normal text-gray-500">({l.items.length})</span></span>
                <span className="font-semibold tabular-nums">{l.items.length ? txt(l, moneda) : "—"}</span>
              </summary>
              {l.items.length > 0 && (
                <div className="overflow-x-auto border-t border-gray-100 px-4 pb-3">
                  <table className="tabla">
                    <thead><tr><th>Fecha</th><th>Detalle</th><th className="text-right">Importe</th></tr></thead>
                    <tbody>{l.items.map((i, n) => <tr key={n}><td className="whitespace-nowrap">{i.fecha ? fecha(i.fecha) : "—"}</td><td>{i.href ? <Link className="text-marca-700 hover:underline" href={i.href}>{i.detalle}</Link> : i.detalle}</td><td className="text-right tabular-nums">{txt(i, moneda)}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
            </details></Fragment>
          );
        })}
        <div className={`tarjeta flex items-center justify-between px-4 py-3 text-lg font-semibold ${neg(c.resultado)}`}><span>Resultado</span><span className="tabular-nums">{txt(c.resultado, moneda)}</span></div>
      </div>
    </>
  );
}
