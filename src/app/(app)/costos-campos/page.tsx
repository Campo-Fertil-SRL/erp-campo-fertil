import Link from "next/link";
import { after } from "next/server";
import { Decimal } from "decimal.js";
import { requerirPermisoPagina } from "@/lib/auth";
import { Aviso, Encabezado, Insignia, Kpi, Vacio } from "@/components/ui";
import { costosCampania, ciclosDisponibles, describirContrato, separarGanaderia, sinUsoAgricola, USOS_CONTRATO, type Importe } from "@/lib/agro/arrendamiento";
import { leerFiltroRs, razonesSociales, rsEfectiva } from "@/lib/razonesSociales";
import { FiltroRazonSocial } from "@/components/FiltroRazonSocial";
import { cicloActual } from "@/lib/agro/importarCampos";
import { actualizarCotizaciones } from "@/lib/cotizaciones";
import { enMonedaTxt, fecha, num } from "@/lib/formato";

export const metadata = { title: "Costos de campos por campaña" };

type Moneda = "ARS" | "USD";
const val = (i: Importe, m: Moneda) => (m === "USD" ? i.usd : i.ars);
const txt = (i: Importe, m: Moneda) => { const v = val(i, m); return v === null ? "—" : enMonedaTxt(v.toString(), m); };
const neg = (i: Importe, m: Moneda) => (val(i, m)?.isNegative() ? "text-red-700" : "");

