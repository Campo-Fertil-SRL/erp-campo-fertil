"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { Combo } from "@/components/Combo";
import type { OpcionesContrato } from "@/lib/planta/contratos";
import type { EstadoContrato } from "./acciones";

/** FB-232: datos del contrato de venta de cereal (el precio se fija aparte, en la ficha). */
export function FormContrato({ opciones: o, valores: inicial, accion, cancelar }: {
  opciones: OpcionesContrato; valores: Record<string, string>; accion: (p: EstadoContrato, f: FormData) => Promise<EstadoContrato>; cancelar: string;
}) {
  const [estado, enviar, pend] = useActionState(accion, undefined);
  const [v, setV] = useState<Record<string, string>>(estado?.valores ?? inicial);
  const err = estado?.errores ?? {};
  const set = (k: string, x: string) => setV((p) => ({ ...p, [k]: x }));
  const Campo = ({ k, label, tipo = "text", ph, modo, ancho }: { k: string; label: string; tipo?: string; ph?: string; modo?: "decimal"; ancho?: string }) => (
    <label className={`block ${ancho ?? ""}`}><span className="etiqueta">{label}</span>
      <input name={k} type={tipo} inputMode={modo} placeholder={ph} value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} className={`input ${err[k] ? "!border-red-400" : ""}`} />
      {err[k] && <span className="mt-1 block text-xs text-red-700">{err[k]}</span>}
    </label>
  );
  return (
    <form action={enviar} className="space-y-4">
      {estado?.mensaje && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</div>}
      <fieldset className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="px-1 text-sm font-semibold">Contrato</legend>
        {Campo({ k: "numero", label: "N° de contrato *" })}
        {Campo({ k: "fecha", label: "Fecha *", tipo: "date" })}
        <label className="block"><span className="etiqueta">Cereal *</span>
          <select name="productoId" value={v.productoId ?? ""} onChange={(e) => set("productoId", e.target.value)} className={`input ${err.productoId ? "!border-red-400" : ""}`}>
            <option value="">Seleccionar…</option>{o.cereales.map((x) => <option key={x.valor} value={x.valor}>{x.etiqueta}</option>)}
          </select>{err.productoId && <span className="mt-1 block text-xs text-red-700">{err.productoId}</span>}
        </label>
        {Campo({ k: "toneladas", label: "Toneladas pactadas *", modo: "decimal" })}
        <div className="lg:col-span-2"><Combo id="compradorId" name="compradorId" label="Comprador" opciones={o.compradores} valor={v.compradorId ?? ""} onChange={(x) => set("compradorId", x)} requerido error={err.compradorId} /></div>
        <label className="block lg:col-span-2"><span className="etiqueta">Vendedor (razón social)</span>
          <select name="razonSocialId" value={v.razonSocialId ?? ""} onChange={(e) => set("razonSocialId", e.target.value)} className="input">
            <option value="">Sin indicar</option>{o.razones.map((x) => <option key={x.valor} value={x.valor}>{x.etiqueta}</option>)}
          </select>
        </label>
        {/* FB-249: ¿precio a fijar o precio fijo en el contrato? */}
        <fieldset className="sm:col-span-2 lg:col-span-4">
          <legend className="etiqueta">¿El precio es a fijar? *</legend>
          <div className="flex flex-wrap items-end gap-4">
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="aFijar" value="SI" checked={v.aFijar === "SI"} onChange={() => set("aFijar", "SI")} className="h-4 w-4 accent-marca-600" /> <b>Sí, a fijar</b> (el precio se fija después, en la ficha)</label>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="aFijar" value="NO" checked={v.aFijar === "NO"} onChange={() => set("aFijar", "NO")} className="h-4 w-4 accent-marca-600" /> <b>No, precio fijo</b> (lo cargo acá)</label>
            {v.aFijar === "NO" && (
              <>
                {Campo({ k: "precio", label: "Precio por tonelada *", modo: "decimal", ancho: "w-44" })}
                <label className="block"><span className="etiqueta">Moneda</span>
                  <select name="moneda" value={v.moneda ?? "USD"} onChange={(e) => set("moneda", e.target.value)} className="input w-auto"><option value="USD">Dólares</option><option value="ARS">Pesos</option></select>
                </label>
              </>
            )}
          </div>
          {err.aFijar && <span className="mt-1 block text-xs text-red-700">{err.aFijar}</span>}
        </fieldset>
        {Campo({ k: "entregaDesde", label: "Entrega desde", tipo: "date" })}
        {Campo({ k: "entregaHasta", label: "Entrega hasta", tipo: "date" })}
        {Campo({ k: "destino", label: "Destino / puerto" })}
        {Campo({ k: "corredor", label: "Corredor" })}
        <label className="block sm:col-span-2 lg:col-span-4"><span className="etiqueta">Observaciones</span>
          <textarea name="observaciones" rows={2} value={v.observaciones ?? ""} onChange={(e) => set("observaciones", e.target.value)} className="input" />
        </label>
      </fieldset>
      <p className="text-sm text-gray-600">{v.aFijar === "NO" ? "El precio queda fijo para todas las toneladas del contrato." : "A fijar: el precio se fija después, en la ficha del contrato (antes o después de entregar, todo junto o por partes)."}</p>
      <div className="flex gap-2">
        <button className="btn-primario" disabled={pend}>{pend ? "Guardando…" : "Guardar"}</button>
        <Link href={cancelar} className="btn-secundario">Cancelar</Link>
      </div>
    </form>
  );
}
