"use client";
// FB-397: al liquidar, se eligen las CTG pendientes de liquidar que se aplican a este contrato (hasta completarlo; una CTG
// puede quedar repartida entre dos contratos). Las toneladas liquidadas se completan con la suma (se pueden cambiar).
// FB-439/440: factor en %, flete en $ por t, precio elegido entre las fijaciones, dólar del día anterior, el cálculo
// renglón por renglón y los servicios de las CTG que el comprador descuenta en la liquidación.
// FB-405: cada CTG muestra los kg de origen, de descarga y aplicados. FB-406: cada gasto (servicio) se puede calcular
// sobre los kg de origen, de descarga o aplicados de las CTG elegidas (o kg tipeados) × la tarifa por tonelada.
import { useState } from "react";
import "./CalculoLiquidacion.css";

export interface CtgPendiente {
  id: number; numero: string; fecha: string; ctg: string; comprador: string; destino: string; pendiente: number; tnEgreso: number;
  kgOrigen: number; kgDescarga: number | null; kgAplicados: number | null; mismoComprador: boolean; sinComprador: boolean; aplicadaA: string[]; legadoAqui: number;
  /** FB-424: servicios que cobra el comprador por la CTG entera (se cargan en el egreso) */
  servicios: { id: number; concepto: string; nombre: string; importe: number; moneda: string; detalle: string }[];
}
/** FB-425: precio fijado del contrato (promedio de las fijaciones) y dólar divisa (comprador / vendedor) por día */
export type Dolar = { fecha: string; compra: number | null; venta: number | null };
const fmt = (n: number, d = 3) => n.toLocaleString("es-AR", { maximumFractionDigits: d });
const fmtKg = (n: number | null) => (n === null ? "—" : n.toLocaleString("es-AR", { maximumFractionDigits: 0 }));
const num = (t: string) => Number(t.replace(/\./g, "").replace(",", ".")) || 0;
type Base = "" | "ORIGEN" | "DESCARGA" | "APLICADOS" | "MANO";
const BASES: [Base, string][] = [["", "Importe directo"], ["ORIGEN", "Kg de origen"], ["DESCARGA", "Kg de descarga"], ["APLICADOS", "Kg aplicados"], ["MANO", "Kg a mano"]];
type Gasto = { base: Base; kg: string; tarifa: string; importe: string; detalle: string };

/** FB-440: fijaciones del contrato (para elegir el precio de la liquidación) */
export type Fijacion = { id: number; fecha: string; toneladas: number; precio: number; moneda: string };

/** FB-443: lo de la última liquidación de este comprador (para no volver a escribir las condiciones) */
/** FB-460: una liquidación cargada que se abre para modificarla */
export interface InicialLiquidacion {
  fecha: string; numero: string; observaciones: string; tns: Record<number, string>; totalTn: string | null; precio: string; moneda: string; cotizacion: string;
  comisionPct: string; paritariaTn: string; factorPct: string; fleteTn: string; ivaPct: string; deducciones: string; detalleDeducciones: string; ajuste: string;
  /** FB-463: las deducciones una por una */
  deduccionesItems: { concepto: string; importe: string; ivaPct?: string }[];
  servicios: number[]; gastos: Record<string, { importe: string; moneda: string; detalle: string }>;
}

export type Condiciones = { comisionPct: string; paritariaTn: string; factorPct: string; fleteTn: string; ivaPct: string; desde: string };

