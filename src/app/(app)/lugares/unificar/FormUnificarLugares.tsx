"use client";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { unificarLugaresAccion } from "./acciones";

type C = { id: number; nombre: string; donde: string; viajes: number; tarifas: number; distancias: number };
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const detalle = (c: C) => [c.viajes && `${c.viajes} viaje(s)`, c.tarifas && `${c.tarifas} tarifa(s)`, c.distancias && `${c.distancias} distancia(s)`].filter(Boolean).join(" · ") || "sin movimientos";

/** Paso 1: el lugar que queda. Paso 2: los repetidos. Paso 3: confirmar (FB-207, como «Unificar clientes»). */
export function FormUnificarLugares({ lugares: clientes }: { lugares: C[] }) {
  const [destino, setDestino] = useState<number | null>(null);
  const [rep, setRep] = useState<number[]>([]);
  const [q, setQ] = useState("");
  const [qd, setQd] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [pend, start] = useTransition();
  const d = clientes.find((c) => c.id === destino);
  // Sugerencias: los que comparten una palabra significativa del que queda (ej. «Quequén» → «Pto. Quequen»)
  const sugeridos = useMemo(() => {
    if (!d) return [];
    const comunes = new Set(["puerto", "pto", "planta", "acopio", "campo", "estancia", "de", "del", "la", "el", "los", "las", "san", "santa"]);
    const ps = norm(d.nombre).replace(/\[[^\]]*\]/g, "").replace(/[^a-z0-9 ]/g, " ").trim().split(/\s+/).filter((p) => p.length >= 3 && !comunes.has(p));
    return clientes.filter((c) => c.id !== d.id && ps.some((p) => norm(c.nombre).includes(p))).map((c) => c.id);
  }, [d, clientes]);
  const lista = clientes.filter((c) => c.id !== destino && (!q || norm(c.nombre).includes(norm(q)))).sort((a, b) => Number(sugeridos.includes(b.id)) - Number(sugeridos.includes(a.id)));
  const total = clientes.filter((c) => rep.includes(c.id)).reduce((a, c) => ({ viajes: a.viajes + c.viajes, tarifas: a.tarifas + c.tarifas, distancias: a.distancias + c.distancias }), { viajes: 0, tarifas: 0, distancias: 0 });

  return (
    <div className="space-y-4">
      {msg && <div className={`rounded-md border px-3 py-2 text-sm ${msg.ok ? "border-green-200 bg-green-50 text-green-800" : "border-red-200 bg-red-50 text-red-800"}`}>{msg.texto}</div>}
      <section className="tarjeta p-4">
        <h2 className="mb-1 text-sm font-semibold">1. El lugar que queda (con el nombre correcto)</h2>
        <input className="input mb-2 block max-w-sm" placeholder="Buscar…" value={qd} onChange={(e) => setQd(e.target.value)} />
        <select className="input block max-w-2xl" size={8} value={destino ?? ""} onChange={(e) => { setDestino(Number(e.target.value)); setRep([]); setMsg(null); }}>
          {clientes.filter((c) => !qd || norm(c.nombre).includes(norm(qd))).map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.donde ? ` · ${c.donde}` : ""} — {detalle(c)}</option>)}
        </select>
      </section>

      {d && (
        <section className="tarjeta p-4">
          <h2 className="mb-1 text-sm font-semibold">2. Los repetidos que pasan a «{d.nombre}»</h2>
          <p className="mb-2 text-xs text-gray-600">Arriba aparecen los que se parecen. Todo lo suyo (viajes como origen, destino o retorno, tarifas y distancias) pasa a «{d.nombre}»; ellos quedan dados de baja y su nombre se recuerda: si una planilla o un viaje trae ese nombre, se toma «{d.nombre}».</p>
          <input className="input mb-2 block max-w-sm" placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="max-h-80 space-y-1 overflow-auto rounded-md border border-gray-100 p-2">
            {lista.map((c) => (
              <label key={c.id} className={`flex items-center gap-2 rounded px-1 text-sm ${sugeridos.includes(c.id) ? "bg-amber-50" : ""}`}>
                <input type="checkbox" checked={rep.includes(c.id)} onChange={() => setRep((r) => (r.includes(c.id) ? r.filter((x) => x !== c.id) : [...r, c.id]))} />
                <span>{c.nombre}{c.donde ? <span className="text-xs text-gray-500"> · {c.donde}</span> : null}</span>
                <span className="ml-auto text-xs text-gray-500">{detalle(c)}</span>
              </label>
            ))}
          </div>
        </section>
      )}

      {d && rep.length > 0 && (
        <section className="tarjeta p-4">
          <h2 className="mb-1 text-sm font-semibold">3. Confirmar</h2>
          <p className="mb-3 text-sm">{clientes.filter((c) => rep.includes(c.id)).map((c) => `«${c.nombre}»`).join(", ")} → <b>«{d.nombre}»</b>: se pasan {total.viajes} dato(s) de viajes, {total.tarifas} tarifa(s) y {total.distancias} distancia(s). No se puede deshacer desde la pantalla.</p>
          <div className="flex gap-2">
            <button className="btn-primario" disabled={pend} onClick={() => start(async () => {
              const r = await unificarLugaresAccion(d.id, rep);
              setMsg({ ok: r.ok, texto: r.mensaje });
              if (r.ok) { setRep([]); setTimeout(() => window.location.reload(), 1500); }
            })}>{pend ? "Unificando…" : "Unificar"}</button>
            <Link href="/lugares" className="btn-secundario">Cancelar</Link>
          </div>
        </section>
      )}
    </div>
  );
}
