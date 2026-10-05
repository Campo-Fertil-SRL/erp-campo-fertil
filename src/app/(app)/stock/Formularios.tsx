"use client";
import { startTransition, useActionState, useEffect, useRef } from "react";
import { ingresoAccion, ajusteAccion, transferenciaAccion, bajaAccion, type EstadoStock } from "./acciones";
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

export function FormAjuste({ insumos, depositos }: { insumos: Op[]; depositos: Op[] }) {
  const [e, enviar, pend] = useActionState(ajusteAccion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (e?.ok) ref.current?.reset(); }, [e]);
  return (
    <form ref={ref} onSubmit={(ev) => { ev.preventDefault(); const datos = new FormData(ev.currentTarget); startTransition(() => enviar(datos)); }} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <select name="articuloId" className="input" required><option value="">Artículo…</option>{insumos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
      <select name="depositoId" className="input">{depositos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
      <input name="cantidadContada" inputMode="decimal" placeholder="Cantidad contada" className="input" required />
      <input name="motivo" placeholder="Motivo (obligatorio)" className="input" required />
      <button className="btn-secundario" disabled={pend}>Registrar ajuste</button>
      <input type="hidden" name="fecha" value={new Date().toISOString().slice(0, 10)} />
      <Resultado e={e} />
    </form>
  );
}

export function FormTransferencia({ articulos, depositos }: { articulos: Op[]; depositos: Op[] }) {
  const [e, enviar, pend] = useActionState(transferenciaAccion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (e?.ok) ref.current?.reset(); }, [e]);
  return (
    <form ref={ref} onSubmit={(ev) => { ev.preventDefault(); const datos = new FormData(ev.currentTarget); startTransition(() => enviar(datos)); }} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
      <select name="articuloId" className="input lg:col-span-2" required aria-label="Artículo a transferir"><option value="">Artículo…</option>{articulos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
      <select name="desdeId" className="input" aria-label="Desde">{depositos.map((o) => <option key={o.valor} value={o.valor}>Desde: {o.etiqueta}</option>)}</select>
      <select name="haciaId" className="input" defaultValue={depositos[1]?.valor} aria-label="Hacia">{depositos.map((o) => <option key={o.valor} value={o.valor}>Hacia: {o.etiqueta}</option>)}</select>
      <input name="cantidad" inputMode="decimal" placeholder="Cantidad" className="input" required />
      <button className="btn-secundario" disabled={pend}>{pend ? "Guardando…" : "Transferir"}</button>
      <input name="observaciones" placeholder="Observaciones (opcional)" className="input sm:col-span-2 lg:col-span-4" />
      <input name="fecha" type="date" defaultValue={new Date().toISOString().slice(0, 10)} className="input lg:col-span-2" aria-label="Fecha" />
      <Resultado e={e} />
    </form>
  );
}

export function FormBaja({ articulos, depositos }: { articulos: Op[]; depositos: Op[] }) {
  const [e, enviar, pend] = useActionState(bajaAccion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (e?.ok) ref.current?.reset(); }, [e]);
  return (
    <form ref={ref} onSubmit={(ev) => { ev.preventDefault(); const datos = new FormData(ev.currentTarget); startTransition(() => enviar(datos)); }} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
      <select name="articuloId" className="input lg:col-span-2" required aria-label="Artículo a dar de baja"><option value="">Artículo…</option>{articulos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
      <select name="depositoId" className="input" aria-label="Depósito">{depositos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
      <input name="cantidad" inputMode="decimal" placeholder="Cantidad" className="input" required />
      <input name="motivo" placeholder="Motivo: rotura, vencido, pérdida… (obligatorio)" className="input" required />
      <button className="btn-peligro" disabled={pend}>{pend ? "Guardando…" : "Dar de baja"}</button>
      <input type="hidden" name="fecha" value={new Date().toISOString().slice(0, 10)} />
      <Resultado e={e} />
    </form>
  );
}
