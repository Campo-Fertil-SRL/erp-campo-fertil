"use client";
// FB-397: al liquidar, se eligen las CTG pendientes de liquidar que se aplican a este contrato (hasta completarlo; una CTG
// puede quedar repartida entre dos contratos). Las toneladas liquidadas se completan con la suma (se pueden cambiar).
// FB-405: cada CTG muestra los kg de origen, de descarga y aplicados. FB-406: cada gasto (servicio) se puede calcular
// sobre los kg de origen, de descarga o aplicados de las CTG elegidas (o kg tipeados) × la tarifa por tonelada.
import { useState } from "react";

export interface CtgPendiente {
  id: number; numero: string; fecha: string; ctg: string; comprador: string; destino: string; pendiente: number; tnEgreso: number;
  kgOrigen: number; kgDescarga: number | null; kgAplicados: number | null; mismoComprador: boolean; sinComprador: boolean; aplicadaA: string[]; legadoAqui: number;
  /** FB-424: servicios que cobra el comprador por la CTG entera (se cargan en el egreso) */
  servicios: { concepto: string; nombre: string; importe: number; moneda: string; detalle: string }[];
}
/** FB-425: precio fijado del contrato (promedio de las fijaciones) y dólar divisa (comprador / vendedor) por día */
export type Dolar = { fecha: string; compra: number | null; venta: number | null };
const fmt = (n: number, d = 3) => n.toLocaleString("es-AR", { maximumFractionDigits: d });
const fmtKg = (n: number | null) => (n === null ? "—" : n.toLocaleString("es-AR", { maximumFractionDigits: 0 }));
const num = (t: string) => Number(t.replace(/\./g, "").replace(",", ".")) || 0;
type Base = "" | "ORIGEN" | "DESCARGA" | "APLICADOS" | "MANO";
const BASES: [Base, string][] = [["", "Importe directo"], ["ORIGEN", "Kg de origen"], ["DESCARGA", "Kg de descarga"], ["APLICADOS", "Kg aplicados"], ["MANO", "Kg a mano"]];
type Gasto = { base: Base; kg: string; tarifa: string; importe: string; detalle: string };

