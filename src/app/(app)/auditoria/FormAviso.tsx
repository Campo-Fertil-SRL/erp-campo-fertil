"use client";
import { useActionState } from "react";
import type { EstadoAviso } from "./acciones";

/** FB-286: avisar que se va a actualizar el sistema (cartel con cuenta regresiva para todos). */
export function FormAviso({ accion, pendiente }: { accion: (p: EstadoAviso, f: FormData) => Promise<EstadoAviso>; pendiente: { mensaje: string; hora: string } | null }) {
  const [estado, enviar, pend] = useActionState(accion, undefined);
  return (
    <div className="space-y-3">
      {pendiente && (
        <form action={enviar} className="flex flex-wrap items-center gap-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span>Aviso en curso: «{pendiente.mensaje}» · se actualiza a las <b>{pendiente.hora}</b></span>
          <input type="hidden" name="op" value="cancelar" />
          <button className="btn-secundario !py-1 text-xs" disabled={pend}>Cancelar aviso</button>
        </form>
      )}
      <form action={enviar} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="op" value="avisar" />
        <label className="block"><span className="etiqueta">Se actualiza en</span>
          <select name="minutos" defaultValue="5" className="input">{[1, 2, 5, 10, 15, 30].map((m) => <option key={m} value={m}>{m} minuto{m > 1 ? "s" : ""}</option>)}</select>
        </label>
        <label className="block min-w-64 flex-1"><span className="etiqueta">Mensaje</span>
          <input name="mensaje" defaultValue="Vamos a actualizar el sistema" className="input" maxLength={200} />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="cerrar" value="1" defaultChecked className="h-4 w-4 accent-marca-600" /> Cerrar las sesiones a esa hora</label>
        <button className="btn-primario" disabled={pend}>{pend ? "Enviando…" : "Avisar a todos"}</button>
      </form>
      {estado?.mensaje && <p className={`text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`}>{estado.mensaje}</p>}
      <p className="text-xs text-gray-500">A todos los que tengan el sistema abierto les aparece un cartel con la cuenta regresiva para que guarden lo que están haciendo. Si marcás «Cerrar las sesiones», a esa hora se les cierra la sesión (a vos no). Después de actualizar, vuelven a ingresar normalmente.</p>
    </div>
  );
}
