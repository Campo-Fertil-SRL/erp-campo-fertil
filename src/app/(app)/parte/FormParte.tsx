"use client";
import { useActionState, useState } from "react";
import { CATEGORIAS_HACIENDA, CATEGORIAS_NACIDOS, campoCategoria, type Detalle } from "@/lib/agro/haciendaCategorias";
import { mandarParteAccion, type EstadoParte } from "./acciones";

// FB-248: después del conteo, una pregunta por renglón con SÍ / NO; si es SÍ se abre la lista para completar.
const PREGUNTAS = [
  { k: "nacidos", marca: "🍼", texto: "¿NACIERON?", cats: CATEGORIAS_NACIDOS, color: "border-green-300 bg-green-50" },
  { k: "muertos", marca: "💀", texto: "¿MURIERON?", cats: CATEGORIAS_HACIENDA, color: "border-gray-400 bg-gray-100" },
  { k: "enfermos", marca: "🤒", texto: "¿HAY ENFERMOS?", cats: CATEGORIAS_HACIENDA, color: "border-amber-300 bg-amber-50" },
  { k: "vacunados", marca: "💉", texto: "¿VACUNARON?", cats: CATEGORIAS_HACIENDA, color: "border-sky-300 bg-sky-50" },
  // FB-298: movimientos entre campos (solo cuántos de cada tipo)
  { k: "movidos", marca: "🚚", texto: "¿HUBO MOVIMIENTO ENTRE CAMPOS?", cats: CATEGORIAS_HACIENDA, color: "border-orange-300 bg-orange-50" },
] as const;
type K = (typeof PREGUNTAS)[number]["k"];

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

const Lista = ({ cats, valores, set, prefijo, etiqueta }: { cats: readonly string[]; valores: Record<string, number | undefined>; set: (c: string, v: number) => void; prefijo: string; etiqueta: string }) => (
  <>
    {cats.map((c) => (
      <div key={c} className="flex items-center gap-2">
        <span className="w-28 shrink-0 text-lg font-bold leading-tight">{c}</span>
        <Contador chico nombre={campoCategoria(prefijo, c)} valor={valores[c] ?? 0} set={(v) => set(c, v)} etiqueta={`${etiqueta} ${c.toLowerCase()}`} />
      </div>
    ))}
  </>
);

/**
 * FB-239/240/247/248: parte de hacienda para gente que casi no lee. 1) Conteo: cuántos hay de cada categoría (arranca
 * con lo que calcula el sistema). 2) Preguntas con SÍ / NO: nacieron (ternero / ternera), murieron, enfermos y
 * vacunados y movimiento entre campos (la lista completa). Hasta contestar todo no se puede mandar.
 */