export function FormLiquidacion({ ctgs, saldo: saldoBase, hoy, conceptos, precioFijado, fijaciones = [], dolares, condiciones = null, inicial = null }: { ctgs: CtgPendiente[]; saldo: number; hoy: string; conceptos: readonly (readonly [string, string])[]; precioFijado: { precio: number; moneda: string; detalle: string } | null; fijaciones?: Fijacion[]; dolares: Dolar[]; condiciones?: Condiciones | null; inicial?: InicialLiquidacion | null }) {
  const [tns, setTns] = useState<Record<number, string>>(inicial?.tns ?? {});
  // FB-440: las toneladas liquidadas salen de lo aplicado de las CTG elegidas (se pueden cambiar a mano)
  const [totalTn, setTotalTn] = useState<string | null>(inicial?.totalTn ?? null);
  // FB-440: el precio se elige entre las fijaciones del contrato (o «otro precio»)
  // FB-462: solo las fijaciones con toneladas pendientes; al modificar, la del precio de la liquidación (si está)
  const [fij, setFij] = useState(inicial ? String(fijaciones.find((f) => num(inicial.precio) === f.precio && f.moneda === inicial.moneda)?.id ?? "otro") : fijaciones.length ? String(fijaciones[0].id) : "otro");
  const [srvSel, setSrvSel] = useState<Set<number>>(new Set(inicial?.servicios ?? []));
  // FB-425: precio (de las fijaciones), dólar del día de la liquidación (comprador; si no hay, vendedor) y el cálculo del papel
  const [fecha, setFecha] = useState(inicial?.fecha ?? hoy);
  const f0 = fijaciones[0];
  const [precio, setPrecio] = useState(inicial ? inicial.precio : f0 ? String(f0.precio).replace(".", ",") : precioFijado ? String(precioFijado.precio).replace(".", ",") : "");
  const [moneda, setMoneda] = useState(inicial ? inicial.moneda : (f0?.moneda ?? precioFijado?.moneda) === "ARS" ? "ARS" : "USD");
  const [cotEscrita, setCotEscrita] = useState(inicial?.cotizacion ?? "");
  const ini = inicial ?? condiciones; // FB-460: al modificar, lo de la liquidación; si no, lo de la última del comprador
  // FB-463: varias deducciones (sellado, derecho de registro, retenciones…), cada una con su importe
  // FB-464: cada una puede llevar IVA (10,5 o 21 %): se descuenta el importe + su IVA
  const [deds, setDeds] = useState<{ concepto: string; importe: string; ivaPct?: string }[]>(() => inicial?.deduccionesItems?.length ? inicial.deduccionesItems : inicial?.deducciones ? [{ concepto: inicial.detalleDeducciones, importe: inicial.deducciones }] : [{ concepto: "", importe: "" }]);
  const ivaDed = (z: { importe: string; ivaPct?: string }) => Math.round(num(z.importe) * num(z.ivaPct ?? "")) / 100;
  const deduc = deds.reduce((a, z) => a + num(z.importe) + ivaDed(z), 0);
  const [factor, setFactor] = useState(ini?.factorPct ?? ""), [flete, setFlete] = useState(ini?.fleteTn ?? ""), [ivaPct, setIvaPct] = useState(inicial ? inicial.ivaPct : condiciones?.ivaPct || "10,5"), [ajuste, setAjuste] = useState(inicial?.ajuste ?? ""); // FB-459: ajuste por redondeo (±)
  // FB-446: comisión en % del precio de lo que se liquida y paritaria por t liquidada
  const [comPct, setComPct] = useState(ini?.comisionPct ?? ""), [parTn, setParTn] = useState(ini?.paritariaTn ?? "");
  // FB-440: el dólar del día anterior a la liquidación (o el último antes)
  const dolar = [...dolares].filter((d) => d.fecha < fecha).sort((a, b) => b.fecha.localeCompare(a.fecha)).find((d) => d.compra ?? d.venta);
  const cotDia = dolar ? (dolar.compra ?? dolar.venta)! : null;
  const [todas, setTodas] = useState(!!inicial && ctgs.some((c) => inicial.tns[c.id] !== undefined && !c.mismoComprador && !c.sinComprador));
  const [gastos, setGastos] = useState<Record<string, Gasto>>(Object.fromEntries(Object.entries(inicial?.gastos ?? {}).map(([k, g]) => [k, { base: "", kg: "", tarifa: "", importe: g.importe, detalle: g.detalle }])));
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
  // FB-440: servicios tildados para descontar en la liquidación: la parte de la CTG que va a este contrato
  const serviciosElegidos = (cot: number) => ctgs.filter((c) => tns[c.id] !== undefined).flatMap((c) => {
    const parte = c.tnEgreso > 0 ? Math.min(1, num(tns[c.id]) / c.tnEgreso) : 1;
    return c.servicios.filter((x) => !x.detalle && srvSel.has(x.id) && !(x.concepto === "PARITARIA" && num(parTn) > 0)).map((x) => {
      const importe = Math.round(x.importe * parte * 100) / 100;
      return { id: x.id, nombre: x.nombre, ctg: c.ctg, moneda: x.moneda, importe, ars: x.moneda === "USD" ? Math.round(importe * cot * 100) / 100 : importe };
    });
  });
  const g = (k: string): Gasto => gastos[k] ?? { base: "", kg: "", tarifa: "", importe: "", detalle: "" };
  const cambiar = (k: string, cambio: Partial<Gasto>) => setGastos((x) => ({ ...x, [k]: "importe" in cambio || "detalle" in cambio ? { ...g(k), ...cambio } : calcular({ ...g(k), ...cambio }, tns) }));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block"><span className="etiqueta">Fecha</span><input type="date" name="fecha" value={fecha} onChange={(e) => setFecha(e.target.value)} className="input" required /></label>
        <label className="block"><span className="etiqueta">N° de liquidación</span><input name="numero" defaultValue={inicial?.numero} className="input w-48" /></label>
        <label className="block flex-1"><span className="etiqueta">Observaciones</span><input name="observaciones" defaultValue={inicial?.observaciones} className="input" /></label>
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
            {total > saldo + 0.0005 ? ` · pasan el saldo del contrato (${fmt(saldo)} t)` : ". Las «Toneladas liquidadas» se completan con esta suma."}
          </p>
        )}
      </div>
      {/* FB-280 / FB-424: lo que liquida por el cereal, como el papel del comprador (es el ingreso de la cosecha) */}
      {(() => {
        // FB-439: factor en % del precio (90 = se paga el 90 %), flete en pesos por t
        // FB-457: precio − comisión − paritaria = subtotal; subtotal − factor − flete = total de la operación;
        // × toneladas + IVA = importe bruto; − deducciones = total a cobrar
        const tn = totalTn === null ? total : num(totalTn), p = num(precio), cp = num(comPct), dc = cp > 0 ? Math.round(p * cp * 100) / 10000 : 0, par = num(parTn);
        const sub = p - dc - par, f = num(factor), fa = f > 0 ? (sub * (100 - f)) / 100 : 0, fl = num(flete), cot = num(cotEscrita) || cotDia || 0;
        const k = moneda === "USD" ? cot : 1, op = (sub - fa) * k - fl, bruto = Math.round(tn * op * 100) / 100, iva = Math.round(bruto * num(ivaPct)) / 100;
        const srvs = serviciosElegidos(cot), srvArs = srvs.reduce((a, z) => a + z.ars, 0), aj = /^\s*[-−]/.test(ajuste) ? -num(ajuste.replace(/^\s*[-−]/, "")) : num(ajuste), neto = bruto + iva - deduc - srvArs + aj;
        const $ = (x: number) => x.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const m = moneda === "USD" ? "US$" : "$";
        return (
          <div className="space-y-2 rounded-md bg-gray-50 p-2">
            <div className="flex flex-wrap items-end gap-2">
              <label className="block"><span className="etiqueta">Toneladas liquidadas{totalTn !== null && total > 0 && <button type="button" className="ml-1 text-marca-700 underline" onClick={() => setTotalTn(null)}>usar las CTG</button>}</span><input name="toneladas" value={totalTn ?? (total ? fmt(total) : "")} onChange={(e) => setTotalTn(e.target.value)} inputMode="decimal" className={`input w-32 text-right ${totalTn === null ? "bg-gray-50" : ""}`} placeholder="tildá las CTG" /></label>
              {fijaciones.length > 0 && (
                <label className="block"><span className="etiqueta">Precio de la fijación</span>
                  <select value={fij} onChange={(e) => { setFij(e.target.value); const f = fijaciones.find((z) => String(z.id) === e.target.value); if (f) { setPrecio(String(f.precio).replace(".", ",")); setMoneda(f.moneda === "ARS" ? "ARS" : "USD"); } }} className="input w-auto">
                    {fijaciones.map((f) => <option key={f.id} value={f.id}>{f.moneda === "USD" ? "US$" : "$"} {f.precio.toLocaleString("es-AR")} · {fmt(f.toneladas)} t pendientes · {f.fecha}</option>)}
                    <option value="otro">Otro precio</option>
                  </select>
                </label>
              )}
              <label className="block"><span className="etiqueta">Precio por t</span><input name="precioTn" value={precio} onChange={(e) => { setPrecio(e.target.value); setFij("otro"); }} inputMode="decimal" className="input w-32 text-right" /></label>
              <label className="block"><span className="etiqueta">Moneda</span><select name="monedaPrecio" value={moneda} onChange={(e) => { setMoneda(e.target.value); setFij("otro"); }} className="input w-auto"><option value="USD">US$</option><option value="ARS">$</option></select></label>
              <label className="block"><span className="etiqueta">− Comisión %</span><input name="comisionPct" value={comPct} onChange={(e) => setComPct(e.target.value)} inputMode="decimal" className="input w-20 text-right" placeholder="0" title="Comisión del comprador, en % del precio por t (ej. 2)" /></label>
              <label className="block"><span className="etiqueta">− Paritaria {moneda === "USD" ? "US$" : "$"} por t</span><input name="paritariaTn" value={parTn} onChange={(e) => setParTn(e.target.value)} inputMode="decimal" className="input w-24 text-right" placeholder="0" title="Por cada tonelada liquidada (ej. 4)" /></label>
              <label className="block"><span className="etiqueta">Factor %</span><input name="factorPct" value={factor} onChange={(e) => setFactor(e.target.value)} inputMode="decimal" className="input w-24 text-right" placeholder="100" title="90 = se paga el 90 % del precio (descuenta el 10 %)" /></label>
              <label className="block"><span className="etiqueta">− Flete $ por t</span><input name="fleteTn" value={flete} onChange={(e) => setFlete(e.target.value)} inputMode="decimal" className="input w-28 text-right" placeholder="0" /></label>
              <label className="block"><span className="etiqueta">Dólar (tasa de cambio)</span><input name="cotizacion" value={cotEscrita} onChange={(e) => setCotEscrita(e.target.value)} inputMode="decimal" className="input w-32 text-right" placeholder={cotDia ? String(cotDia).replace(".", ",") : "cargalo"} /></label>
              <label className="block"><span className="etiqueta">IVA %</span><input name="ivaPct" value={ivaPct} onChange={(e) => setIvaPct(e.target.value)} inputMode="decimal" className="input w-20 text-right" /></label>
              <label className="block"><span className="etiqueta">± Ajuste por redondeo $</span><input name="ajusteRedondeo" value={ajuste} onChange={(e) => setAjuste(e.target.value)} inputMode="decimal" className="input w-28 text-right" placeholder="0" title="Positivo suma, negativo resta (ej. -0,05)" /></label>
            </div>
            {/* FB-463: deducciones una por una */}
            <div className="deducciones-liquidacion">
              <span className="etiqueta">− Deducciones</span>
              {deds.map((z, i) => (
                <div key={i} className="deducciones-liquidacion__fila">
                  <input name={`ded__${i}__concepto`} value={z.concepto} onChange={(e) => setDeds(deds.map((w, j) => (j === i ? { ...w, concepto: e.target.value } : w)))} list="conceptos-deduccion" className="input deducciones-liquidacion__concepto" placeholder="Concepto (ej. sellado)" />
                  <span className="deducciones-liquidacion__moneda">$</span>
                  <input name={`ded__${i}__importe`} value={z.importe} onChange={(e) => setDeds(deds.map((w, j) => (j === i ? { ...w, importe: e.target.value } : w)))} inputMode="decimal" className="input deducciones-liquidacion__importe" placeholder="0" />
                  <select name={`ded__${i}__iva`} value={z.ivaPct ?? ""} onChange={(e) => setDeds(deds.map((w, j) => (j === i ? { ...w, ivaPct: e.target.value } : w)))} className="input deducciones-liquidacion__iva" aria-label="IVA de la deducción"><option value="">Sin IVA</option><option value="10,5">+ IVA 10,5 %</option><option value="21">+ IVA 21 %</option></select>
                  {deds.length > 1 && <button type="button" className="deducciones-liquidacion__quitar" onClick={() => setDeds(deds.filter((_, j) => j !== i))} aria-label="Quitar esta deducción">×</button>}
                </div>
              ))}
              <button type="button" className="deducciones-liquidacion__agregar" onClick={() => setDeds([...deds, { concepto: "", importe: "" }])}>+ Agregar otra deducción</button>
              <datalist id="conceptos-deduccion">{["Sellado", "Derecho de registro", "Sellado y derecho de registro", "Retención de IVA", "Retención de ganancias", "Retención de ingresos brutos", "Gastos administrativos", "Otros"].map((c) => <option key={c} value={c} />)}</datalist>
            </div>
            <p className="text-xs text-gray-600">
              {precioFijado ? <>Fijaciones del contrato: {precioFijado.detalle}. </> : fijaciones.length ? null : "No hay fijaciones pendientes de liquidar: cargá el precio. "}
              {condiciones && <>Comisión, factor, flete e IVA como la última liquidación de este comprador ({condiciones.desde}). </>}
              {dolar ? <>Dólar divisa {dolar.compra ? "comprador" : "vendedor"} del {dolar.fecha.split("-").reverse().join("/")}: {String(cotDia).replace(".", ",")} (si el papel dice otra tasa, escribila).</> : "No hay dólar divisa cargado a esa fecha: escribilo."}
            </p>
            {p > 0 && tn > 0 && (
              // FB-457: renglón por renglón, como el papel: por tonelada y el total de lo que se liquida
              <table className="calculo-liquidacion">
                <thead><tr><th /><th className="calculo-liquidacion__num">Por t</th><th className="calculo-liquidacion__num">Total ({fmt(tn)} t)</th></tr></thead>
                <tbody>
                  <tr><td>Precio</td><td className="calculo-liquidacion__num">{m} {$(p)}</td><td /></tr>
                  {dc > 0 && <tr><td>− Comisión {$(cp)} %</td><td className="calculo-liquidacion__num">− {m} {$(dc)}</td><td /></tr>}
                  {par > 0 && <tr><td>− Paritaria</td><td className="calculo-liquidacion__num">− {m} {$(par)}</td><td /></tr>}
                  <tr className="calculo-liquidacion__resultado"><td>= Subtotal</td><td className="calculo-liquidacion__num">{m} {$(sub)}</td><td /></tr>
                  {fa > 0 && <tr><td>− Factor {$(f)} % (descuenta {$(100 - f)} % del subtotal)</td><td className="calculo-liquidacion__num">− {m} {fa.toLocaleString("es-AR", { maximumFractionDigits: 4 })}</td><td /></tr>}
                  {moneda === "USD" && <tr><td>× dólar {$(cot)}</td><td className="calculo-liquidacion__num">$ {$((sub - fa) * k)}</td><td /></tr>}
                  {fl > 0 && <tr><td>− Flete</td><td className="calculo-liquidacion__num">− $ {$(fl)}</td><td /></tr>}
                  <tr className="calculo-liquidacion__resultado"><td>= Total de la operación</td><td className="calculo-liquidacion__num">$ {$(op)}</td><td className="calculo-liquidacion__num">$ {$(bruto)}</td></tr>
                  {iva !== 0 && <tr><td>+ IVA {ivaPct} %</td><td /><td className="calculo-liquidacion__num">$ {$(iva)}</td></tr>}
                  <tr className="calculo-liquidacion__resultado"><td>= Importe bruto</td><td /><td className="calculo-liquidacion__num">$ {$(bruto + iva)}</td></tr>
                  {srvs.map((z) => <tr key={z.id}><td>− {z.nombre} (CTG {z.ctg}){z.moneda === "USD" && <> US$ {$(z.importe)} × {$(cot)}</>}</td><td /><td className="calculo-liquidacion__num">− $ {$(z.ars)}</td></tr>)}
                  {deds.filter((z) => num(z.importe) > 0).map((z, i) => <tr key={`ded${i}`}><td>− {z.concepto.trim() || "Deducción"}{ivaDed(z) > 0 && <> (${" "}{$(num(z.importe))} + IVA {z.ivaPct} % ${" "}{$(ivaDed(z))})</>}</td><td /><td className="calculo-liquidacion__num">− $ {$(num(z.importe) + ivaDed(z))}</td></tr>)}
                  {aj !== 0 && <tr><td>{aj > 0 ? "+" : "−"} Ajuste por redondeo</td><td /><td className="calculo-liquidacion__num">{aj > 0 ? "" : "− "}$ {$(Math.abs(aj))}</td></tr>}
                  <tr className="calculo-liquidacion__final"><td>= TOTAL A COBRAR</td><td /><td className={`calculo-liquidacion__num${neto < 0 ? " calculo-liquidacion__num--negativo" : ""}`}>$ {$(neto)}</td></tr>
                </tbody>
              </table>
            )}
          </div>
        );
      })()}
      {/* FB-424: servicios que el comprador cobra por las CTG elegidas (por la CTG entera; se cargan en cada egreso) */}
      {ctgs.some((c) => tns[c.id] !== undefined) && (
        <div className="rounded-md border border-gray-200 p-2 text-sm">
          <p className="mb-1 font-semibold">Servicios del comprador de las CTG elegidas (por la CTG entera)</p>
          <p className="mb-1 text-xs text-gray-600">Tildá los que el comprador <b>descuenta en esta liquidación</b> (no se facturan aparte): se restan del neto, en la parte de la CTG que va a este contrato, y dejan de estar pendientes de facturar.</p>
          {ctgs.filter((c) => tns[c.id] !== undefined).map((c) => (
            <div key={c.id} className="mb-1"><span className="text-xs text-gray-600">CTG {c.ctg}:</span>{" "}
              {c.servicios.length ? c.servicios.map((x) => (
                <label key={x.id} className="mr-3 inline-flex items-center gap-1">
                  {x.detalle ? <span className="text-xs text-gray-500">(factura {x.detalle})</span> : x.concepto === "PARITARIA" && num(parTn) > 0 ? <span className="text-xs text-gray-500">(va en «Paritaria por t»)</span> : <input type="checkbox" name={`srvliq__${x.id}`} value="1" checked={srvSel.has(x.id)} onChange={(e) => { const n = new Set(srvSel); if (e.target.checked) n.add(x.id); else n.delete(x.id); setSrvSel(n); }} />}
                  {x.nombre} {x.moneda === "USD" ? "US$" : "$"} {x.importe.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </label>
              )) : <span className="text-amber-700">sin servicios cargados (se cargan en el egreso)</span>}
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
              <td><select name={`moneda__${k}`} defaultValue={inicial?.gastos[k]?.moneda ?? "ARS"} className="input w-auto"><option value="ARS">Pesos</option><option value="USD">Dólares</option></select></td>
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
