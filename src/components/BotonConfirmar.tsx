"use client";

/** Botón de envío que pide confirmación antes (para acciones que cambian muchos registros). */
export function BotonConfirmar({ texto, pregunta, className = "btn-primario" }: { texto: string; pregunta: string; className?: string }) {
  return <button className={className} onClick={(e) => { if (!window.confirm(pregunta)) e.preventDefault(); }}>{texto}</button>;
}
