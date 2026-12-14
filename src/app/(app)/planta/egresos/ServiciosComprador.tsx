"use client";
// FB-424: servicios que cobra el comprador por esta CTG, calculados con su lista de precios y los datos de la descarga
// (t de descarga, t con merma, humedad). Mientras no se toquen, se recalculan solos; si se cambian a mano, quedan así
// hasta «Recalcular». Se cobran por la CTG entera (aunque la CTG se reparta entre contratos).
import { useState } from "react";
import { calcularServicios, CONCEPTOS_GASTO_COMPRADOR, nombreConceptoGasto, type PrecioComprador } from "@/lib/planta/serviciosCalculo";

type Fila = { concepto: string; calculo: string; precio: string; moneda: string; cantidad: string; puntos: string; factura: string };
const n = (t: string) => { const x = Number((t ?? "").trim().replace(/\./g, "").replace(",", ".")); return Number.isFinite(x) ? x : 0; };
const tx = (x: number | null) => (x === null ? "" : String(x).replace(".", ","));
const fmt = (x: number) => x.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const UNIDAD: Record<string, string> = { TN_DESCARGA: "t descarga", TN_MERMA: "t con merma", UNIDAD: "unidad", SECADA: "t descarga", PUNTO_EXCEDENTE: "t descarga" };

