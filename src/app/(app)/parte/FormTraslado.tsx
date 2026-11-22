"use client";
import { useActionState, useState } from "react";
import { CATEGORIAS_HACIENDA } from "@/lib/agro/haciendaCategorias";
import { avisarTrasladoAccion, type EstadoParte } from "./acciones";
import { Contador } from "./FormParte";

/** FB-247: el encargado avisa que llevó animales a otro campo (oculto hasta habilitarlo). */
export function FormTraslado({ campoId, fecha, destinos }: { campoId: number; fecha: string; destinos: { id: number; nombre: string }[] }) {
  const [estado, enviar, pend] = useActionState<EstadoParte, FormData>(avisarTrasladoAccion, undefined);
  const [abierto, setAbierto] = useState(false);
  const [n, setN] = useState<Record<string, number>>({});
  if (estado?.ok) return <div className="tarjeta p-4 text-center text-xl font-bold text-green-800">🚚 ✅ AVISADO</div>;
  return (
    <div className="rounded-2xl border-2 border-dashed border-orange-300 bg-white">
      {!abierto ? (
        <button type="button" onClick={() => setAbierto(true)} className="flex w-full items-center gap-3 p-4 text-left"><span className="text-5xl" aria-hidden>🚚</span><span className="text-xl font-bold">LLEVÉ ANIMALES A OTRO CAMPO</span></button>
      ) : (
        <form action={enviar} className="space-y-2 p-3">
          <input type="hidden" name="campoId" value={campoId} />
          <input type="hidden" name="fecha" value={fecha} />
          {estado?.error && <p className="rounded-xl bg-red-50 p-2 text-center font-semibold text-red-800">⚠️ {estado.error}</p>}
          <label className="block text-lg font-bold">🚚 ¿A QUÉ CAMPO?
            <select name="campoDestinoId" required className="input mt-1 h-14 text-xl"><option value="">…</option>{destinos.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}</select>
          </label>
          {CATEGORIAS_HACIENDA.map((c) => (
            <div key={c} className="flex items-center gap-2">
              <span className="w-28 shrink-0 text-lg font-bold leading-tight">{c}</span>
              <Contador chico nombre={`cant__${c}`} valor={n[c] ?? 0} set={(v) => setN((p) => ({ ...p, [c]: v }))} etiqueta={`llevé ${c.toLowerCase()}`} />
            </div>
          ))}
          <button disabled={pend} className="w-full rounded-2xl bg-orange-600 py-4 text-2xl font-bold text-white disabled:opacity-60">{pend ? "⏳" : "🚚 AVISAR"}</button>
          <button type="button" onClick={() => setAbierto(false)} className="w-full rounded-xl border-2 border-gray-300 py-2 text-lg font-bold">❌ CANCELAR</button>
        </form>
      )}
    </div>
  );
}
