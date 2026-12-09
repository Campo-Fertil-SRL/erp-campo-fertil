"use client";
// FB-320: elegir el lote del que sale (o que se cuenta) un artículo en un depósito.
import { SIN_LOTE, nombreLote, type LotesPorArticulo } from "@/lib/agro/lotesTipos";

const fechaCorta = (s: string) => s.split("-").reverse().join("/");

/**
 * Selector de lote para «articulo-deposito». Con un solo lote no hace falta elegir (se usa ese); con varios es
 * obligatorio. Con `nuevo`, además se puede escribir un lote que no está cargado (ajuste por conteo).
 */
export function SelectorLote({ lotes, articuloId, depositoId, name = "lote", nuevo, className = "input", valor }: { lotes: LotesPorArticulo; articuloId: string; depositoId: string; name?: string; nuevo?: boolean; className?: string; valor?: string }) {
  const ls = lotes[`${articuloId}-${depositoId}`] ?? [];
  if (!articuloId || (!nuevo && ls.length <= 1)) {
    return ls.length === 1 && ls[0].lote ? <span className="self-center text-xs text-gray-500">{nombreLote(ls[0].lote)}{ls[0].vencimiento ? ` · vence ${fechaCorta(ls[0].vencimiento)}` : ""}</span> : null;
  }
  return (
    <span className="flex flex-col gap-1">
      <select name={name} className={className} required={!nuevo && ls.length > 1} defaultValue={valor && ls.some((l) => (l.lote || SIN_LOTE) === valor) ? valor : ""} aria-label="Lote">
        <option value="">{ls.length > 1 ? "Elegí el lote…" : nuevo ? "Lote (o escribí uno nuevo)" : "Lote…"}</option>
        {ls.map((l) => <option key={l.lote || SIN_LOTE} value={l.lote || SIN_LOTE}>{nombreLote(l.lote)} · {Number(l.cantidad).toLocaleString("es-AR")}{l.vencimiento ? ` · vence ${fechaCorta(l.vencimiento)}` : ""}</option>)}
      </select>
      {nuevo && <input name={`${name}Nuevo`} placeholder="…o lote nuevo" className={className} />}
    </span>
  );
}
