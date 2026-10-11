"use client";
import { useActionState, useEffect, useRef } from "react";

export type EstadoRapido = { ok?: boolean; mensaje?: string; errores?: Record<string, string> } | undefined;
export interface CampoRapido {
  nombre: string;
  etiqueta: string;
  tipo?: "texto" | "numero" | "fecha" | "mes" | "opcion";
  opciones?: { valor: string; etiqueta: string }[];
  requerido?: boolean;
  valor?: string;
  ancho?: string; // clases de ancho (ej. "w-28")
}

/** Formulario corto en línea (alta rápida dentro de una ficha). Se limpia solo al guardar bien. */
export function FormRapido({ accion, campos, ocultos = {}, boton, confirmar }: { accion: (p: EstadoRapido, f: FormData) => Promise<EstadoRapido>; campos: CampoRapido[]; ocultos?: Record<string, string>; boton: string; confirmar?: string }) {
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (estado?.ok) ref.current?.reset(); }, [estado]);
  const err = estado?.errores ?? {};
  return (
    <form ref={ref} action={enviar} className="space-y-1" onSubmit={(e) => { if (confirmar && !confirm(confirmar)) e.preventDefault(); }}>
      {Object.entries(ocultos).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <div className="flex flex-wrap items-end gap-2">
        {campos.map((c) => (
          <label key={c.nombre} className={`block ${c.ancho ?? "w-40"}`}>
            <span className="etiqueta">{c.etiqueta}{c.requerido && <span className="text-red-500"> *</span>}</span>
            {c.tipo === "opcion" ? (
              <select name={c.nombre} defaultValue={c.valor ?? ""} className={`input ${err[c.nombre] ? "!border-red-400" : ""}`}>
                <option value="">Seleccionar…</option>
                {c.opciones?.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
              </select>
            ) : (
              <input name={c.nombre} type={c.tipo === "fecha" ? "date" : c.tipo === "mes" ? "month" : "text"} inputMode={c.tipo === "numero" ? "decimal" : undefined} defaultValue={c.valor} className={`input ${err[c.nombre] ? "!border-red-400" : ""}`} />
            )}
          </label>
        ))}
        <button className={confirmar ? "btn-peligro" : "btn-primario"} disabled={pendiente}>{pendiente ? "Guardando…" : boton}</button>
      </div>
      {estado?.mensaje && <p className={`text-xs ${estado.ok ? "text-green-700" : "text-red-700"}`}>{estado.mensaje}</p>}
      {Object.entries(err).filter(([k]) => k !== "_").map(([k, v]) => <p key={k} className="text-xs text-red-700">{campos.find((c) => c.nombre === k)?.etiqueta ?? k}: {v}</p>)}
    </form>
  );
}
