"use client";
import { useActionState } from "react";
import type { EstadoForm } from "@/app/(app)/[entidad]/acciones";

export function CambioEstado({ accion, estados, actualId }: { accion: (p: EstadoForm, f: FormData) => Promise<EstadoForm>; estados: { valor: string; etiqueta: string }[]; actualId: number }) {
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  return (
    <form action={enviar} className="grid gap-3 sm:grid-cols-4">
      <div>
        <label className="etiqueta">Nuevo estado</label>
        <select name="estadoId" className="input" defaultValue="">
          <option value="">Seleccionar…</option>
          {estados.filter((e) => Number(e.valor) !== actualId).map((e) => <option key={e.valor} value={e.valor}>{e.etiqueta}</option>)}
        </select>
        {estado?.errores?.estadoId && <p className="mt-1 text-xs text-red-600">{estado.errores.estadoId}</p>}
      </div>
      <div>
        <label className="etiqueta">Desde (opcional)</label>
        <input type="datetime-local" name="fecha" className="input" />
        {estado?.errores?.fecha && <p className="mt-1 text-xs text-red-600">{estado.errores.fecha}</p>}
      </div>
      <div className="sm:col-span-2">
        <label className="etiqueta">Motivo</label>
        <div className="flex gap-2">
          <input name="motivo" className="input" placeholder="Ej. rotura de embrague" maxLength={300} />
          <button className="btn-primario" disabled={pendiente}>Cambiar</button>
        </div>
      </div>
      {estado?.mensaje && <p className="text-sm text-red-700 sm:col-span-4">{estado.mensaje}</p>}
    </form>
  );
}
