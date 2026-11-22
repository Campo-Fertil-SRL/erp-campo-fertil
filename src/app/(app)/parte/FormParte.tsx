"use client";
import { useActionState, useState } from "react";
import { CATEGORIAS_HACIENDA, campoCategoria, type Detalle } from "@/lib/agro/haciendaCategorias";
import { mandarParteAccion, type EstadoParte } from "./acciones";

const FILAS = [
  { k: "muertos", marca: "💀", texto: "MURIERON", color: "border-gray-400 bg-gray-100" },
  { k: "enfermos", marca: "🤒", texto: "ENFERMOS", color: "border-amber-300 bg-amber-50" },
  { k: "faltantes", marca: "❓", texto: "FALTAN", color: "border-red-300 bg-red-50" },
  { k: "vacunados", marca: "💉", texto: "VACUNADOS", color: "border-sky-300 bg-sky-50" },
] as const;
type K = (typeof FILAS)[number]["k"];

export function Contador({ nombre, valor, set, etiqueta, chico }: { nombre: string; valor: number; set: (n: number) => void; etiqueta: string; chico?: boolean }) {
  const h = chico ? "h-14 w-14 text-3xl" : "h-16 w-16 text-4xl";
  return (
    <>
      <button type="button" onClick={() => set(Math.max(0, valor - 1))} className={`${h} shrink-0 rounded-full border-2 border-gray-400 bg-white font-bold active:scale-95`} aria-label={`Menos ${etiqueta}`}>−</button>
      <input name={nombre} inputMode="numeric" pattern="[0-9]*" value={valor} onChange={(e) => set(Math.min(9999, Number(e.target.value.replace(/\D/g, "")) || 0))}
        className={`${chico ? "h-14 text-3xl" : "h-16 text-4xl"} w-full min-w-0 rounded-xl border-2 border-gray-300 bg-white text-center font-bold tabular-nums`} aria-label={etiqueta} />
      <button type="button" onClick={() => set(Math.min(9999, valor + 1))} className={`${h} shrink-0 rounded-full border-2 border-marca-600 bg-marca-600 font-bold text-white active:scale-95`} aria-label={`Más ${etiqueta}`}>+</button>
    </>
  );
}

/**
 * FB-239/240: parte de hacienda para gente que casi no lee: un dibujo y una palabra por renglón y botones grandes.
 * NACIERON va directo; MURIERON, ENFERMOS, FALTAN y VACUNADOS se tocan y muestran la lista de categorías (VACA, TORO,
 * TERNERO…) con su − y +. Con todo en 0 es «todo bien».
 */
