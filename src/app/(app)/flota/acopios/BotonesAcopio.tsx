"use client";
// FB-339: borrar un acopio sin movimientos y pasar de tanque a cisterna (o al revés).
import { useTransition } from "react";
import { borrarAcopioAccion, cambiarTipoAcopioAccion } from "./acciones";

export function BotonesAcopio({ id, nombre, tipo, puedeBorrar, puedeCambiar }: { id: number; nombre: string; tipo: string; puedeBorrar: boolean; puedeCambiar: boolean }) {
  const [pend, start] = useTransition();
  const correr = (f: () => Promise<void>) => start(async () => { try { await f(); } catch (e) { alert((e as Error).message); } });
  return (
    <span className="flex flex-wrap gap-2">
      {puedeCambiar && <button type="button" className="btn-secundario" disabled={pend} onClick={() => correr(() => cambiarTipoAcopioAccion(id))}>{tipo === "CISTERNA" ? "Pasar a tanque" : "Pasar a cisterna"}</button>}
      {puedeBorrar && <button type="button" className="btn-peligro" disabled={pend} onClick={() => { if (confirm(`¿Borrar «${nombre}»? No tiene movimientos.`)) correr(() => borrarAcopioAccion(id)); }}>Borrar</button>}
    </span>
  );
}