export default async function CostosCampos({ searchParams }: { searchParams: Promise<{ ciclo?: string; moneda?: string; rs?: string }> }) {
  await requerirPermisoPagina("campos.ver");
  const sp = await searchParams;
  // Cotizaciones del día: se intentan traer después de responder (no demora la pantalla)
  after(() => actualizarCotizaciones().catch(() => null));
  const ciclos = await ciclosDisponibles();
  const actual = cicloActual();
  const ciclo = sp.ciclo && /^\d{4}\/\d{4}$/.test(sp.ciclo) ? sp.ciclo : ciclos.includes(actual) ? actual : ciclos[0] ?? actual;
  const moneda: Moneda = sp.moneda === "USD" ? "USD" : "ARS";
  // FB-179: filtro por razón social (contratos y usos que le corresponden)
  const rss = await razonesSociales();
  const rs = leerFiltroRs(sp.rs, rss.lista);
  const datos = await costosCampania(ciclo, { rs });
  const link = (p: Record<string, string>) => `/costos-campos?${new URLSearchParams({ ciclo, moneda, ...(rs ? { rs: String(rs) } : {}), ...p })}`;
  const linkRs = (v: string | null) => `/costos-campos?${new URLSearchParams({ ciclo, moneda, ...(v ? { rs: v } : {}) })}`;
  const nombreRs = (id: number | null) => rss.lista.find((r) => r.id === rsEfectiva(id, rss.predeterminada))?.nombre ?? "";

  // La ganadería se lleva aparte: su parte del costo del campo no se suma al costo agrícola
  const sumar = (a: Importe, b: Importe): Importe => ({ ars: a.ars.add(b.ars), usd: a.usd === null || b.usd === null ? null : a.usd.add(b.usd) });
  const restar = (a: Importe, b: Importe): Importe => ({ ars: a.ars.sub(b.ars), usd: a.usd === null || b.usd === null ? null : a.usd.sub(b.usd) });
  const campos = datos.campos.map((c) => {
    const sep = separarGanaderia(c.reparto);
    const costoAgricola = restar(c.costo.total, sep.ganaderia.costo);
    const su = sinUsoAgricola(c.reparto);
    const sinUsoAgricolaC: Importe = su.costo;
    return { ...c, sep, costoAgricola, sinUsoAgricola: sinUsoAgricolaC, haSinUsoAgricola: su.ha, usos: c.usos.filter((u) => u.tipo === "CULTIVO") };
  }).filter((c) => c.usos.length || c.sep.ganaderia.ha.isZero());
  const cero: Importe = { ars: new Decimal(0), usd: new Decimal(0) };
  const total = campos.reduce((a, c) => sumar(a, c.costoAgricola), cero);
  const haAgri = campos.reduce((a, c) => a.add(c.sep.agricola.ha), new Decimal(0));
  const haSinUso = campos.reduce((a, c) => a.add(c.haSinUsoAgricola), new Decimal(0));
  const sinUso = campos.reduce((a, c) => sumar(a, c.sinUsoAgricola), cero);
  const ganaderia = datos.campos.reduce((a, c) => { const g = separarGanaderia(c.reparto).ganaderia; return { ha: a.ha.add(g.ha), costo: sumar(a.costo, g.costo) }; }, { ha: new Decimal(0), costo: cero });
  const perdidas = campos.flatMap((c) => c.usos).filter((u) => u.cosechado && (val(u.margen, moneda)?.isNegative() ?? false));

  return (
    <>
      <Encabezado titulo="Costos de campos por campaña" subtitulo="Arrendamiento (o valor estimado) repartido entre los lotes según las hectáreas que usa cada uno" volver="/campos">
        <Link href={`/resultado-agricola?${new URLSearchParams({ ciclo, moneda })}`} className="btn-secundario">Estado de resultados</Link>
        <Link href="/cotizaciones" className="btn-secundario">Cotizaciones</Link>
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

      {moneda === "USD" && datos.faltaDolar && <div className="mb-3"><Aviso tipo="info">Faltan cotizaciones del dólar para algunos movimientos: esos importes se muestran como «—». Cargalas en <Link className="underline" href="/cotizaciones">Cotizaciones</Link>.</Aviso></div>}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo={`Costo agrícola de los campos ${ciclo}`} valor={txt(total, moneda)} detalle={`${campos.length} campo(s)${ganaderia.ha.gt(0) ? ` · sin ganadería (${num(ganaderia.ha.toString())} ha, ${txt(ganaderia.costo, moneda)}, se lleva aparte)` : ""}`} />
        <Kpi titulo="Hectáreas con cultivos" valor={`${num(haAgri.toString())} ha`} />
        <Kpi titulo="Hectáreas sin usar" valor={`${num(haSinUso.toString())} ha`} detalle={<>costaron {txt(sinUso, moneda)} · repartido entre las cosechas</>} />
        <Kpi titulo="Lotes con pérdida" valor={perdidas.length} detalle="ya cosechados" />
      </div>

      {!campos.length && <Vacio>No hay campos con lotes, cultivos o arrendamiento en la campaña {ciclo}. Cargalos con <Link className="underline" href="/importar/campos">Importar campos</Link> y <Link className="underline" href="/importar/lotes">Importar lotes por campaña</Link>.</Vacio>}

      {perdidas.length > 0 && (
        <section className="tarjeta mb-5 p-4">
          <h2 className="mb-2 font-titulo text-lg font-semibold uppercase tracking-wide text-red-800">Lotes con pérdida</h2>
          <div className="overflow-x-auto">
            <table className="tabla">
              <thead><tr><th>Campo</th><th>Lote</th><th>Cultivo</th><th className="text-right">Ha</th><th className="text-right">Ingreso</th><th className="text-right">Costo total</th><th className="text-right">Resultado</th></tr></thead>
              <tbody>{perdidas.map((u) => (
                <tr key={u.clave}><td>{u.campo}</td><td>{u.lote}</td><td>{u.siembraId ? <Link className="text-marca-700 hover:underline" href={`/siembras/${u.siembraId}`}>{u.etiqueta}</Link> : u.etiqueta}</td><td className="text-right">{num(u.ha.toString())}</td><td className="text-right">{txt(u.ingreso, moneda)}</td><td className="text-right">{txt(u.costoTotal, moneda)}</td><td className="text-right font-semibold text-red-700">{txt(u.margen, moneda)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}

      <div className="space-y-5">
        {campos.map((c) => {
          const usos = c.usos;
          const k = c.costo;
          return (
            <section key={c.campoId} className="tarjeta p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <Link href={`/campos/${c.campoId}?ciclo=${encodeURIComponent(ciclo)}`} className="font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900 hover:underline">{c.campo}</Link>
                  {/* FB-180: el aviso va junto al nombre del campo (antes era una lista roja arriba de todo) */}
                  {c.costo.error && <span className="ml-2 cursor-help text-amber-600" title={c.costo.error} aria-label={`Advertencia: ${c.costo.error}`}>⚠</span>}
                  <span className="ml-2"><Insignia color={c.tenencia === "ALQUILADO" ? "amber" : "green"}>{c.tenencia === "ALQUILADO" ? "Alquilado" : "Propio (valor estimado)"}</Insignia></span>
                  {k.contratos.length ? k.contratos.map((x) => {
                    const ct = x.costo.contrato;
                    return <p key={x.id} className="text-sm text-gray-600">{k.contratos.length > 1 || x.arrendador ? `${x.arrendador || "Sin arrendador"} · ` : ""}{x.uso !== "TODOS" ? `${USOS_CONTRATO[x.uso]} · ` : ""}{ct ? describirContrato(ct) : "contrato incompleto"} · {num(x.costo.haBase.toString())} ha{rss.lista.length > 1 ? ` · ${nombreRs(x.razonSocialId)}` : ""}</p>;
                  }) : <p className="text-sm text-amber-700">Sin arrendamiento cargado: cargalo en la ficha del campo</p>}
                </div>
                <div className="text-right text-sm">
                  <p className="text-lg font-semibold text-marca-900">{txt(c.costoAgricola, moneda)}</p>
                  {c.sep.ganaderia.ha.gt(0) && <p className="text-xs text-amber-800">Campo completo {txt(k.total, moneda)} · ganadería {num(c.sep.ganaderia.ha.toString())} ha ({txt(c.sep.ganaderia.costo, moneda)}) se lleva aparte</p>}
                  {k.contratos.length > 0 && !k.estimado && (() => { const pg = k.contratos.reduce((a, x) => ({ ars: a.ars.add(x.costo.pagado.ars), usd: a.usd.add(x.costo.pagado.usd), n: a.n + x.costo.pagado.pagos }), { ars: new Decimal(0), usd: new Decimal(0), n: 0 }); const falta = k.contratos.reduce((a, x) => ({ ars: a.ars.add(x.costo.pendiente.ars), usd: a.usd.add(x.costo.pendiente.usd) }), { ars: new Decimal(0), usd: new Decimal(0) }); return <p className="text-xs text-gray-600">Pagado {txt(pg, moneda)} ({pg.n} pago/s){falta.ars.gt(0) ? <> · falta ≈ {txt(falta, moneda)}</> : ""}</p>; })()}
                  {k.estimado && k.contratos.length > 0 && <p className="text-xs text-gray-600">Valor estimado</p>}
                </div>
              </div>
              <p className="mb-2 text-xs text-gray-600">
                Con cultivos {num(c.sep.agricola.ha.toString())} ha{c.reparto.costoHaUsada ? ` · costo por ha usada ${txt(c.reparto.costoHaUsada, moneda)}` : ""}
                {c.haSinUsoAgricola.gt(0) && <> · <span className="text-amber-800">sin usar {num(c.haSinUsoAgricola.toString())} ha ({txt(c.sinUsoAgricola, moneda)}), repartido entre las cosechas según el % de cada una</span></>}
              </p>
              {usos.length === 0 ? <p className="text-sm text-gray-500">Sin cultivos en {ciclo}: todo el costo queda sin beneficio.</p> : (
                <div className="overflow-x-auto">
                  <table className="tabla">
                    <thead><tr><th>Lote</th><th>Uso</th><th className="text-right">Ha</th><th className="text-right">% del costo</th><th className="text-right">Costo del campo</th><th className="text-right">Ingreso</th><th className="text-right">Costo producción</th><th className="text-right">Resultado</th></tr></thead>
                    <tbody>
                      {usos.map((u) => (
                        <tr key={u.clave}>
                          <td className="font-medium">{u.lote}</td>
                          <td>{u.siembraId ? <Link className="text-marca-700 hover:underline" href={`/siembras/${u.siembraId}`}>{u.etiqueta}</Link> : u.etiqueta}</td>
                          <td className="text-right">{num(u.ha.toString())}</td>
                          <td className="text-right">{num(u.pct.toString())} %</td>
                          <td className="text-right">{txt(u.costo, moneda)}</td>
                          <td className="text-right">{txt(u.ingreso, moneda)}</td>
                          <td className="text-right">{txt(u.costoProduccion, moneda)}</td>
                          <td className={`text-right font-semibold ${neg(u.margen, moneda)}`}>{u.cosechado ? txt(u.margen, moneda) : <span className="text-xs font-normal text-gray-500">sin cosechar ({txt(u.margen, moneda)})</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}
      </div>
      <p className="mt-4 text-xs text-gray-500">Cada pago se convierte con la cotización del día en que se hizo (o del último día hábil anterior); lo que falta pagar y el valor estimado de los campos propios, con la última cotización. El ingreso de cada cultivo sale de los viajes de mercadería propia: toneladas netas (después de secado y limpieza) × pizarra de Rosario del día del viaje; sin viajes, de las cosechas cargadas. Los cultivos y gastos se pasan a dólares con el dólar del día de cada movimiento.</p>
    </>
  );
}