export function FormParte({ campoId, fecha, inicial, stockPrevio, sinClasificar }: {
  campoId: number; fecha: string; inicial: { nacidos: number; detalle: Detalle; conteo: Record<string, number> | null; observaciones?: string };
  stockPrevio: Record<string, number>; sinClasificar: number;
}) {
  const [estado, enviar, pend] = useActionState<EstadoParte, FormData>(mandarParteAccion, undefined);
  const corrige = !!inicial.conteo || inicial.nacidos > 0 || Object.keys(inicial.detalle ?? {}).length > 0;
  const [conteo, setConteo] = useState<Record<string, number>>(inicial.conteo ?? stockPrevio);
  const [cat, setCat] = useState<Detalle>(inicial.detalle ?? {});
  const total = (k: K) => Object.values(cat[k] ?? {}).reduce((a, x) => a + (x ?? 0), 0);
  // Respuestas SÍ / NO (al corregir, se arranca con lo que ya mandó)
  const [resp, setResp] = useState<Partial<Record<K, boolean>>>(corrige ? Object.fromEntries(PREGUNTAS.map((p) => [p.k, total(p.k) > 0 || (p.k === "nacidos" && inicial.nacidos > 0)])) : {});
  const [nota, setNota] = useState(inicial.observaciones ?? "");
  const totalConteo = Object.values(conteo).reduce((a, x) => a + (x ?? 0), 0);
  const faltan = PREGUNTAS.filter((p) => resp[p.k] === undefined || (resp[p.k] && total(p.k) === 0));
  const todoBien = PREGUNTAS.every((p) => resp[p.k] === false);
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
      <input type="hidden" name="conto" value="1" />
      {estado?.error && <div className="rounded-xl border-2 border-red-300 bg-red-50 p-4 text-center text-lg font-semibold text-red-800">⚠️ {estado.error}</div>}

      {/* 1) Conteo */}
      <div className="space-y-2 rounded-2xl border-2 border-violet-400 bg-violet-50 p-3">
        <div className="flex items-center justify-between">
          <span className="text-xl font-bold"><span className="mr-1 rounded-full bg-violet-600 px-2.5 py-0.5 text-white">1</span> 🐮🔢 ¿CUÁNTOS HAY?</span>
          <span className="rounded-xl border-2 border-violet-400 bg-white px-4 py-1 text-3xl font-bold tabular-nums">{totalConteo}</span>
        </div>
        <p className="text-base">Contá todos los que hay hoy (también los que nacieron).</p>
        {sinClasificar > 0 && <p className="rounded-lg bg-white p-2 text-base">🍼 Hay <b>{sinClasificar}</b> nacidos de antes: sumalos en TERNERO o TERNERA.</p>}
        <Lista cats={CATEGORIAS_HACIENDA} valores={conteo} set={(c, v) => setConteo((p) => ({ ...p, [c]: v }))} prefijo="conteo" etiqueta="hay" />
      </div>

      {/* 2) Preguntas SÍ / NO */}
      <p className="pt-2 text-xl font-bold"><span className="mr-1 rounded-full bg-marca-700 px-2.5 py-0.5 text-white">2</span> CONTESTÁ:</p>
      {PREGUNTAS.map((p) => {
        const si = resp[p.k];
        return (
          <div key={p.k} className={`space-y-2 rounded-2xl border-2 p-3 ${p.color}`}>
            <div className="flex items-center gap-2">
              <span className="flex-1 text-xl font-bold"><span className="text-4xl" aria-hidden>🐮{p.marca}</span> {p.texto}</span>
              <button type="button" onClick={() => setResp((r) => ({ ...r, [p.k]: true }))} aria-pressed={si === true} className={`h-14 w-20 rounded-xl border-2 text-2xl font-bold ${si === true ? "border-marca-700 bg-marca-700 text-white" : "border-gray-400 bg-white"}`}>SÍ</button>
              <button type="button" onClick={() => { setResp((r) => ({ ...r, [p.k]: false })); setCat((c) => ({ ...c, [p.k]: {} })); }} aria-pressed={si === false} className={`h-14 w-20 rounded-xl border-2 text-2xl font-bold ${si === false ? "border-gray-700 bg-gray-700 text-white" : "border-gray-400 bg-white"}`}>NO</button>
            </div>
            {si && (
              <div className="space-y-2 border-t-2 border-dashed border-gray-300 pt-2">
                <Lista cats={p.cats} valores={cat[p.k] ?? {}} set={(c, v) => setCat((x) => ({ ...x, [p.k]: { ...(x[p.k] ?? {}), [c]: v } }))} prefijo={p.k} etiqueta={p.texto.replace(/[¿?]/g, "").toLowerCase()} />
                <p className="text-right text-lg font-bold">TOTAL: {total(p.k)}</p>
              </div>
            )}
          </div>
        );
      })}

      <label className="block rounded-2xl border-2 border-gray-200 bg-white p-3">
        <span className="flex items-center gap-2 text-lg font-bold"><span className="text-3xl" aria-hidden>🗒️</span> OTRA COSA <span className="text-sm font-normal text-gray-500">(si querés, con el 🎤 del teclado)</span></span>
        <textarea name="observaciones" rows={2} value={nota} onChange={(e) => setNota(e.target.value)} className="input mt-2 text-lg" />
      </label>
      {faltan.length > 0 && <p className="rounded-xl bg-amber-50 p-3 text-center text-lg font-semibold text-amber-800">👆 Falta contestar: {faltan.map((p) => p.texto.replace(/[¿?]/g, "")).join(" · ")}</p>}
      <button disabled={pend || faltan.length > 0} className={`w-full rounded-2xl py-5 text-3xl font-bold text-white shadow active:scale-[0.99] ${todoBien ? "bg-green-600" : "bg-marca-700"} disabled:opacity-50`}>
        {pend ? "⏳" : todoBien ? "👍 TODO BIEN · MANDAR" : "📤 MANDAR"}
      </button>
    </form>
  );
}