export function FormParte({ campoId, fecha, inicial, stockPrevio, sinClasificar }: {
  campoId: number; fecha: string; inicial: { nacidos: number; detalle: Detalle; conteo: Record<string, number> | null; observaciones?: string };
  /** FB-247: lo que el sistema calcula que hay (para proponerlo en el conteo) y los nacidos todavía sin clasificar */
  stockPrevio: Record<string, number>; sinClasificar: number;
}) {
  const [estado, enviar, pend] = useActionState<EstadoParte, FormData>(mandarParteAccion, undefined);
  const [nacidos, setNacidos] = useState(inicial.nacidos);
  const [cat, setCat] = useState<Detalle>(inicial.detalle ?? {});
  const [abierta, setAbierta] = useState<K | null>(null);
  const [nota, setNota] = useState(inicial.observaciones ?? "");
  // FB-247: «conté los animales»: cuántos hay de cada categoría (arranca con lo que calcula el sistema)
  const [conto, setConto] = useState(!!inicial.conteo);
  const [conteo, setConteo] = useState<Record<string, number>>(inicial.conteo ?? stockPrevio);
  const totalConteo = Object.values(conteo).reduce((a, x) => a + (x ?? 0), 0);
  const total = (k: K) => Object.values(cat[k] ?? {}).reduce((a, x) => a + (x ?? 0), 0);
  const setC = (k: K, c: (typeof CATEGORIAS_HACIENDA)[number], v: number) => setCat((p) => ({ ...p, [k]: { ...(p[k] ?? {}), [c]: v } }));
  const todoBien = nacidos === 0 && FILAS.every((f) => total(f.k) === 0);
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

      <div className="flex items-center gap-2 rounded-2xl border-2 border-green-300 bg-green-50 p-3">
        <div className="w-24 shrink-0 text-center leading-none">
          <span className="text-5xl" aria-hidden>🐮</span><span className="text-3xl" aria-hidden>🍼</span>
          <span className="mt-1 block text-sm font-bold tracking-wide">NACIERON</span>
        </div>
        <Contador nombre="nacidos" valor={nacidos} set={setNacidos} etiqueta="nacieron" />
      </div>

      {FILAS.map((f) => {
        const abre = abierta === f.k, t = total(f.k);
        return (
          <div key={f.k} className={`rounded-2xl border-2 ${f.color}`}>
            <button type="button" onClick={() => setAbierta(abre ? null : f.k)} aria-expanded={abre} className="flex w-full items-center gap-3 p-3 text-left">
              <span className="w-24 shrink-0 text-center leading-none">
                <span className="text-5xl" aria-hidden>🐮</span><span className="text-3xl" aria-hidden>{f.marca}</span>
                <span className="mt-1 block text-sm font-bold tracking-wide">{f.texto}</span>
              </span>
              <span className={`flex h-16 flex-1 items-center justify-center rounded-xl border-2 bg-white text-4xl font-bold tabular-nums ${t ? "border-gray-500" : "border-gray-300 text-gray-400"}`}>{t}</span>
              <span className="w-12 shrink-0 text-center text-4xl" aria-hidden>{abre ? "🔼" : "👇"}</span>
            </button>
            {/* Las categorías siempre van en el formulario (aunque la lista esté cerrada) */}
            <div className={abre ? "space-y-2 border-t-2 border-dashed border-gray-300 p-3" : "hidden"}>
              {CATEGORIAS_HACIENDA.map((c) => (
                <div key={c} className="flex items-center gap-2">
                  <span className="w-28 shrink-0 text-lg font-bold leading-tight">{c}</span>
                  <Contador chico nombre={campoCategoria(f.k, c)} valor={cat[f.k]?.[c] ?? 0} set={(v) => setC(f.k, c, v)} etiqueta={`${f.texto.toLowerCase()} ${c.toLowerCase()}`} />
                </div>
              ))}
              <button type="button" onClick={() => setAbierta(null)} className="w-full rounded-xl border-2 border-gray-300 bg-white py-3 text-xl font-bold">👍 LISTO</button>
            </div>
          </div>
        );
      })}

      <div className={`rounded-2xl border-2 ${conto ? "border-violet-400 bg-violet-50" : "border-dashed border-violet-300 bg-white"}`}>
        <input type="hidden" name="conto" value={conto ? "1" : ""} />
        {!conto ? (
          <button type="button" onClick={() => setConto(true)} className="flex w-full items-center gap-3 p-4 text-left">
            <span className="text-5xl" aria-hidden>🐮🔢</span><span className="text-xl font-bold">CONTÉ LOS ANIMALES</span>
          </button>
        ) : (
          <div className="space-y-2 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xl font-bold">🐮🔢 HAY</span>
              <span className="rounded-xl border-2 border-violet-400 bg-white px-4 py-1 text-3xl font-bold tabular-nums">{totalConteo}</span>
            </div>
            {sinClasificar > 0 && <p className="rounded-lg bg-white p-2 text-base">🍼 Hay <b>{sinClasificar}</b> nacidos: sumalos en TERNERO o TERNERA.</p>}
            {CATEGORIAS_HACIENDA.map((c) => (
              <div key={c} className="flex items-center gap-2">
                <span className="w-28 shrink-0 text-lg font-bold leading-tight">{c}</span>
                <Contador chico nombre={`conteo__${c}`} valor={conteo[c] ?? 0} set={(v) => setConteo((p) => ({ ...p, [c]: v }))} etiqueta={`hay ${c.toLowerCase()}`} />
              </div>
            ))}
            <button type="button" onClick={() => setConto(false)} className="w-full rounded-xl border-2 border-gray-300 bg-white py-3 text-lg font-bold">❌ NO CONTÉ</button>
          </div>
        )}
      </div>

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
