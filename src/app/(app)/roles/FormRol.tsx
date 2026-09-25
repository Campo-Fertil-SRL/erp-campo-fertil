"use client";
import { useActionState } from "react";
import { crearRol } from "./acciones";

export function FormRol() {
  const [e, enviar, pend] = useActionState(crearRol, undefined);
  return (
    <form action={enviar} className="tarjeta mt-5 flex flex-wrap items-end gap-3 p-4">
      <div><label className="etiqueta">Nuevo rol</label><input name="nombre" className="input" placeholder="Ej. Encargado de taller" required /></div>
      <div className="min-w-60 flex-1"><label className="etiqueta">Descripción</label><input name="descripcion" className="input" /></div>
      <button className="btn-primario" disabled={pend}>Crear rol</button>
      {e?.error && <p className="w-full text-sm text-red-700">{e.error}</p>}
    </form>
  );
}
