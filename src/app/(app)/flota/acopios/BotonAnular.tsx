"use client";
import { useTransition } from "react";
import { anularMovimientoAcopioAccion } from "./acciones";

export function BotonAnularMovAcopio({ id }: { id: number }) {
  const [pend, start] = useTransition();
  return (
    <button type="button" className="text-xs text-red-700 underline" disabled={pend}
      onClick={() => { if (confirm("¿Anular este movimiento? Se devuelven los litros y se anula la carga o el gasto que generó.")) start(async () => { try { await anularMovimientoAcopioAccion(id); } catch (e) { alert((e as Error).message); } }); }}>
      {pend ? "Anulando…" : "Anular"}
    </button>
  );
}
