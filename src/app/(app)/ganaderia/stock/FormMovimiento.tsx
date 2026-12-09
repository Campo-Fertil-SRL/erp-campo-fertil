"use client";
import { useActionState, useState } from "react";
import { CATEGORIAS_HACIENDA } from "@/lib/agro/haciendaCategorias";
import { guardarMovimientoAccion, type EstadoMov } from "./acciones";

const TIPOS = [["STOCK_INICIAL", "Stock inicial"], ["COMPRA", "Compra"], ["VENTA", "Venta"], ["TRASLADO", "Traslado (a otro campo o a un tercero)"]] as const;

/** FB-247: alta de stock inicial, compra, venta o traslado (cantidades por categoría). */
export function FormMovimiento({ campos, campoId, hoy, tipoInicial, fechaInicial, deParte }: { campos: { id: number; nombre: string }[]; campoId?: number; hoy: string; tipoInicial?: string; fechaInicial?: string; deParte?: { texto: string } }) {
  const [estado, enviar, pend] = useActionState<EstadoMov, FormData>(guardarMovimientoAccion, undefined);
  const [tipo, setTipo] = useState(tipoInicial && TIPOS.some(([k]) => k === tipoInicial) ? tipoInicial : "STOCK_INICIAL");
  const [origen, setOrigen] = useState(campoId ? String(campoId) : "");
  const [destino, setDestino] = useState("");
  return (
    <form action={enviar} key={estado?.ok ? Date.now() : "f"} className="space-y-3">
      {estado?.error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{estado.error}</p>}
      {estado?.ok && <p className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">{estado.mensaje}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="block"><span className="etiqueta">Qué es</span>
          <select name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className="input w-auto">{TIPOS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        </label>
        <label className="block"><span className="etiqueta">{tipo === "TRASLADO" ? "Sale del campo" : "Campo"}</span>
          <select name="campoId" value={origen} onChange={(e) => setOrigen(e.target.value)} required className="input w-auto"><option value="">Elegí…</option>{campos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
        <span className="mt-1 block text-xs text-gray-500" title="Para sumar un campo: asignale un encargado o un lote de uso ganadero en Campos y lotes">Solo los campos con ganado</span></label>
        {tipo === "TRASLADO" && (
          <label className="block"><span className="etiqueta">Va a</span>
            <select name="campoDestinoId" required value={destino} onChange={(e) => setDestino(e.target.value)} className="input w-auto"><option value="">Elegí…</option>{campos.filter((c) => String(c.id) !== origen).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}<option value="TERCERO">Un tercero (fuera de la empresa)</option></select>
          </label>
        )}
        {/* FB-299: a un tercero: a quién */}
        {tipo === "TRASLADO" && destino === "TERCERO" && <label className="block"><span className="etiqueta">¿A quién?</span><input name="destinoTercero" required maxLength={120} className="input w-56" placeholder="Nombre del tercero" /></label>}
        <label className="block"><span className="etiqueta">Fecha</span><input type="date" name="fecha" defaultValue={fechaInicial && fechaInicial <= hoy ? fechaInicial : hoy} max={hoy} required className="input w-auto" /></label>
      </div>
      {/* FB-300: a dónde fue lo que el encargado informó como movido (el campo de origen ya se descontó con el parte) */}
      {deParte && tipo === "TRASLADO" && <><input type="hidden" name="deParte" value="1" /><p className="rounded-md bg-orange-50 px-3 py-2 text-sm text-orange-900">Indicá a dónde fue lo que informó el encargado: <b>{deParte.texto}</b>. Ya se descontó del campo con el parte; acá solo se suma al campo de destino (si es un tercero, no se suma a ninguno). Si fueron a varios lugares, cargá uno por cada destino.</p></>}
      {tipo === "STOCK_INICIAL" && <p className="text-xs text-gray-600">Cuántos animales hay en el campo ese día (de cada categoría). Desde ahí el sistema va calculando el stock con los partes y los movimientos.</p>}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
        {CATEGORIAS_HACIENDA.map((c) => (
          <label key={c} className="block"><span className="etiqueta text-xs">{c.charAt(0) + c.slice(1).toLowerCase()}</span><input name={`cant__${c}`} inputMode="numeric" pattern="[0-9]*" className="input text-right" placeholder="0" /></label>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block flex-1"><span className="etiqueta">Observaciones</span><input name="observaciones" className="input" /></label>
        <button disabled={pend} className="btn-primario">{pend ? "Guardando…" : "Guardar"}</button>
      </div>
    </form>
  );
}
