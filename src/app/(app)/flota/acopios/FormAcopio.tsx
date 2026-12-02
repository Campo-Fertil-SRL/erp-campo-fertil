"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { crearAcopioAccion, movimientoAcopioAccion } from "./acciones";
import { Aviso } from "@/components/ui";

type Op = { valor: string; etiqueta: string };

export function FormNuevoAcopio() {
  const [estado, enviar, pendiente] = useActionState(crearAcopioAccion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (estado?.ok) ref.current?.reset(); }, [estado]);
  return (
    <form ref={ref} onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); startTransition(() => enviar(d)); }} className="tarjeta space-y-3 p-4">
      <p className="font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">Nuevo acopio</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block"><span className="etiqueta">Nombre *</span><input name="nombre" className="input" placeholder="Ej.: Tanque campo La Esperanza" defaultValue={estado?.valores?.nombre} /></label>
        <label className="block"><span className="etiqueta">Ubicación</span><input name="ubicacion" className="input" defaultValue={estado?.valores?.ubicacion} /></label>
        <div className="flex items-end"><button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : "Crear acopio"}</button></div>
      </div>
      {estado?.error && <Aviso tipo="error">{estado.error}</Aviso>}
      {estado?.ok && <Aviso>{estado.mensaje}</Aviso>}
    </form>
  );
}

export interface OpcionesAcopio { equipos: Op[]; campos: Op[]; choferes: Op[]; proveedores: Op[] }

/** Ingreso, salida (para qué se usó) o ajuste por medición. */
export function FormMovimientoAcopio({ acopioId, opciones, costo }: { acopioId: number; opciones: OpcionesAcopio; costo: number }) {
  const [estado, enviar, pendiente] = useActionState(movimientoAcopioAccion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const [tipo, setTipo] = useState("SALIDA");
  const [destino, setDestino] = useState("EQUIPO");
  useEffect(() => { if (estado?.ok) ref.current?.reset(); }, [estado]);
  const v = estado?.ok ? {} : estado?.valores ?? {};
  const hoy = new Date().toISOString().slice(0, 10);
  return (
    <form ref={ref} onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); startTransition(() => enviar(d)); }} className="tarjeta space-y-3 p-4">
      <input type="hidden" name="acopioId" value={acopioId} />
      <input type="hidden" name="tipo" value={tipo} />
      <div className="flex flex-wrap gap-2">
        {[["SALIDA", "Salida (uso)"], ["INGRESO", "Ingreso de litros"], ["AJUSTE", "Ajuste por medición"]].map(([k, t]) => (
          <button key={k} type="button" onClick={() => setTipo(k)} className={tipo === k ? "btn-primario" : "btn-secundario"}>{t}</button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <label className="block"><span className="etiqueta">Fecha *</span><input type="date" name="fecha" defaultValue={v.fecha ?? hoy} className="input" /></label>
        {tipo === "AJUSTE" ? (
          <>
            <label className="block"><span className="etiqueta">Litros medidos en el tanque *</span><input name="litrosMedidos" inputMode="decimal" className="input" defaultValue={v.litrosMedidos} /></label>
            <label className="block sm:col-span-2"><span className="etiqueta">Motivo *</span><input name="motivo" className="input" defaultValue={v.motivo} placeholder="Ej.: medición con varilla" /></label>
          </>
        ) : (
          <label className="block"><span className="etiqueta">Litros *</span><input name="litros" inputMode="decimal" className="input" defaultValue={v.litros} /></label>
        )}
        {tipo === "INGRESO" && (
          <>
            <label className="block"><span className="etiqueta">Precio por litro *</span><input name="precioLitro" inputMode="decimal" className="input" defaultValue={v.precioLitro} /></label>
            <label className="block"><span className="etiqueta">Proveedor</span><select name="proveedorId" className="input" defaultValue={v.proveedorId ?? ""}><option value="">—</option>{opciones.proveedores.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></label>
            <label className="block"><span className="etiqueta">Comprobante</span><input name="comprobante" className="input" defaultValue={v.comprobante} /></label>
          </>
        )}
        {tipo === "SALIDA" && (
          <div className="block sm:col-span-2">
            <span className="etiqueta">¿Para qué se usó? *</span>
            <input type="hidden" name="destino" value={destino} />
            <div className="flex flex-wrap gap-3 pt-2 text-sm">
              {[["EQUIPO", "Equipo / camioneta"], ["CAMPO", "Campo"], ["OTRO", "Otro"]].map(([k, t]) => (
                <label key={k} className="flex items-center gap-1"><input type="radio" checked={destino === k} onChange={() => setDestino(k)} /> {t}</label>
              ))}
            </div>
          </div>
        )}
      </div>
      {tipo === "SALIDA" && (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {destino === "EQUIPO" && (
            <>
              <label className="block sm:col-span-2"><span className="etiqueta">Equipo / camioneta (dominio) *</span><select name="equipoId" className="input" defaultValue={v.equipoId ?? ""}><option value="">Elegí…</option>{opciones.equipos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></label>
              <label className="block"><span className="etiqueta">Chofer</span><select name="choferId" className="input" defaultValue={v.choferId ?? ""}><option value="">—</option>{opciones.choferes.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></label>
              <label className="block"><span className="etiqueta">Odómetro (km)</span><input name="odometro" inputMode="numeric" className="input" defaultValue={v.odometro} /></label>
            </>
          )}
          {destino === "CAMPO" && (
            <label className="block sm:col-span-2"><span className="etiqueta">Campo *</span><select name="campoId" className="input" defaultValue={v.campoId ?? ""}><option value="">Elegí…</option>{opciones.campos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></label>
          )}
          {destino === "OTRO" && (
            <label className="block sm:col-span-2"><span className="etiqueta">¿Para qué? (con el dominio si es un vehículo) *</span><input name="destinoTexto" className="input" defaultValue={v.destinoTexto} placeholder="Ej.: camioneta AB123CD de un contratista" /></label>
          )}
          <label className="block sm:col-span-2"><span className="etiqueta">Observaciones</span><input name="observaciones" className="input" defaultValue={v.observaciones} /></label>
        </div>
      )}
      {tipo === "SALIDA" && <p className="text-xs text-gray-500">Sale al costo promedio del acopio ({costo > 0 ? `$ ${costo.toLocaleString("es-AR", { maximumFractionDigits: 2 })} por litro` : "todavía sin costo"}). Si es un equipo queda como carga de combustible del equipo; si es un campo, como gasto de combustible del campo en la campaña.</p>}
      <div className="flex items-center gap-3">
        <button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : "Registrar"}</button>
      </div>
      {estado?.error && <Aviso tipo="error">{estado.error}</Aviso>}
      {estado?.ok && <Aviso>{estado.mensaje}</Aviso>}
    </form>
  );
}
