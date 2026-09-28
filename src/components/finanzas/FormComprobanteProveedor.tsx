"use client";
import { startTransition, useActionState, useEffect, useState } from "react";
import { Combo, type OpcionCombo } from "@/components/Combo";
import { parsearNumero } from "@/lib/validaciones";
import { pesos } from "@/lib/formato";
import type { EstadoFin } from "@/app/(app)/finanzas-acciones";
import type { Pendiente } from "./FormCobroPago";

type Orden = { id: number; nombre: string; neto: string; iva: string; centroCosto: string };
type Datos = { ordenes: Orden[]; pendientes: Pendiente[] };
const n = (s: string) => { const p = parsearNumero(s ?? ""); return p && p !== "NaN" ? Number(p) : 0; };
const aTexto = (v: string) => String(Number(v)).replace(".", ",");

/** Carga de un comprobante recibido de un proveedor (factura, ND o NC), opcionalmente vinculado a una orden de compra. */
export function FormComprobanteProveedor({ accion, proveedores, cargar, centros, proveedorInicial, ordenInicial }: {
  accion: (p: EstadoFin, f: FormData) => Promise<EstadoFin>;
  proveedores: OpcionCombo[];
  cargar: (id: number) => Promise<Datos>;
  centros: OpcionCombo[];
  proveedorInicial?: string;
  ordenInicial?: string;
}) {
  const [estado, enviar, enviando] = useActionState(accion, undefined);
  const [proveedor, setProveedor] = useState(proveedorInicial ?? "");
  const [datos, setDatos] = useState<Datos | null>(null);
  const [tipo, setTipo] = useState("FACTURA");
  const [orden, setOrden] = useState(ordenInicial ?? "");
  const [neto, setNeto] = useState(""), [iva, setIva] = useState(""), [otros, setOtros] = useState("");
  const [centro, setCentro] = useState("");
  const err = estado?.errores ?? {};
  const E = ({ k }: { k: string }) => (err[k] ? <p className="mt-1 text-xs text-red-600">{err[k]}</p> : null);

  useEffect(() => {
    if (!proveedor) { setDatos(null); return; }
    let vigente = true;
    cargar(Number(proveedor)).then((d) => { if (vigente) setDatos(d); });
    return () => { vigente = false; };
  }, [proveedor, cargar]);
  useEffect(() => {
    // Al elegir la orden se proponen su neto, IVA y centro de costo (se pueden corregir con lo que dice la factura).
    const o = datos?.ordenes.find((x) => String(x.id) === orden);
    if (o) { setNeto(aTexto(o.neto)); setIva(aTexto(o.iva)); if (o.centroCosto) setCentro(o.centroCosto); }
  }, [orden, datos]);

  const hoy = new Date().toISOString().slice(0, 10);
  return (
    <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => enviar(f)); }} className="space-y-5">
      {estado?.mensaje && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</p>}
      <section className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div className="lg:col-span-3"><Combo id="proveedorId" name="proveedorId" label="Proveedor" requerido opciones={proveedores} valor={proveedor} onChange={(v) => { setProveedor(v); setOrden(""); }} error={err.proveedorId} /></div>
        <div><label className="etiqueta" htmlFor="tipo">Comprobante *</label>
          <select id="tipo" name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className="input"><option value="FACTURA">Factura</option><option value="NOTA_DEBITO">Nota de débito</option><option value="NOTA_CREDITO">Nota de crédito</option></select></div>
        <div><label className="etiqueta" htmlFor="letra">Letra *</label><select id="letra" name="letra" defaultValue="A" className="input">{["A", "B", "C", "M", "X"].map((l) => <option key={l} value={l}>{l}</option>)}</select></div>
        <div className="grid grid-cols-[1fr_1.6fr] gap-2">
          <div><label className="etiqueta" htmlFor="puntoVenta">P. venta *</label><input id="puntoVenta" name="puntoVenta" inputMode="numeric" className="input" /><E k="puntoVenta" /></div>
          <div><label className="etiqueta" htmlFor="numero">Número *</label><input id="numero" name="numero" inputMode="numeric" className="input" /><E k="numero" /></div>
        </div>
        <div><label className="etiqueta" htmlFor="fecha">Fecha *</label><input id="fecha" type="date" name="fecha" defaultValue={hoy} className="input" /><E k="fecha" /></div>
        <div><label className="etiqueta" htmlFor="vencimiento">Vencimiento</label><input id="vencimiento" type="date" name="vencimiento" className="input" /><E k="vencimiento" /></div>
        <div className="lg:col-span-2"><label className="etiqueta" htmlFor="ordenCompraId">Orden de compra</label>
          <select id="ordenCompraId" name="ordenCompraId" value={orden} onChange={(e) => setOrden(e.target.value)} className="input"><option value="">— Sin orden (servicio, combustible, gasto) —</option>{(datos?.ordenes ?? []).map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select><E k="ordenCompraId" /></div>
        <div className="lg:col-span-2"><label className="etiqueta" htmlFor="centroCosto">Centro de costo</label>
          <select id="centroCosto" name="centroCosto" value={centro} onChange={(e) => setCentro(e.target.value)} className="input"><option value="">—</option>{centros.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></div>
        <div className="lg:col-span-4"><label className="etiqueta" htmlFor="concepto">Concepto</label><input id="concepto" name="concepto" placeholder="Ej. Repuestos, service, combustible de septiembre" className="input" /></div>
        {tipo !== "FACTURA" && (
          <div className="lg:col-span-2"><label className="etiqueta" htmlFor="comprobanteAsociadoId">Se aplica a la factura</label>
            <select id="comprobanteAsociadoId" name="comprobanteAsociadoId" defaultValue="" className="input"><option value="">— Ninguna (a cuenta) —</option>{(datos?.pendientes ?? []).filter((p) => p.tipo === "FACTURA").map((p) => <option key={p.id} value={p.id}>{p.nombre} · pendiente {pesos(p.pendiente)}</option>)}</select><E k="comprobanteAsociadoId" /></div>
        )}
      </section>
      <section className="tarjeta grid gap-4 p-4 sm:grid-cols-4">
        <div><label className="etiqueta" htmlFor="neto">Neto gravado + no gravado *</label><input id="neto" name="neto" inputMode="decimal" value={neto} onChange={(e) => setNeto(e.target.value)} className="input" /><E k="neto" /></div>
        <div><label className="etiqueta" htmlFor="iva">IVA</label><input id="iva" name="iva" inputMode="decimal" value={iva} onChange={(e) => setIva(e.target.value)} className="input" /><E k="iva" />
          <button type="button" className="mt-1 text-xs text-marca-700 hover:underline" onClick={() => setIva(String(Math.round(n(neto) * 21) / 100).replace(".", ","))}>Calcular 21 %</button></div>
        <div><label className="etiqueta" htmlFor="otrosImpuestos">Percepciones / otros</label><input id="otrosImpuestos" name="otrosImpuestos" inputMode="decimal" value={otros} onChange={(e) => setOtros(e.target.value)} className="input" /><E k="otrosImpuestos" /></div>
        <div><span className="etiqueta">Total</span><p className="py-2 text-xl font-semibold">{pesos(n(neto) + n(iva) + n(otros))}</p></div>
        <label className="flex items-start gap-2 text-sm sm:col-span-4">
          <input type="checkbox" name="esGasto" value="1" disabled={!!orden} className="mt-1" />
          <span><b>Es un gasto de estructura</b> (honorarios, alquiler, servicios, seguros de oficina…) que no se carga en ningún otro módulo. Entra al estado de resultados con su centro de costo.{err.esGasto && <span className="block text-xs text-red-600">{err.esGasto}</span>}</span>
        </label>
        <p className="text-xs text-gray-500 sm:col-span-4">Si no se marca, la factura solo genera la deuda con el proveedor: el costo ya queda registrado por la compra, el combustible, el mantenimiento o el gasto de flota/agrícola correspondiente (no se cuenta dos veces).</p>
      </section>
      <div className="barra-guardar"><button className="btn-primario" disabled={enviando}>{enviando ? "Guardando…" : "Registrar comprobante"}</button></div>
    </form>
  );
}
