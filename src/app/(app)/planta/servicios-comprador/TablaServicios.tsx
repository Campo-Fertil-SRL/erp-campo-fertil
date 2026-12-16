"use client";
// FB-430: servicios de los compradores: se tildan y se les asigna el N° de factura, su fecha y el dólar (o se les quita).
import Link from "next/link";
import { useState } from "react";

export type FilaServicio = { id: number; egresoId: number; egreso: string; fecha: string; ctg: string; comprador: string; cereal: string; servicio: string; detalle: string; importe: number; moneda: string; factura: string; cotizacion: number | null; fechaFactura: string };
const $ = (v: number) => v.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (t: string) => { const x = Number(t.trim().replace(/\./g, "").replace(",", ".")); return Number.isFinite(x) ? x : 0; };

export function TablaServicios({ filas, accion, volver, dolar, hoy, puede }: { filas: FilaServicio[]; accion: (f: FormData) => void; volver: string; dolar: number | null; hoy: string; puede: boolean }) {
  const [sel, setSel] = useState<Record<number, boolean>>({});
  const [cot, setCot] = useState("");
  const elegidas = filas.filter((f) => sel[f.id]);
  const tot = (xs: FilaServicio[], m: string) => xs.filter((f) => f.moneda === m).reduce((a, f) => a + f.importe, 0);
  const usd = tot(elegidas, "USD"), ars = tot(elegidas, "ARS"), c = num(cot) || dolar || 0;
  return (
    <form action={accion} className="space-y-3">
      <input type="hidden" name="volver" value={volver} />
      {puede && (
        <div className="tarjeta flex flex-wrap items-end gap-2 p-3 text-sm">
          <span className="w-full font-medium">A los tildados ({elegidas.length}{elegidas.length ? `: ${[usd ? `US$ ${$(usd)}` : null, ars ? `$ ${$(ars)}` : null].filter(Boolean).join(" + ")}` : ""})</span>
          <label className="block"><span className="etiqueta">N° de factura</span><input name="factura" className="input w-44" placeholder="Ej. 555000022850" /></label>
          <label className="block"><span className="etiqueta">Fecha de la factura</span><input type="date" name="fecha" defaultValue={hoy} className="input w-auto" /></label>
          <label className="block"><span className="etiqueta">Dólar (para pasar a pesos)</span><input name="cotizacion" value={cot} onChange={(e) => setCot(e.target.value)} className="input w-36 text-right" inputMode="decimal" placeholder={dolar ? String(dolar).replace(".", ",") : ""} /></label>
          <button className="btn-primario" disabled={!elegidas.length}>Asignar factura</button>
          <button className="btn-secundario" name="quitar" value="1" disabled={!elegidas.length} onClick={(e) => { if (!confirm("¿Quitar la factura de los servicios tildados?")) e.preventDefault(); }}>Quitar factura</button>
          {elegidas.length > 0 && usd > 0 && <span className="pb-2 text-gray-600">En pesos: <b>$ {$(usd * c + ars)}</b>{!num(cot) && dolar ? " (con el dólar propuesto)" : ""}</span>}
          <p className="w-full text-xs text-gray-500">El dólar propuesto es el divisa vendedor del Banco Nación más reciente; escribí el de la factura. Los importes en US$ pasan a pesos con ese dólar.</p>
        </div>
      )}
      <div className="tarjeta overflow-x-auto p-0">
        <table className="tabla text-sm">
          <thead><tr>{puede && <th><input type="checkbox" aria-label="Tildar todos" checked={filas.length > 0 && elegidas.length === filas.length} onChange={(e) => setSel(Object.fromEntries(filas.map((f) => [f.id, e.target.checked])))} /></th>}<th>Fecha</th><th>Egreso · CTG</th><th>Comprador</th><th>Servicio</th><th>Cálculo</th><th className="text-right">Importe</th><th>Factura</th><th className="text-right">Dólar</th><th className="text-right">En pesos</th></tr></thead>
          <tbody>{filas.map((f) => (
            <tr key={f.id} className={sel[f.id] ? "bg-marca-50" : ""}>
              {puede && <td><input type="checkbox" name="sel" value={f.id} checked={!!sel[f.id]} onChange={(e) => setSel({ ...sel, [f.id]: e.target.checked })} aria-label={`Tildar ${f.servicio} de la CTG ${f.ctg}`} /></td>}
              <td className="whitespace-nowrap">{f.fecha}</td>
              <td className="text-xs"><Link className="text-marca-700 hover:underline" href={`/planta/egresos/${f.egresoId}`}>{f.egreso}</Link><span className="block text-gray-500">{f.ctg}</span></td>
              <td className="text-xs">{f.comprador}<span className="block text-gray-500">{f.cereal}</span></td>
              <td>{f.servicio}</td>
              <td className="text-xs text-gray-600">{f.detalle}</td>
              <td className="whitespace-nowrap text-right tabular-nums">{f.moneda === "USD" ? "US$" : "$"} {$(f.importe)}</td>
              <td className="text-xs">{f.factura ? <>{f.factura}{f.fechaFactura && <span className="block text-gray-500">{f.fechaFactura}</span>}</> : <span className="text-amber-700">pendiente</span>}</td>
              <td className="text-right text-xs tabular-nums">{f.moneda === "USD" && f.cotizacion ? $(f.cotizacion) : ""}</td>
              <td className="whitespace-nowrap text-right tabular-nums">{f.moneda === "ARS" ? `$ ${$(f.importe)}` : f.cotizacion ? `$ ${$(f.importe * f.cotizacion)}` : "—"}</td>
            </tr>
          ))}</tbody>
          <tfoot className="font-semibold"><tr><td colSpan={puede ? 6 : 5}>Total ({filas.length})</td><td className="whitespace-nowrap text-right">{[tot(filas, "USD") ? `US$ ${$(tot(filas, "USD"))}` : null, tot(filas, "ARS") ? `$ ${$(tot(filas, "ARS"))}` : null].filter(Boolean).join(" + ") || "—"}</td><td colSpan={2} /><td className="whitespace-nowrap text-right">{filas.every((f) => f.moneda === "ARS" || f.cotizacion) ? `$ ${$(filas.reduce((a, f) => a + (f.moneda === "ARS" ? f.importe : f.importe * (f.cotizacion ?? 0)), 0))}` : ""}</td></tr></tfoot>
        </table>
      </div>
    </form>
  );
}
