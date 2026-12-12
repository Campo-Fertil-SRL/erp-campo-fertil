"use client";
import { useEffect, useState, useTransition } from "react";

/**
 * FB-387: barra «Borrar definitivamente» para filas elegidas con casillas. Las casillas de la tabla llevan
 * name="sel" y form={formId} (así no hace falta anidar formularios). Pide confirmación antes de borrar.
 */
export function BorrarSeleccionados({ formId, accion, que }: { formId: string; accion: (ids: number[]) => Promise<{ borrados: number; errores: string[] }>; que: string }) {
  const [n, setN] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [pend, start] = useTransition();
  const casillas = () => Array.from(document.querySelectorAll<HTMLInputElement>(`input[name="sel"][form="${formId}"]`));
  useEffect(() => {
    const contar = () => setN(casillas().filter((c) => c.checked).length);
    document.addEventListener("change", contar);
    contar();
    return () => document.removeEventListener("change", contar);
  });
  const todas = (v: boolean) => { casillas().forEach((c) => { c.checked = v; }); setN(v ? casillas().length : 0); };
  return (
    <form id={formId} className="mb-2 flex flex-wrap items-center gap-2 text-sm" onSubmit={(e) => {
      e.preventDefault();
      const ids = casillas().filter((c) => c.checked).map((c) => Number(c.value));
      if (!ids.length) return;
      if (!confirm(`¿Borrar DEFINITIVAMENTE ${ids.length} ${que}? No se pueden recuperar desde la pantalla (quedan copiadas en la Auditoría). Los litros vuelven al acopio.`)) return;
      start(async () => {
        try {
          const r = await accion(ids);
          setMsg({ ok: !r.errores.length, texto: `Se borraron ${r.borrados}.${r.errores.length ? ` No se pudieron borrar: ${r.errores.join(" · ")}` : ""}` });
          todas(false);
        } catch (err) { setMsg({ ok: false, texto: (err as Error).message }); }
      });
    }}>
      <button type="button" className="btn-secundario !py-1" onClick={() => todas(n < casillas().length)}>{n && n === casillas().length ? "Quitar selección" : "Elegir todas"}</button>
      <button className="btn-peligro !py-1" disabled={!n || pend}>{pend ? "Borrando…" : `Borrar definitivamente${n ? ` (${n})` : ""}`}</button>
      {msg && <span className={msg.ok ? "text-green-700" : "text-red-700"}>{msg.texto}</span>}
    </form>
  );
}
