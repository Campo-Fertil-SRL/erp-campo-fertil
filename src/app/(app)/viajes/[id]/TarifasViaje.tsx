"use client";
// Cambio de tarifas de un viaje ya cargado (FB-077): cliente hasta la factura, chofer hasta la liquidación, fletero siempre.
import { useActionState, useState } from "react";
import { CampoMonto } from "@/components/CampoMonto";
import { cambiarTarifasAccion, type EstadoTarifas } from "../acciones";

interface Tarifa { modalidad: string | null; valor: string | null }
export function TarifasViaje({ viajeId, contratado, cliente, chofer, fletero, bloqueoCliente, bloqueoChofer }: {
  viajeId: number; contratado: boolean; cliente: Tarifa; chofer: Tarifa; fletero: Tarifa; bloqueoCliente: string | null; bloqueoChofer: string | null;
}) {
  const [abierto, setAbierto] = useState(false);
  const [estado, enviar, pendiente] = useActionState<EstadoTarifas, FormData>(cambiarTarifasAccion.bind(null, viajeId), undefined);
  const err = estado?.errores ?? {};
  const Fila = ({ pref, titulo, t, bloqueo }: { pref: string; titulo: string; t: Tarifa; bloqueo: string | null }) => (
    <div className="grid gap-2 sm:grid-cols-[10rem_11rem_1fr] sm:items-end">
      <p className="text-sm font-medium text-marca-800">{titulo}</p>
      <label className="block"><span className="etiqueta">Modalidad</span>
        <select name={`${pref}Modalidad`} defaultValue={t.modalidad ?? "POR_TONELADA"} disabled={!!bloqueo} className="input">
          <option value="POR_TONELADA">$ por tonelada</option>
          <option value="POR_VIAJE">$ por viaje</option>
        </select>
      </label>
      <label className="block"><span className="etiqueta">Valor ($)</span>
        {bloqueo ? <input className="input" value={t.valor ? Number(t.valor).toLocaleString("es-AR") : ""} disabled readOnly /> : <CampoMonto name={`${pref}Valor`} defaultValue={t.valor} className={`input ${err[`${pref}Valor`] ? "!border-red-400" : ""}`} />}
        {bloqueo && <><input type="hidden" name={`${pref}Modalidad`} value={t.modalidad ?? "POR_TONELADA"} /><input type="hidden" name={`${pref}Valor`} value={t.valor ?? ""} /></>}
      </label>
      {(bloqueo || err[`${pref}Valor`]) && <p className={`text-xs sm:col-span-3 ${err[`${pref}Valor`] ? "text-red-700" : "text-gray-500"}`}>{err[`${pref}Valor`] ?? bloqueo}</p>}
    </div>
  );
  if (!abierto) return <button type="button" onClick={() => setAbierto(true)} className="btn-secundario !py-1.5 text-sm">Modificar tarifas</button>;
  return (
    <form action={enviar} className="mt-3 space-y-3 rounded-md border border-dashed border-marca-300 p-3">
      <Fila pref="tarifaCliente" titulo="Tarifa del cliente" t={cliente} bloqueo={bloqueoCliente} />
      {contratado ? <Fila pref="tarifaFletero" titulo="Tarifa del fletero" t={fletero} bloqueo={null} /> : <Fila pref="tarifaChofer" titulo="Tarifa del chofer" t={chofer} bloqueo={bloqueoChofer} />}
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : "Guardar tarifas"}</button>
        <button type="button" onClick={() => setAbierto(false)} className="btn-secundario">Cerrar</button>
        <span className="text-xs text-gray-500">Se recalculan los importes con las toneladas del viaje (las de aforo, si se afora). Queda registrado en la auditoría.</span>
      </div>
      {estado?.mensaje && <p className={`text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`}>{estado.mensaje}</p>}
    </form>
  );
}
