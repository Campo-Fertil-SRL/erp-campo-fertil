"use client";
import { useActionState, useEffect, useState } from "react";
import type { EstadoCompra } from "../acciones";

/** Botones del circuito de la orden (solo los que el usuario puede usar). Cancelar y devolver piden motivo. */
export function AccionesOrden({ accion, opciones }: { accion: (p: EstadoCompra, f: FormData) => Promise<EstadoCompra>; opciones: { estado: string; nombre: string; peligro?: boolean; motivo?: boolean }[] }) {
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  const [elegida, setElegida] = useState<string | null>(null);
  useEffect(() => { if (estado?.ok) setElegida(null); }, [estado]);
  if (!opciones.length) return null;
  const op = opciones.find((o) => o.estado === elegida);
  return (
    <div className="space-y-2">
      {estado?.mensaje && !estado.ok && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</p>}
      {!op ? (
        <div className="flex flex-wrap gap-2">
          {opciones.map((o) => <button key={o.estado} type="button" className={o.peligro ? "btn-peligro" : o.estado === "BORRADOR" ? "btn-secundario" : "btn-primario"} onClick={() => setElegida(o.estado)}>{o.nombre}</button>)}
        </div>
      ) : (
        <form action={enviar} className="tarjeta space-y-2 p-3">
          <input type="hidden" name="estado" value={op.estado} />
          <p className="text-sm font-medium">{op.nombre}: ¿confirmás?</p>
          <input name="observacion" className="input" maxLength={500} placeholder={op.motivo ? "Motivo (obligatorio)" : "Observación (opcional)"} required={op.motivo} />
          <div className="flex gap-2">
            <button className={op.peligro ? "btn-peligro" : "btn-primario"} disabled={pendiente}>{pendiente ? "Guardando…" : "Confirmar"}</button>
            <button type="button" className="btn-secundario" onClick={() => setElegida(null)}>Volver</button>
          </div>
        </form>
      )}
    </div>
  );
}
