"use client";
import { startTransition, useActionState, useEffect, useRef } from "react";
import { ingresoAccion, type EstadoStock } from "./acciones";
import { CampoMonto } from "@/components/CampoMonto";

type Op = { valor: string; etiqueta: string };

function Resultado({ e }: { e: EstadoStock }) {
  if (!e?.mensaje) return null;
  return <p className={`text-sm sm:col-span-full ${e.ok ? "text-green-700" : "text-red-700"}`}>{e.mensaje}</p>;
}

export function FormIngreso({ insumos, depositos, proveedores }: { insumos: Op[]; depositos: Op[]; proveedores: Op[] }) {
  const [e, enviar, pend] = useActionState(ingresoAccion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (e?.ok) ref.current?.reset(); }, [e]);
  return (
    <form ref={ref} onSubmit={(ev) => { ev.preventDefault(); const datos = new FormData(ev.currentTarget); startTransition(() => enviar(datos)); }} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <select name="articuloId" className="input" required><option value="">Artículo…</option>{insumos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
      <select name="depositoId" className="input">{depositos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
      <input name="cantidad" inputMode="decimal" placeholder="Cantidad" className="input" required />
      <CampoMonto name="costoUnitario" placeholder="Costo unitario $" className="input" required />
      <input name="fecha" type="date" defaultValue={new Date().toISOString().slice(0, 10)} className="input" />
      <select name="proveedorId" className="input"><option value="">Proveedor (opcional)</option>{proveedores.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
      <input name="comprobante" placeholder="Comprobante / remito" className="input" />
      <input name="loteProveedor" placeholder="Lote del fabricante" className="input" />
      <div><label className="etiqueta">Vencimiento (si corresponde)</label><input name="vencimiento" type="date" className="input" /></div>
      <input name="observaciones" placeholder="Observaciones" className="input sm:col-span-2 self-end" />
      <button className="btn-primario self-end" disabled={pend}>{pend ? "Guardando…" : "Registrar ingreso"}</button>
      <Resultado e={e} />
    </form>
  );
}
