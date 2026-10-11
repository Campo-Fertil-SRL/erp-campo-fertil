import Link from "next/link";
import { after } from "next/server";
import { Decimal } from "decimal.js";
import { requerirPermisoPagina } from "@/lib/auth";
import { Aviso, Encabezado, Insignia, Kpi, Vacio } from "@/components/ui";
import { costosCampania, ciclosDisponibles, describirContrato, unidadContrato, type Importe } from "@/lib/agro/arrendamiento";
import { cicloActual } from "@/lib/agro/importarCampos";
import { actualizarCotizaciones } from "@/lib/cotizaciones";
import { enMonedaTxt, fecha, num } from "@/lib/formato";

export const metadata = { title: "Costos de campos por campaña" };

type Moneda = "ARS" | "USD";
const val = (i: Importe, m: Moneda) => (m === "USD" ? i.usd : i.ars);
const txt = (i: Importe, m: Moneda) => { const v = val(i, m); return v === null ? "—" : enMonedaTxt(v.toString(), m); };
const neg = (i: Importe, m: Moneda) => (val(i, m)?.isNegative() ? "text-red-700" : "");

export default async function CostosCampos({ searchParams }: { searchParams: Promise<{ ciclo?: string; moneda?: string; uso?: string }> }) {
  await requerirPermisoPagina("campos.ver");
  const sp = await searchParams;
  // Cotizaciones del día: se intentan traer después de responder (no demora la pantalla)
  after(() => actualizarCotizaciones().catch(() => null));
  const ciclos = await ciclosDisponibles();
  const actual = cicloActual();
  const ciclo = sp.ciclo && /^\d{4}\/\d{4}$/.test(sp.ciclo) ? sp.ciclo : ciclos.includes(actual) ? actual : ciclos[0] ?? actual;
  const moneda: Moneda = sp.moneda === "USD" ? "USD" : "ARS";
  const uso = sp.uso === "AGRICULTURA" || sp.uso === "GANADERIA" ? sp.uso : "TODOS";
  const datos = await costosCampania(ciclo);
  const link = (p: Record<string, string>) => `/costos-campos?${new URLSearchParams({ ciclo, moneda, uso, ...p })}`;

  const campos = datos.campos;
  const total = campos.reduce((a, c) => ({ ars: a.ars.add(c.costo.total.ars), usd: a.usd === null || c.costo.total.usd === null ? null : a.usd.add(c.costo.total.usd) }), { ars: new Decimal(0), usd: new Decimal(0) as Decimal | null });
  const haTot = campos.reduce((a, c) => a.add(c.costo.haBase), new Decimal(0));
  const haUsadas = campos.reduce((a, c) => a.add(c.reparto.haUsadas), new Decimal(0));
  const sinUso = campos.reduce((a, c) => ({ ars: a.ars.add(c.reparto.costoSinUso.ars), usd: a.usd === null || c.reparto.costoSinUso.usd === null ? null : a.usd.add(c.reparto.costoSinUso.usd) }), { ars: new Decimal(0), usd: new Decimal(0) as Decimal | null });
  const filtrar = (t: string) => uso === "TODOS" || (uso === "AGRICULTURA" ? t === "CULTIVO" : t === "GANADO");
  const perdidas = campos.flatMap((c) => c.usos).filter((u) => u.tipo === "CULTIVO" && u.cosechado && (val(u.margen, moneda)?.isNegative() ?? false));
  const conError = campos.filter((c) => c.costo.error);

  return (
    <>
      <Encabezado titulo="Costos de campos por campaña" subtitulo="Arrendamiento (o valor estimado) repartido entre los lotes según las hectáreas que usa cada uno" volver="/campos">
        <Link href="/cotizaciones" className="btn-secundario">Cotizaciones</Link>
      </Encabezado>

      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <div className="flex flex-wrap items-center gap-1"><span className="text-gray-500">Campaña:</span>
          {(ciclos.includes(ciclo) ? ciclos : [ciclo, ...ciclos]).map((c) => <Link key={c} href={link({ ciclo: c })} className={`rounded-full px-2.5 py-0.5 ${c === ciclo ? "bg-marca-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-marca-50"}`}>{c}</Link>)}
        </div>
        <div className="flex items-center gap-1"><span className="text-gray-500">Ver en:</span>
          {(["ARS", "USD"] as const).map((m) => <Link key={m} href={link({ moneda: m })} className={`rounded-full px-2.5 py-0.5 ${m === moneda ? "bg-acento-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-acento-50"}`}>{m === "ARS" ? "$ Pesos" : "US$ Dólares"}</Link>)}
        </div>
        <div className="flex flex-wrap items-center gap-1"><span className="text-gray-500">Uso:</span>
          {([["TODOS", "Todos"], ["AGRICULTURA", "Agricultura"], ["GANADERIA", "Ganadería"]] as const).map(([k, e]) => <Link key={k} href={link({ uso: k })} className={`rounded-full px-2.5 py-0.5 ${k === uso ? "bg-marca-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-marca-50"}`}>{e}</Link>)}
        </div>
      </div>

      {moneda === "USD" && datos.faltaDolar && <div className="mb-3"><Aviso tipo="info">Faltan cotizaciones del dólar para algunos movimientos: esos importes se muestran como «—». Cargalas en <Link className="underline" href="/cotizaciones">Cotizaciones</Link>.</Aviso></div>}
      {conError.length > 0 && <div className="mb-3"><Aviso tipo="error">{conError.map((c) => <span key={c.campoId} className="block"><Link className="underline" href={`/campos/${c.campoId}`}>{c.campo}</Link>: {c.costo.error}</span>)}</Aviso></div>}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo={`Costo de los campos ${ciclo}`} valor={txt({ ars: total.ars, usd: total.usd }, moneda)} detalle={`${campos.length} campo(s)`} />
        <Kpi titulo="Hectáreas usadas" valor={`${num(haUsadas.toString())} ha`} detalle={`de ${num(haTot.toString())} ha`} />
        <Kpi titulo="Hectáreas sin usar" valor={`${num(Decimal.max(haTot.sub(haUsadas), 0).toString())} ha`} detalle={<>costaron {txt({ ars: sinUso.ars, usd: sinUso.usd }, moneda)} · repartido entre las cosechas</>} />
        <Kpi titulo="Lotes con pérdida" valor={perdidas.length} detalle="ya cosechados" />
      </div>

      {!campos.length && <Vacio>No hay campos con lotes, cultivos o arrendamiento en la campaña {ciclo}. Cargalos con <Link className="underline" href="/importar/campos">Importar campos</Link> y <Link className="underline" href="/importar/lotes">Importar lotes por campaña</Link>.</Vacio>}

      {perdidas.length > 0 && (uso !== "GANADERIA") && (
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
          const usos = c.usos.filter((u) => filtrar(u.tipo));
          if (uso !== "TODOS" && !usos.length) return null;
          const k = c.costo;
          return (
            <section key={c.campoId} className="tarjeta p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <Link href={`/campos/${c.campoId}?ciclo=${encodeURIComponent(ciclo)}`} className="font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900 hover:underline">{c.campo}</Link>
                  <span className="ml-2"><Insignia color={c.tenencia === "ALQUILADO" ? "amber" : "green"}>{c.tenencia === "ALQUILADO" ? "Alquilado" : "Propio (valor estimado)"}</Insignia></span>
                  <p className="text-sm text-gray-600">{k.contrato ? describirContrato(k.contrato) : "Sin arrendamiento cargado"} · {num(k.haBase.toString())} ha{k.contrato ? ` · ${num(k.cantidad.toString())} ${unidadContrato(k.contrato)} en la campaña` : ""}</p>
                </div>
                <div className="text-right text-sm">
                  <p className="text-lg font-semibold text-marca-900">{txt(k.total, moneda)}</p>
                  {k.contrato && !k.estimado && <p className="text-xs text-gray-600">Pagado {txt({ ars: k.pagado.ars, usd: k.pagado.usd }, moneda)} ({k.pagado.pagos} pago/s){k.pendiente.cantidad.gt(0) ? <> · falta {num(k.pendiente.cantidad.toString())} {unidadContrato(k.contrato)} ≈ {txt({ ars: k.pendiente.ars, usd: k.pendiente.usd }, moneda)}{k.pendiente.fecha ? ` (cotización del ${fecha(k.pendiente.fecha)})` : ""}</> : ""}</p>}
                  {k.estimado && k.contrato && <p className="text-xs text-gray-600">Valor estimado{k.pendiente.fecha ? ` con la cotización del ${fecha(k.pendiente.fecha)}` : ""}</p>}
                </div>
              </div>
              <p className="mb-2 text-xs text-gray-600">
                Usadas {num(c.reparto.haUsadas.toString())} ha{c.reparto.costoHaUsada ? ` · costo por ha usada ${txt(c.reparto.costoHaUsada, moneda)}` : ""}
                {c.reparto.haSinUsar.gt(0) && <> · <span className="text-amber-800">sin usar {num(c.reparto.haSinUsar.toString())} ha ({txt(c.reparto.costoSinUso, moneda)}), repartido entre las cosechas según el % de cada una</span></>}
              </p>
              {usos.length === 0 ? <p className="text-sm text-gray-500">Sin lotes en uso en {ciclo}: todo el costo queda sin beneficio.</p> : (
                <div className="overflow-x-auto">
                  <table className="tabla">
                    <thead><tr><th>Lote</th><th>Uso</th><th className="text-right">Ha</th><th className="text-right">% del costo</th><th className="text-right">Costo del campo</th><th className="text-right">Ingreso</th><th className="text-right">Costo producción</th><th className="text-right">Resultado</th></tr></thead>
                    <tbody>
                      {usos.map((u) => (
                        <tr key={u.clave}>
                          <td className="font-medium">{u.lote}</td>
                          <td>{u.tipo === "GANADO" ? <Insignia color="amber">Ganadería</Insignia> : u.siembraId ? <Link className="text-marca-700 hover:underline" href={`/siembras/${u.siembraId}`}>{u.etiqueta}</Link> : u.etiqueta}</td>
                          <td className="text-right">{num(u.ha.toString())}</td>
                          <td className="text-right">{num(u.pct.toString())} %</td>
                          <td className="text-right">{txt(u.costo, moneda)}</td>
                          <td className="text-right">{u.tipo === "GANADO" ? <span className="text-xs text-gray-500">más adelante</span> : txt(u.ingreso, moneda)}</td>
                          <td className="text-right">{u.tipo === "GANADO" ? "—" : txt(u.costoProduccion, moneda)}</td>
                          <td className={`text-right font-semibold ${u.tipo === "GANADO" ? "text-gray-500" : neg(u.margen, moneda)}`}>{u.tipo === "GANADO" ? "—" : u.cosechado ? txt(u.margen, moneda) : <span className="text-xs font-normal text-gray-500">sin cosechar ({txt(u.margen, moneda)})</span>}</td>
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
      <p className="mt-4 text-xs text-gray-500">Cada pago se convierte con la cotización del día en que se hizo (o del último día hábil anterior); lo que falta pagar y el valor estimado de los campos propios, con la última cotización. Los cultivos y gastos se pasan a dólares con el dólar del día de cada movimiento.</p>
    </>
  );
}
