"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { crearMantenimientoAccion } from "./acciones";
import { CampoMonto } from "@/components/CampoMonto";

type Op = { valor: string; etiqueta: string };

export function FormMantenimiento({ equipos, talleres, repuestos, depositos, servicios }: { equipos: Op[]; talleres: Op[]; repuestos: (Op & { stock: string })[]; depositos: Op[]; servicios: string[] }) {
  const [estado, enviar, pendiente] = useActionState(crearMantenimientoAccion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const [lineas, setLineas] = useState(1);
  useEffect(() => { if (estado?.ok) { ref.current?.reset(); setLineas(1); } }, [estado]);
  const err = estado?.errores ?? {};
  const v = estado?.valores ?? {};
  const hoy = new Date().toISOString().slice(0, 10);
  const E = ({ k }: { k: string }) => (err[k] ? <span className="text-xs text-red-600">{err[k]}</span> : null);
  return (
    <form ref={ref} onSubmit={(e) => { e.preventDefault(); const datos = new FormData(e.currentTarget); startTransition(() => enviar(datos)); }} className="tarjeta space-y-3 p-4">
      <p className="font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">Registrar mantenimiento</p>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <label className="block lg:col-span-2"><span className="etiqueta">Vehículo / máquina *</span>
          <select name="equipoId" defaultValue={v.equipoId ?? ""} className="input"><option value="">Seleccionar…</option>{equipos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select><E k="equipoId" /></label>
        <label className="block"><span className="etiqueta">Fecha *</span><input type="date" name="fecha" defaultValue={v.fecha ?? hoy} className="input" /><E k="fecha" /></label>
        <label className="block"><span className="etiqueta">Tipo *</span><select name="tipo" defaultValue={v.tipo ?? "PREVENTIVO"} className="input"><option value="PREVENTIVO">Preventivo</option><option value="CORRECTIVO">Correctivo</option></select></label>
        <label className="block lg:col-span-2"><span className="etiqueta">Servicio *</span><input name="servicio" list="servicios" defaultValue={v.servicio} placeholder="Ej. Service 20.000 km, cambio de embrague" className="input" /><E k="servicio" />
          <datalist id="servicios">{servicios.map((s) => <option key={s} value={s} />)}</datalist></label>
        <label className="block"><span className="etiqueta">Km del equipo</span><input name="km" inputMode="numeric" defaultValue={v.km} className="input" /></label>
        <label className="block"><span className="etiqueta">Horas (máquinas)</span><input name="horas" inputMode="decimal" defaultValue={v.horas} className="input" /></label>
        <label className="block lg:col-span-2"><span className="etiqueta">Taller</span><select name="tallerId" defaultValue={v.tallerId ?? ""} className="input"><option value="">Propio / sin taller</option>{talleres.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Mano de obra ($)</span><CampoMonto name="manoObra" defaultValue={v.manoObra} className="input" /></label>
        <label className="block"><span className="etiqueta">Detalle</span><input name="descripcion" defaultValue={v.descripcion} className="input" /></label>
      </div>
      <fieldset className="rounded-md border border-gray-200 p-3">
        <legend className="px-1 text-sm font-medium text-gray-700">Repuestos usados (se descuentan del stock a su costo)</legend>
        {Array.from({ length: lineas }).map((_, i) => (
          <div key={i} className="mb-2 grid gap-2 sm:grid-cols-[2fr_1fr_1fr]">
            <select name="repArticulo" className="input" defaultValue=""><option value="">— Repuesto —</option>{repuestos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta} (stock {o.stock})</option>)}</select>
            <select name="repDeposito" className="input" defaultValue={depositos[0]?.valor ?? ""}>{depositos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
            <input name="repCantidad" inputMode="decimal" placeholder="Cantidad" className="input" />
            {err[`repuesto${i}`] && <span className="text-xs text-red-600">{err[`repuesto${i}`]}</span>}
          </div>
        ))}
        <button type="button" className="text-sm text-marca-700 hover:underline" onClick={() => setLineas((n) => n + 1)}>+ otro repuesto</button>
        {repuestos.length === 0 && <p className="text-xs text-gray-500">No hay repuestos con stock. Se cargan en Stock → Repuestos e ingresos.</p>}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block"><span className="etiqueta">Próximo service: fecha</span><input type="date" name="proximaFecha" defaultValue={v.proximaFecha} className="input" /><E k="proximaFecha" /></label>
        <label className="block"><span className="etiqueta">Próximo service: km</span><input name="proximoKm" inputMode="numeric" defaultValue={v.proximoKm} className="input" /></label>
        <label className="block"><span className="etiqueta">Próximo service: horas</span><input name="proximasHoras" inputMode="decimal" defaultValue={v.proximasHoras} className="input" /></label>
      </div>
      <div className="barra-guardar">
        <button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : "Registrar mantenimiento"}</button>
        {estado?.mensaje && <p className={`text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`}>{estado.mensaje}</p>}
      </div>
    </form>
  );
}
