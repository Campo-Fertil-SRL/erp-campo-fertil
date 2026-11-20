"use client";
import { useActionState, useState } from "react";
import { mandarParteAccion, type EstadoParte } from "./acciones";

const FILAS = [
  { k: "nacidos", dibujo: "🐮", marca: "🍼", texto: "NACIERON", color: "border-green-300 bg-green-50" },
  { k: "muertos", dibujo: "🐮", marca: "💀", texto: "MURIERON", color: "border-gray-400 bg-gray-100" },
  { k: "enfermos", dibujo: "🐮", marca: "🤒", texto: "ENFERMOS", color: "border-amber-300 bg-amber-50" },
  { k: "faltantes", dibujo: "🐮", marca: "❓", texto: "FALTAN", color: "border-red-300 bg-red-50" },
] as const;

/**
 * FB-239: parte de hacienda para gente que casi no lee: un dibujo y una palabra por renglón, botones grandes de − y +,
 * y un botón verde enorme para mandar. Con todo en 0 es «todo bien».
 */
export function FormParte({ campoId, fecha, inicial }: { campoId: number; fecha: string; inicial: { nacidos: number; muertos: number; enfermos: number; faltantes: number; observaciones?: string } }) {
  const [estado, enviar, pend] = useActionState<EstadoParte, FormData>(mandarParteAccion, undefined);
  const [n, setN] = useState<Record<string, number>>({ nacidos: inicial.nacidos ?? 0, muertos: inicial.muertos ?? 0, enfermos: inicial.enfermos ?? 0, faltantes: inicial.faltantes ?? 0 });
  const [nota, setNota] = useState(inicial.observaciones ?? "");
  const cambiar = (k: string, d: number) => setN((p) => ({ ...p, [k]: Math.max(0, Math.min(9999, (p[k] ?? 0) + d)) }));
  const todoBien = Object.values(n).every((x) => x === 0);
  if (estado?.ok) {
    return (
      <div className="tarjeta space-y-4 p-6 text-center">
        <div className="text-8xl" aria-hidden>✅</div>
        <p className="text-3xl font-bold text-green-800">LISTO</p>
        <p className="text-lg">¡Gracias!</p>
        <a href={`/parte?campo=${campoId}&fecha=${fecha}`} className="btn-secundario inline-block !px-6 !py-3 text-lg">✏️ Corregir</a>
      </div>
    );
  }
  return (
    <form action={enviar} className="space-y-3">
      <input type="hidden" name="campoId" value={campoId} />
      <input type="hidden" name="fecha" value={fecha} />
      {estado?.error && <div className="rounded-xl border-2 border-red-300 bg-red-50 p-4 text-center text-lg font-semibold text-red-800">⚠️ {estado.error}</div>}
      {FILAS.map((f) => (
        <div key={f.k} className={`flex items-center gap-2 rounded-2xl border-2 p-3 ${f.color}`}>
          <div className="w-24 shrink-0 text-center leading-none">
            <span className="text-5xl" aria-hidden>{f.dibujo}</span><span className="text-3xl" aria-hidden>{f.marca}</span>
            <span className="mt-1 block text-sm font-bold tracking-wide">{f.texto}</span>
          </div>
          <button type="button" onClick={() => cambiar(f.k, -1)} className="h-16 w-16 shrink-0 rounded-full border-2 border-gray-400 bg-white text-4xl font-bold active:scale-95" aria-label={`Menos ${f.texto.toLowerCase()}`}>−</button>
          <input name={f.k} inputMode="numeric" pattern="[0-9]*" value={n[f.k]} onChange={(e) => setN((p) => ({ ...p, [f.k]: Math.min(9999, Number(e.target.value.replace(/\D/g, "")) || 0) }))}
            className="h-16 w-full min-w-0 rounded-xl border-2 border-gray-300 bg-white text-center text-4xl font-bold tabular-nums" aria-label={f.texto} />
          <button type="button" onClick={() => cambiar(f.k, 1)} className="h-16 w-16 shrink-0 rounded-full border-2 border-marca-600 bg-marca-600 text-4xl font-bold text-white active:scale-95" aria-label={`Más ${f.texto.toLowerCase()}`}>+</button>
        </div>
      ))}
      <label className="block rounded-2xl border-2 border-gray-200 bg-white p-3">
        <span className="flex items-center gap-2 text-lg font-bold"><span className="text-3xl" aria-hidden>🗒️</span> OTRA COSA <span className="text-sm font-normal text-gray-500">(si querés, con el 🎤 del teclado)</span></span>
        <textarea name="observaciones" rows={2} value={nota} onChange={(e) => setNota(e.target.value)} className="input mt-2 text-lg" />
      </label>
      <button disabled={pend} className={`w-full rounded-2xl py-5 text-3xl font-bold text-white shadow active:scale-[0.99] ${todoBien ? "bg-green-600" : "bg-marca-700"} disabled:opacity-60`}>
        {pend ? "⏳" : todoBien ? "👍 TODO BIEN · MANDAR" : "📤 MANDAR"}
      </button>
    </form>
  );
}
