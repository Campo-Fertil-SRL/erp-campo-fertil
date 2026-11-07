"use client";
import { useActionState, useEffect, useState } from "react";
import { moverLotesAccion } from "./acciones";

type Lote = { id: number; nombre: string; campo: string; superficie: string | null; usos: number; nota: string | null };

/** Tildar lotes y pasarlos todos juntos a otro campo (FB-162). */
export function FormMover({ lotes, campos }: { lotes: Lote[]; campos: { id: number; nombre: string }[] }) {
  const [estado, enviar, pendiente] = useActionState(moverLotesAccion, undefined);
  const [sel, setSel] = useState<Set<number>>(new Set());
  useEffect(() => { if (estado?.ok) setSel(new Set()); }, [estado]);
  const todos = lotes.length > 0 && lotes.every((l) => sel.has(l.id));
  return (
    <form action={enviar} onSubmit={(e) => { if (!confirm(`¿Pasar ${sel.size} lote(s) al campo elegido? Sus cultivos, labores, ganadería y viajes van con el lote.`)) e.preventDefault(); }}>
      <div className="tarjeta mb-3 flex flex-wrap items-end gap-3 p-4">
        <label className="block"><span className="etiqueta">Pasar los {sel.size} lote(s) tildados al campo</span>
          <select name="campoId" required className="input w-72" defaultValue=""><option value="">Elegí el campo…</option>{campos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
        </label>
        <button className="btn-primario" disabled={pendiente || !sel.size}>{pendiente ? "Guardando…" : "Pasar al campo"}</button>
        {estado?.mensaje && <p className={`text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`}>{estado.mensaje}</p>}
      </div>
      <div className="tarjeta max-h-[65vh] overflow-auto p-0">
        <table className="tabla text-sm">
          <thead className="sticky top-0 z-10"><tr className="[&>th]:!bg-marca-50">
            <th><input type="checkbox" className="h-4 w-4 accent-marca-600" checked={todos} onChange={(e) => setSel(e.target.checked ? new Set(lotes.map((l) => l.id)) : new Set())} aria-label="Tildar todos" /></th>
            <th>Lote</th><th>Campo actual</th><th className="text-right">Ha</th><th className="text-right">Cultivos / ganadería</th><th>Observaciones</th>
          </tr></thead>
          <tbody>
            {lotes.map((l) => (
              <tr key={l.id} className={sel.has(l.id) ? "bg-marca-50/60" : ""}>
                <td><input type="checkbox" name="lotes" value={l.id} className="h-4 w-4 accent-marca-600" checked={sel.has(l.id)} onChange={(e) => setSel((s) => { const n = new Set(s); if (e.target.checked) n.add(l.id); else n.delete(l.id); return n; })} /></td>
                <td className="font-medium"><a className="text-marca-700 hover:underline" href={`/lotes/${l.id}`}>{l.nombre}</a></td>
                <td>{l.campo}</td>
                <td className="text-right">{l.superficie ? Number(l.superficie).toLocaleString("es-AR") : "—"}</td>
                <td className="text-right">{l.usos || "—"}</td>
                <td className="text-xs text-gray-600">{l.nota ?? ""}</td>
              </tr>
            ))}
            {!lotes.length && <tr><td colSpan={6} className="text-gray-500">No hay lotes con ese filtro.</td></tr>}
          </tbody>
        </table>
      </div>
    </form>
  );
}
