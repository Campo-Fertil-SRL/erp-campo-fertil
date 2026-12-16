"use client";
// FB-379: carga masiva de las cargas del resumen del proveedor (PDF): revisar renglón por renglón y registrar.
import { useActionState, useEffect, useState } from "react";
import type { FilaCarga } from "@/lib/flota/importarCargas";
import { confirmarCargasAccion, revisarCargasAccion } from "./acciones";

type Op = { valor: string; etiqueta: string };
const numAR = (t: string) => Number(t.replace(/\./g, "").replace(",", ".")) || 0;
const precioNum = (t: string) => Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t) || 0;
const pesos = (v: number) => `$ ${v.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmt = (t: string) => t.split("-").reverse().join("/");

export function ImportarCargas({ acopioId, proveedores, equipos, cisternas, litrosAcopio = 0, creditos = {}, proveedorAcopio = "" }: { acopioId: number; proveedores: Op[]; equipos: Op[]; cisternas: Op[]; litrosAcopio?: number; creditos?: Record<string, number>; proveedorAcopio?: string }) {
  const [rev, revisar, revisando] = useActionState(revisarCargasAccion.bind(null, acopioId), undefined);
  const [conf, confirmar, confirmando] = useActionState(confirmarCargasAccion.bind(null, acopioId), undefined);
  const [filas, setFilas] = useState<FilaCarga[]>([]);
  const [canje, setCanje] = useState(true);
  const [prov, setProv] = useState(proveedorAcopio); // FB-431: el del acopio
  // FB-391: cargar solo un rango de fechas (los renglones de afuera no se registran ni se muestran)
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const enRango = (f: FilaCarga) => (!desde || f.fecha >= desde) && (!hasta || f.fecha <= hasta);
  const visibles = filas.filter(enRango);
  // Al registrar, quedan en la lista los renglones de las otras fechas (para cargarlos después)
  useEffect(() => { if (conf?.resultado) setFilas((fs) => fs.filter((f) => !((!desde || f.fecha >= desde) && (!hasta || f.fecha <= hasta)))); }, [conf]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (rev?.filas) setFilas(rev.filas); }, [rev]);

  const cambiar = (n: number, k: keyof FilaCarga, v: string) => setFilas((fs) => fs.map((f) => (f.n === n ? { ...f, [k]: v } : f)));
  const activas = visibles.filter((f) => f.destino !== "SALTEAR");
  const litros = activas.filter((f) => f.destino !== "GASTO").reduce((t, f) => t + Number(f.cantidad.replace(/\./g, "").replace(",", ".")), 0);
  return (
    <details className="tarjeta mb-5 p-4" open={filas.length > 0 || !!conf?.resultado}>
      <summary className="cursor-pointer font-semibold">Cargar de forma masiva las cargas del proveedor (PDF)</summary>
      <form action={revisar} className="mt-3 flex flex-wrap items-end gap-2 text-sm">
        <label className="block"><span className="etiqueta">Resumen de cargas (PDF)</span><input type="file" name="archivo" accept=".pdf" required className="input" /></label>
        <button className="btn-secundario" disabled={revisando}>{revisando ? "Leyendo…" : "Revisar"}</button>
        <span className="pb-2 text-xs text-gray-500">Cada renglón sale de este acopio al precio del remito: al equipo del dominio, a una cisterna o a «otro». Lo que no es combustible (urea, agua) va como gasto del equipo.</span>
      </form>
      {rev?.error && <p className="mt-2 text-sm text-red-700">{rev.error}</p>}
      {conf?.error && <p className="mt-2 text-sm text-red-700">{conf.error}</p>}
      {conf?.resultado && <p className="mt-2 text-sm text-green-800">{conf.resultado}</p>}
      {filas.length > 0 && (
        <form action={confirmar} className="mt-3">
          <input type="hidden" name="filas" value={JSON.stringify(visibles)} />
          <div className="mb-2 flex flex-wrap items-end gap-3 text-sm">
            <label className="flex items-center gap-2 pb-2"><input type="checkbox" name="porCanje" value="1" checked={canje} onChange={(e) => setCanje(e.target.checked)} /> A cuenta del canje de cereal</label>
            <label className="block"><span className="etiqueta">Proveedor{canje ? " *" : ""}</span><select name="proveedorId" className="input" value={prov} onChange={(e) => setProv(e.target.value)}><option value="">—</option>{proveedores.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></label>
            <label className="block"><span className="etiqueta">Desde</span><input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="input w-auto" /></label>
            <label className="block"><span className="etiqueta">Hasta</span><input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className="input w-auto" /></label>
            {(desde || hasta) && <button type="button" className="pb-2 text-xs text-gray-500 underline" onClick={() => { setDesde(""); setHasta(""); }}>Todas las fechas</button>}
            <span className="pb-2">{activas.length} de {filas.length} renglones · {litros.toLocaleString("es-AR")} l de combustible</span>
            {/* FB-393/400: a cuenta del canje, cada canje entra como ingreso estimado (en su fecha) al precio del gasoil común */}
            {canje && prov && (() => {
              const cred = creditos[prov] ?? 0, comb = activas.filter((f) => f.destino !== "GASTO" && precioNum(f.precioLitro) > 0);
              const comun = comb.find((f) => /gas ?oil|diesel/i.test(f.producto) && !/euro|infinia|premium|ultra|power|grado ?3|g3/i.test(f.producto)) ?? comb[0];
              const precio = comun ? precioNum(comun.precioLitro) : 0, lCred = precio ? cred / precio : 0;
              const ok = litros <= litrosAcopio + lCred + 0.5;
              return <span className={`pb-2 text-xs ${ok ? "text-gray-600" : "text-red-700"}`}>Crédito del canje: {pesos(cred)}{precio ? ` ≈ ${Math.floor(lCred).toLocaleString("es-AR")} l a ${pesos(precio)}/l (gasoil común)` : ""} · en el acopio: {Math.round(litrosAcopio).toLocaleString("es-AR")} l{ok ? " · los canjes entran como ingresos estimados en la fecha de cada canje" : " · no alcanza"}</span>;
            })()}
            <button className="btn-primario" disabled={confirmando || !activas.length}>{confirmando ? "Registrando…" : "Registrar"}</button>
          </div>
          <div className="max-h-[32rem] overflow-auto">
            <table className="tabla text-xs">
              <thead><tr><th>Fecha</th><th>Remito</th><th>Producto</th><th className="text-right">Cant.</th><th className="text-right">$/u</th><th>Observación</th><th>Va a</th><th>Detalle</th></tr></thead>
              <tbody>{visibles.map((f) => (
                <tr key={f.n} className={f.destino === "SALTEAR" ? "opacity-50" : ""}>
                  <td className="whitespace-nowrap">{fmt(f.fecha)}</td><td className="whitespace-nowrap">{f.remito}</td><td>{f.producto}</td>
                  <td className="text-right">{f.cantidad}</td>
                  <td className="text-right"><input value={f.precioLitro} onChange={(e) => cambiar(f.n, "precioLitro", e.target.value)} className="input w-24 !py-0.5 text-right text-xs" aria-label="Precio" disabled={!f.esCombustible} /></td>
                  <td className="min-w-48">{f.obs}{f.aviso && <span className="block text-amber-700">{f.aviso}</span>}</td>
                  <td><select value={f.destino} onChange={(e) => cambiar(f.n, "destino", e.target.value)} className="input !py-0.5 text-xs">
                    {f.esCombustible ? <><option value="EQUIPO">Equipo</option><option value="CISTERNA">Cisterna</option><option value="OTRO">Otro</option></> : <option value="GASTO">Insumo (gasto del equipo)</option>}
                    <option value="SALTEAR">No cargar</option>
                  </select></td>
                  <td>
                    {(f.destino === "EQUIPO" || f.destino === "GASTO") && <select value={f.equipoId} onChange={(e) => cambiar(f.n, "equipoId", e.target.value)} className={`input !py-0.5 text-xs ${f.equipoId ? "" : "border-amber-400"}`}><option value="">Elegí…</option>{equipos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>}
                    {f.destino === "CISTERNA" && <select value={f.cisternaId} onChange={(e) => cambiar(f.n, "cisternaId", e.target.value)} className="input !py-0.5 text-xs"><option value="">Elegí…</option>{cisternas.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>}
                    {f.destino === "OTRO" && <input value={f.texto} onChange={(e) => cambiar(f.n, "texto", e.target.value)} className="input !py-0.5 text-xs" />}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </form>
      )}
    </details>
  );
}
