"use client";
import { useActionState, useEffect, useRef } from "react";
import type { EstadoAccion } from "./acciones";
import { CampoMonto } from "@/components/CampoMonto";

export function FormGasto({ accion, compacto }: { accion: (p: EstadoAccion, f: FormData) => Promise<EstadoAccion>; compacto?: boolean }) {
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (estado?.valores?.ok) ref.current?.reset(); }, [estado]);
  const e = estado?.errores ?? {};
  const hoy = new Date().toISOString().slice(0, 10);
  return (
    <form ref={ref} action={enviar} className={`grid gap-2 ${compacto ? "grid-cols-2" : "sm:grid-cols-5"}`}>
      <select name="tipo" className="input" defaultValue="PEAJE">
        <option value="PEAJE">Peaje</option>
        <option value="VIATICO">Viático</option>
        <option value="CARGA_DESCARGA">Carga y descarga</option>
        <option value="REPARACION">Reparación en viaje</option>
        <option value="OTRO">Otro</option>
      </select>
      <CampoMonto name="importe" placeholder="Importe $" className={`input ${e.importe ? "!border-red-400" : ""}`} />
      <input name="fecha" type="date" defaultValue={hoy} className="input" />
      <input name="descripcion" placeholder="Detalle (opcional)" className="input" maxLength={300} />
      <button className="btn-secundario" disabled={pendiente}>+ Agregar gasto</button>
      {(estado?.mensaje || e.importe || e.fecha) && <p className="col-span-full text-xs text-red-600">{estado?.mensaje ?? e.importe ?? e.fecha}</p>}
    </form>
  );
}
