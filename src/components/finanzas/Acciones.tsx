"use client";
import { useActionState, useState } from "react";
import { pesos, fecha } from "@/lib/formato";
import type { EstadoFin } from "@/app/(app)/finanzas-acciones";
import type { Pendiente } from "./FormCobroPago";
import { CampoMonto } from "@/components/CampoMonto";

/** Botón de anulación que pide el motivo antes de confirmar. */
export function AnularConMotivo({ accion, etiqueta, aclaracion }: { accion: (p: EstadoFin, f: FormData) => Promise<EstadoFin>; etiqueta: string; aclaracion?: string }) {
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  const [abierto, setAbierto] = useState(false);
  if (estado?.ok) return <p className="text-sm text-green-700">{estado.mensaje}</p>;
  return (
    <div className="space-y-2">
      {!abierto ? <button type="button" className="btn-peligro" onClick={() => setAbierto(true)}>{etiqueta}</button> : (
        <form action={enviar} className="tarjeta flex flex-wrap items-end gap-2 p-3">
          <label className="block min-w-64 flex-1"><span className="etiqueta">Motivo (obligatorio)</span><input name="motivo" required maxLength={300} className="input" /></label>
          <button className="btn-peligro" disabled={pendiente}>{pendiente ? "Anulando…" : "Confirmar anulación"}</button>
          <button type="button" className="btn-secundario" onClick={() => setAbierto(false)}>Volver</button>
          {aclaracion && <p className="w-full text-xs text-gray-500">{aclaracion}</p>}
        </form>
      )}
      {estado?.mensaje && !estado.ok && <p className="text-sm text-red-700">{estado.mensaje}</p>}
    </div>
  );
}

/** Imputa el saldo a cuenta de una cobranza o pago a comprobantes pendientes. */
export function ImputarSaldo({ accion, pendientes, libre }: { accion: (p: EstadoFin, f: FormData) => Promise<EstadoFin>; pendientes: Pendiente[]; libre: number }) {
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  if (!pendientes.length) return <p className="text-sm text-gray-500">No hay comprobantes pendientes para imputar.</p>;
  return (
    <form action={enviar} className="space-y-2">
      <table className="tabla">
        <thead><tr><th>Comprobante</th><th>Vence</th><th className="text-right">Pendiente</th><th>Imputar</th></tr></thead>
        <tbody>{pendientes.map((p) => (
          <tr key={p.id}><td>{p.nombre}</td><td>{fecha(p.vencimiento)}</td><td className="text-right">{pesos(p.pendiente)}</td>
            <td><input type="hidden" name="impComprobante" value={p.id} /><CampoMonto name="impImporte" className="input w-36" aria-label={`Imputar a ${p.nombre}`} />{estado?.errores?.[`imp${p.id}`] && <p className="text-xs text-red-600">{estado.errores[`imp${p.id}`]}</p>}</td></tr>
        ))}</tbody>
      </table>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : `Imputar (disponible ${pesos(libre)})`}</button>
        {estado?.mensaje && <p className={`text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`}>{estado.mensaje}</p>}
      </div>
    </form>
  );
}