export function FormLiquidacion({ ctgs, saldo: saldoBase, hoy, conceptos, precioFijado, dolares }: { ctgs: CtgPendiente[]; saldo: number; hoy: string; conceptos: readonly (readonly [string, string])[]; precioFijado: { precio: number; moneda: string; detalle: string } | null; dolares: Dolar[] }) {
  const [tns, setTns] = useState<Record<number, string>>({});
  const [totalTn, setTotalTn] = useState("");
  // FB-425: precio (de las fijaciones), dólar del día de la liquidación (comprador; si no hay, vendedor) y el cálculo del papel
  const [fecha, setFecha] = useState(hoy);
  const [precio, setPrecio] = useState(precioFijado ? String(precioFijado.precio).replace(".", ",") : "");
  const [moneda, setMoneda] = useState(precioFijado?.moneda === "ARS" ? "ARS" : "USD");
  const [cotEscrita, setCotEscrita] = useState("");
  const [factor, setFactor] = useState(""), [flete, setFlete] = useState(""), [ivaPct, setIvaPct] = useState("10,5"), [deduc, setDeduc] = useState("");
  const dolar = [...dolares].filter((d) => d.fecha <= fecha).sort((a, b) => b.fecha.localeCompare(a.fecha)).find((d) => d.compra ?? d.venta);
  const cotDia = dolar ? (dolar.compra ?? dolar.venta)! : null;
  const [todas, setTodas] = useState(false);
  const [gastos, setGastos] = useState<Record<string, Gasto>>({});
  const total = Object.values(tns).reduce((a, t) => a + num(t), 0);
  // Lo aplicado sin liquidar a este contrato de las CTG elegidas se libera (se reemplaza por esta liquidación)
  const saldoCon = (sel: Record<number, string>) => saldoBase + ctgs.filter((c) => sel[c.id] !== undefined).reduce((a, c) => a + c.legadoAqui, 0);
  const saldo = saldoCon(tns);
  // Por defecto, las de este comprador y las que no tienen comprador cargado
  const otras = ctgs.filter((c) => !c.mismoComprador && !c.sinComprador).length;
  const visibles = todas ? ctgs : ctgs.filter((c) => c.mismoComprador || c.sinComprador);
  // Kg de las CTG elegidas (si una se aplica en parte, en proporción)
  const kgDe = (base: Base, sel: Record<number, string> = tns) => ctgs.filter((c) => sel[c.id] !== undefined).reduce((a, c) => {
    const parte = c.tnEgreso > 0 ? num(sel[c.id]) / c.tnEgreso : 0;
    const kg = base === "ORIGEN" ? c.kgOrigen : base === "DESCARGA" ? c.kgDescarga ?? 0 : base === "APLICADOS" ? c.kgAplicados ?? 0 : 0;
    return a + kg * parte;
  }, 0);
  const calcular = (v: Gasto, sel: Record<number, string>): Gasto => {
    const r = { ...v };
    if (r.base && r.base !== "MANO") r.kg = String(Math.round(kgDe(r.base, sel)));
    if (r.base && num(r.tarifa) > 0) {
      const kg = num(r.kg);
      r.importe = String(Math.round((kg / 1000) * num(r.tarifa) * 100) / 100).replace(".", ",");
      r.detalle = `${fmt(kg / 1000)} t (${BASES.find(([b]) => b === r.base)?.[1].toLowerCase()}) × ${r.tarifa} por t`;
    }
    return r;
  };
  const elegir = (sel: Record<number, string>) => {
    setTns(sel);
    setGastos((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v.base && v.base !== "MANO" ? calcular(v, sel) : v])));
  };
  const tildar = (c: CtgPendiente, si: boolean) => {
    const n = { ...tns };
    if (!si) delete n[c.id];
    else {
      const usado = Object.values(n).reduce((a, t) => a + num(t), 0);
      n[c.id] = String(Math.max(0, Math.min(c.pendiente, Math.round((saldoCon({ ...n, [c.id]: "0" }) - usado) * 1000) / 1000))).replace(".", ",");
    }
    elegir(n);
  };
  const g = (k: string): Gasto => gastos[k] ?? { base: "", kg: "", tarifa: "", importe: "", detalle: "" };
  const cambiar = (k: string, cambio: Partial<Gasto>) => setGastos((x) => ({ ...x, [k]: "importe" in cambio || "detalle" in cambio ? { ...g(k), ...cambio } : calcular({ ...g(k), ...cambio }, tns) }));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block"><span className="etiqueta">Fecha</span><input type="date" name="fecha" value={fecha} onChange={(e) => setFecha(e.target.value)} className="input" required /></label>
        <label className="block"><span className="etiqueta">N° de liquidación</span><input name="numero" className="input w-48" /></label>
        <label className="block flex-1"><span className="etiqueta">Observaciones</span><input name="observaciones" className="input" /></label>
      </div>
      <div className="rounded-md border border-marca-200 p-2">
        <div className="mb-1 flex flex-wrap items-center gap-3 text-sm">
          <b>CTG pendientes de liquidar</b>
          <span className="text-gray-600">Elegí las que se aplican a este contrato (le quedan {fmt(saldo)} t{ctgs.some((c) => c.legadoAqui > 0 && tns[c.id] === undefined) ? ", más lo que ya tenía aplicado sin liquidar de las CTG que elijas" : ""}). Al tildar, se completa hasta el saldo: si una CTG no entra entera, el resto queda pendiente para otro contrato.</span>
          {otras > 0 && <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} /> Ver también las de otros compradores ({otras})</label>}
        </div>
        {!visibles.length ? <p className="p-2 text-sm text-gray-500">No hay CTG pendientes de liquidar{todas ? "" : " de este comprador"}.</p> : (
          <div className="max-h-96 overflow-auto">
            <table className="tabla text-sm">
              <thead><tr><th /><th>Egreso</th><th>Fecha</th><th>CTG</th><th>Se entregó a</th><th>Destino</th><th className="text-right">Kg origen</th><th className="text-right">Kg descarga</th><th className="text-right">Kg aplicados</th><th className="text-right">Pendiente (kg)</th><th className="text-right">Aplicar (kg)</th></tr></thead>
              <tbody>{visibles.map((c) => (
                <tr key={c.id} className={tns[c.id] !== undefined ? "bg-marca-50" : ""}>
                  <td><input type="checkbox" checked={tns[c.id] !== undefined} onChange={(e) => tildar(c, e.target.checked)} aria-label={`Liquidar la CTG ${c.ctg}`} /></td>
                  <td>{c.numero}</td><td className="whitespace-nowrap">{c.fecha}</td><td className="text-xs">{c.ctg}</td>
                  <td className="text-xs">{c.comprador}{c.aplicadaA.length > 0 && <span className="block text-amber-700">Aplicada sin liquidar a {c.aplicadaA.join(", ")}</span>}</td>
                  <td className="text-xs">{c.destino}</td>
                  <td className="text-right">{fmtKg(c.kgOrigen)}</td><td className="text-right">{fmtKg(c.kgDescarga)}</td><td className="text-right">{fmtKg(c.kgAplicados)}</td>
                  <td className="text-right">{fmtKg(Math.round(c.pendiente * 1000))}</td>
                  {/* FB-425: se carga en kg (como el detalle del comprador: «peso aplicado»); se guarda en t */}
                  <td className="text-right">{tns[c.id] !== undefined && <>
                    <input value={tns[c.id] === "" ? "" : fmtKg(Math.round(num(tns[c.id]) * 1000))} onChange={(e) => { const k = Number(e.target.value.replace(/\D/g, "")); elegir({ ...tns, [c.id]: e.target.value.trim() ? String(k / 1000).replace(".", ",") : "" }); }} className="input w-28 !py-1 text-right text-sm" inputMode="numeric" aria-label={`Kg a aplicar de la CTG ${c.ctg}`} />
                    <input type="hidden" name={`ctg__${c.id}`} value={tns[c.id]} />
                  </>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {total > 0 && (
          <p className={`mt-1 text-sm ${total > saldo + 0.0005 ? "text-red-700" : "text-gray-700"}`}>
            Elegidas: <b>{fmtKg(Math.round(total * 1000))} kg ({fmt(total)} t)</b> · kg origen {fmtKg(Math.round(kgDe("ORIGEN")))} · descarga {fmtKg(Math.round(kgDe("DESCARGA")))} · aplicados {fmtKg(Math.round(kgDe("APLICADOS")))}
            {total > saldo + 0.0005 ? ` · pasan el saldo del contrato (${fmt(saldo)} t)` : ". Si dejás vacías las «Toneladas liquidadas», se usa la suma."}
          </p>
        )}
      </div>
      {/* FB-280 / FB-424: lo que liquida por el cereal, como el papel del comprador (es el ingreso de la cosecha) */}
      {(() => {
        const tn = num(totalTn) || total, p = num(precio), fa = num(factor), fl = num(flete), cot = num(cotEscrita) || cotDia || 0;
        const op = p - fa - fl, bruto = tn * op * (moneda === "USD" ? cot : 1), iva = (bruto * num(ivaPct)) / 100, neto = bruto + iva - num(deduc);
        const $ = (x: number) => x.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const m = moneda === "USD" ? "US$" : "$";
        return (
          <div className="space-y-2 rounded-md bg-gray-50 p-2">
            <div className="flex flex-wrap items-end gap-2">
              <label className="block"><span className="etiqueta">Toneladas liquidadas</span><input name="toneladas" value={totalTn} onChange={(e) => setTotalTn(e.target.value)} inputMode="decimal" className="input w-32 text-right" placeholder={total ? fmt(total) : "las CTG"} /></label>
              <label className="block"><span className="etiqueta">Precio por t</span><input name="precioTn" value={precio} onChange={(e) => setPrecio(e.target.value)} inputMode="decimal" className="input w-32 text-right" /></label>
              <label className="block"><span className="etiqueta">Moneda</span><select name="monedaPrecio" value={moneda} onChange={(e) => setMoneda(e.target.value)} className="input w-auto"><option value="USD">US$</option><option value="ARS">$</option></select></label>
              <label className="block"><span className="etiqueta">− Factor por t</span><input name="factorTn" value={factor} onChange={(e) => setFactor(e.target.value)} inputMode="decimal" className="input w-28 text-right" placeholder="0" /></label>
              <label className="block"><span className="etiqueta">− Flete por t</span><input name="fleteTn" value={flete} onChange={(e) => setFlete(e.target.value)} inputMode="decimal" className="input w-28 text-right" placeholder="0" /></label>
              <label className="block"><span className="etiqueta">Dólar (tasa de cambio)</span><input name="cotizacion" value={cotEscrita} onChange={(e) => setCotEscrita(e.target.value)} inputMode="decimal" className="input w-32 text-right" placeholder={cotDia ? String(cotDia).replace(".", ",") : "cargalo"} /></label>
              <label className="block"><span className="etiqueta">IVA %</span><input name="ivaPct" value={ivaPct} onChange={(e) => setIvaPct(e.target.value)} inputMode="decimal" className="input w-20 text-right" /></label>
              <label className="block"><span className="etiqueta">− Deducciones $</span><input name="deducciones" value={deduc} onChange={(e) => setDeduc(e.target.value)} inputMode="decimal" className="input w-32 text-right" placeholder="0" /></label>
              <label className="block"><span className="etiqueta">Detalle de las deducciones</span><input name="detalleDeducciones" className="input w-56" placeholder="Ej. sellado y derecho de registro" /></label>
            </div>
            <p className="text-xs text-gray-600">
              {precioFijado ? <>Precio de las fijaciones del contrato: {precioFijado.detalle}. </> : "El contrato no tiene fijaciones: cargá el precio. "}
              {dolar ? <>Dólar divisa {dolar.compra ? "comprador" : "vendedor"} del {dolar.fecha.split("-").reverse().join("/")}: {String(cotDia).replace(".", ",")} (si el papel dice otra tasa, escribila).</> : "No hay dólar divisa cargado a esa fecha: escribilo."}
            </p>
            {p > 0 && tn > 0 && (
              <p className="text-sm">Precio de la operación <b>{m} {$(op)}</b> × {fmt(tn)} t = bruto <b>$ {$(bruto)}</b> + IVA $ {$(iva)} − deducciones $ {$(num(deduc))} = <b>neto a pagar $ {$(neto)}</b></p>
            )}
          </div>
        );
      })()}
      {/* FB-424: servicios que el comprador cobra por las CTG elegidas (por la CTG entera; se cargan en cada egreso) */}
      {ctgs.some((c) => tns[c.id] !== undefined) && (
        <div className="rounded-md border border-gray-200 p-2 text-sm">
          <p className="mb-1 font-semibold">Servicios del comprador de las CTG elegidas (por la CTG entera)</p>
          {ctgs.filter((c) => tns[c.id] !== undefined).map((c) => (
            <div key={c.id} className="mb-1"><span className="text-xs text-gray-600">CTG {c.ctg}:</span>{" "}
              {c.servicios.length ? c.servicios.map((x) => `${x.nombre} ${x.moneda === "USD" ? "US$" : "$"} ${x.importe.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`).join(" · ") : <span className="text-amber-700">sin servicios cargados (se cargan en el egreso)</span>}
            </div>
          ))}
          {(() => { const t = (m: string) => ctgs.filter((c) => tns[c.id] !== undefined).flatMap((c) => c.servicios).filter((x) => x.moneda === m).reduce((a, x) => a + x.importe, 0); return <p className="mt-1 font-medium">Total: {[t("USD") ? `US$ ${t("USD").toLocaleString("es-AR", { minimumFractionDigits: 2 })}` : null, t("ARS") ? `$ ${t("ARS").toLocaleString("es-AR", { minimumFractionDigits: 2 })}` : null].filter(Boolean).join(" + ") || "—"}</p>; })()}
        </div>
      )}
      <details className="rounded-md border border-gray-200 p-2">
      <summary className="cursor-pointer text-sm font-semibold">Otros gastos de la liquidación (que no son de una CTG)</summary>
      <table className="tabla text-sm">
        <thead><tr><th>Gasto</th><th>Sobre qué kg</th><th className="text-right">Kg</th><th className="text-right">Tarifa por t</th><th className="text-right">Importe</th><th>Moneda</th><th>Detalle</th></tr></thead>
        <tbody>{conceptos.map(([k, t]) => {
          const v = g(k);
          return (
            <tr key={k}>
              <td>{t}</td>
              <td><select value={v.base} onChange={(e) => cambiar(k, { base: e.target.value as Base })} className="input w-auto !py-1 text-sm" aria-label={`Base de ${t}`}>{BASES.map(([b, n]) => <option key={b} value={b}>{n}</option>)}</select></td>
              <td className="text-right">{v.base && <input value={v.kg} onChange={(e) => cambiar(k, { kg: e.target.value })} readOnly={v.base !== "MANO"} className={`input w-28 !py-1 text-right text-sm ${v.base !== "MANO" ? "bg-gray-50" : ""}`} inputMode="decimal" aria-label={`Kg de ${t}`} />}</td>
              <td className="text-right">{v.base && <input value={v.tarifa} onChange={(e) => cambiar(k, { tarifa: e.target.value })} className="input w-28 !py-1 text-right text-sm" inputMode="decimal" aria-label={`Tarifa de ${t}`} />}</td>
              <td className="text-right"><input name={`gasto__${k}`} value={v.importe} onChange={(e) => cambiar(k, { importe: e.target.value })} inputMode="decimal" className="input w-40 text-right" placeholder="0" /></td>
              <td><select name={`moneda__${k}`} className="input w-auto"><option value="ARS">Pesos</option><option value="USD">Dólares</option></select></td>
              <td><input name={`detalle__${k}`} value={v.detalle} onChange={(e) => cambiar(k, { detalle: e.target.value })} className="input" /></td>
            </tr>
          );
        })}</tbody>
      </table>
      <p className="text-xs text-gray-500">En cada gasto podés elegir sobre qué kg se cobra (los de las CTG tildadas, o tipearlos con «Kg a mano») y la tarifa por tonelada: el importe se calcula solo (se puede cambiar).</p>
      </details>
      <button className="btn-primario">Guardar liquidación</button>
    </div>
  );
}