export function ServiciosComprador({ precios, datos, humedadBase, inicial, error, comprador }: {
  precios: PrecioComprador[]; humedadBase: number | null; error?: string; comprador: string;
  datos: { productoId: number | null; kgNetos: number | null; kgDescargados: number | null; kgAplicados: number | null; humedadDescarga: number | null };
  inicial: Fila[] | null;
}) {
  const calc = (): Fila[] => calcularServicios(precios, datos, humedadBase).map((s) => ({ concepto: s.concepto, calculo: s.calculo, precio: tx(s.precio), moneda: s.moneda, cantidad: tx(s.cantidad), puntos: tx(s.puntos), factura: "" }));
  const [manual, setManual] = useState<Fila[] | null>(inicial && inicial.length ? inicial : null);
  const filas = manual ?? calc();
  const cambiar = (i: number, k: keyof Fila, v: string) => { const base = (manual ?? calc()).map((f) => ({ ...f })); base[i] = { ...base[i], [k]: v }; setManual(base); };
  // Recalcula con la lista de precios; los N° de factura ya escritos se conservan (y entonces queda «a mano»)
  const recalcular = () => { const fact = new Map((manual ?? []).filter((f) => f.factura).map((f) => [f.concepto, f.factura])); setManual(fact.size ? calc().map((f) => ({ ...f, factura: fact.get(f.concepto) ?? "" })) : null); };
  const agregar = (concepto: string) => setManual([...(manual ?? calc()), { concepto, calculo: "UNIDAD", precio: "", moneda: "USD", cantidad: "1", puntos: "", factura: "" }]);
  const importe = (f: Fila) => Math.round(n(f.precio) * n(f.cantidad) * (f.calculo === "PUNTO_EXCEDENTE" ? n(f.puntos) : 1) * 100) / 100;
  const tot = (m: string) => filas.filter((f) => f.moneda === m).reduce((a, f) => a + importe(f), 0);
  const faltan = CONCEPTOS_GASTO_COMPRADOR.filter(([k]) => !filas.some((f) => f.concepto === k));
  return (
    <fieldset className="tarjeta p-4">
      <legend className="px-1 text-sm font-semibold">Servicios que cobra el comprador por esta CTG</legend>
      <input type="hidden" name="serviciosEnviados" value="1" />
      {!comprador ? <p className="text-sm text-gray-600">Elegí a quién se entrega (comprador) para calcular sus servicios.</p>
        : !precios.length && !filas.length ? <p className="text-sm text-gray-600">{comprador} no tiene lista de precios de servicios: cargala en <a href="/planta/precios#comprador" className="underline">Precios de servicios</a>, o agregá los servicios a mano.</p> : null}
      {filas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="tabla text-sm">
            <thead><tr><th>Servicio</th><th className="text-right">Precio</th><th>Moneda</th><th className="text-right">Puntos</th><th className="text-right">Cantidad</th><th className="text-right">Importe</th><th>N° de factura</th><th /></tr></thead>
            <tbody>{filas.map((f, i) => (
              <tr key={`${f.concepto}-${i}`}>
                <td>{nombreConceptoGasto(f.concepto)}
                  {["concepto", "calculo", "moneda"].map((k) => <input key={k} type="hidden" name={`srv_${i}_${k}`} value={f[k as keyof Fila]} />)}
                </td>
                <td className="text-right"><input name={`srv_${i}_precio`} value={f.precio} onChange={(e) => cambiar(i, "precio", e.target.value)} className="input w-24 !py-1 text-right text-sm" inputMode="decimal" aria-label={`Precio de ${nombreConceptoGasto(f.concepto)}`} /></td>
                <td><select value={f.moneda} onChange={(e) => cambiar(i, "moneda", e.target.value)} className="input w-auto !py-1 text-sm" aria-label="Moneda"><option value="USD">US$</option><option value="ARS">$</option></select></td>
                <td className="text-right">{f.calculo === "PUNTO_EXCEDENTE" ? <input name={`srv_${i}_puntos`} value={f.puntos} onChange={(e) => cambiar(i, "puntos", e.target.value)} className="input w-16 !py-1 text-right text-sm" inputMode="decimal" aria-label="Puntos" /> : "—"}</td>
                <td className="whitespace-nowrap text-right"><input name={`srv_${i}_cantidad`} value={f.cantidad} onChange={(e) => cambiar(i, "cantidad", e.target.value)} className="input w-20 !py-1 text-right text-sm" inputMode="decimal" aria-label="Cantidad" /> <span className="text-xs text-gray-500">{UNIDAD[f.calculo] ?? ""}</span></td>
                <td className="whitespace-nowrap text-right font-medium">{f.moneda === "ARS" ? "$" : "US$"} {fmt(importe(f))}</td>
                <td><input name={`srv_${i}_factura`} value={f.factura} onChange={(e) => cambiar(i, "factura", e.target.value)} className="input w-36 !py-1 text-sm" aria-label="N° de factura" /></td>
                <td><button type="button" className="text-xs text-red-700 hover:underline" onClick={() => setManual((manual ?? calc()).filter((_, j) => j !== i))}>Quitar</button></td>
              </tr>
            ))}</tbody>
            <tfoot className="font-semibold"><tr><td colSpan={5}>Total</td><td className="whitespace-nowrap text-right">{[tot("USD") ? `US$ ${fmt(tot("USD"))}` : null, tot("ARS") ? `$ ${fmt(tot("ARS"))}` : null].filter(Boolean).join(" + ") || "—"}</td><td colSpan={2} /></tr></tfoot>
          </table>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        {precios.length > 0 && <button type="button" className="btn-secundario !py-1" onClick={recalcular}>Recalcular con la lista de precios</button>}
        {comprador && faltan.length > 0 && <select value="" onChange={(e) => e.target.value && agregar(e.target.value)} className="input w-auto !py-1 text-sm" aria-label="Agregar servicio"><option value="">+ Agregar un servicio a mano…</option>{faltan.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>}
        <span className="text-xs text-gray-500">{manual ? "Cambiados a mano: si cambian los kg o la humedad, tocá «Recalcular»." : "Se calculan solos con la lista de precios del comprador, los kg de descarga / aplicados y la humedad de descarga."} Se cobran por la CTG entera.</span>
      </div>
      {comprador && humedadBase === null && precios.some((p) => (p.calculo === "SECADA" || p.calculo === "PUNTO_EXCEDENTE") && p.humedadDesde === null) && <p className="mt-1 text-xs text-amber-700">El cereal no tiene humedad base cargada: la secada no se calcula (cargala en el cereal o poné «desde humedad» en la lista de precios).</p>}
      {error && <p className="mt-1 text-sm text-red-700">{error}</p>}
    </fieldset>
  );
}
