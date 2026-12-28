"use client";
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { Combo, type OpcionCombo } from "@/components/Combo";
import { parsearNumero } from "@/lib/validaciones";
import { importeEn } from "@/lib/formato";
import type { EstadoCompra } from "./acciones";
import { CampoMonto } from "@/components/CampoMonto";
import "./Compras.css";

export type ArticuloCompra = OpcionCombo & { tipo: string; unidad: string; precio?: string; alicuota?: string; moneda?: string };
export interface OpcionesOrden {
  proveedores: OpcionCombo[];
  depositos: OpcionCombo[];
  articulos: ArticuloCompra[];
  equipos: OpcionCombo[];
  campos: OpcionCombo[];
  centros: OpcionCombo[];
  alicuotas: string[];
}
/** precioMoneda (FB-495): moneda del último precio pagado que se propuso (si se elige la otra moneda, el precio propuesto se borra) */
export interface LineaForm { clave: number; articuloId: string; cantidad: string; precioUnitario: string; alicuotaIva: string; detalle: string; precioMoneda?: string }

const numero = (s: string) => { const p = parsearNumero(s ?? ""); return p && p !== "NaN" ? Number(p) : 0; };
const aTexto = (v: string | undefined) => (v ? String(Number(v)).replace(".", ",") : "");

export function FormOrden({ accion, opciones, valores, lineas: iniciales, cancelarHref, puedeEnviar }: {
  accion: (p: EstadoCompra, f: FormData) => Promise<EstadoCompra>;
  opciones: OpcionesOrden;
  valores: Record<string, string>;
  lineas: Omit<LineaForm, "clave">[];
  cancelarHref: string;
  puedeEnviar: boolean;
}) {
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  const [proveedor, setProveedor] = useState(valores.proveedorId ?? "");
  const [centro, setCentro] = useState(valores.centroCosto ?? "");
  const [moneda, setMoneda] = useState(valores.moneda ?? ""); // FB-495: se elige siempre (pesos o dólares)
  const pesos = (v: number) => importeEn(v, moneda === "USD" ? "USD" : "ARS");
  const elegirMoneda = (m: string) => {
    setMoneda(m);
    // Un último precio propuesto en la otra moneda no sirve: se borra para cargarlo de nuevo
    setLineas((ls) => ls.map((l) => (l.precioMoneda && l.precioMoneda !== m ? { ...l, precioUnitario: "", precioMoneda: undefined } : l)));
  };
  const [lineas, setLineas] = useState<LineaForm[]>(() => (iniciales.length ? iniciales : [{ articuloId: "", cantidad: "", precioUnitario: "", alicuotaIva: "21", detalle: "" }]).map((l, i) => ({ ...l, clave: i })));
  const err = estado?.errores ?? {};
  const E = ({ k }: { k: string }) => (err[k] ? <p className="mt-1 text-xs text-red-600">{err[k]}</p> : null);

  const cambiar = (clave: number, cambios: Partial<LineaForm>) => setLineas((ls) => ls.map((l) => (l.clave === clave ? { ...l, ...cambios } : l)));
  const elegirArticulo = (clave: number, valor: string) => {
    const a = opciones.articulos.find((x) => x.valor === valor);
    const actual = lineas.find((l) => l.clave === clave);
    // Propone el último precio pagado (se puede cambiar).
    const sirve = a?.precio && (!moneda || (a.moneda ?? "ARS") === moneda); // FB-495: solo si es en la moneda elegida
    cambiar(clave, { articuloId: valor, ...(a && !actual?.precioUnitario && sirve ? { precioUnitario: aTexto(a.precio), alicuotaIva: a.alicuota ? String(Number(a.alicuota)) : "21", precioMoneda: a.moneda ?? "ARS" } : {}) });
  };
  const totales = lineas.reduce((t, l) => {
    const s = Math.round(numero(l.cantidad) * numero(l.precioUnitario) * 100) / 100;
    const i = Math.round(s * numero(l.alicuotaIva) + Number.EPSILON) / 100;
    return { subtotal: t.subtotal + s, iva: t.iva + i };
  }, { subtotal: 0, iva: 0 });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const datos = new FormData(e.currentTarget);
        const boton = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        if (boton?.value === "1") datos.set("enviar", "1");
        startTransition(() => enviar(datos));
      }}
      className="space-y-5"
    >
      {estado?.mensaje && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</p>}
      <section className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div><label className="etiqueta" htmlFor="fecha">Fecha *</label><input id="fecha" type="date" name="fecha" defaultValue={valores.fecha} className="input" /><E k="fecha" /></div>
        <div className="lg:col-span-2">
          <Combo id="proveedorId" name="proveedorId" label="Proveedor" opciones={opciones.proveedores} valor={proveedor} onChange={setProveedor} error={err.proveedorId} placeholder="Escribí para buscar (se puede definir después)" />
          <p className="mt-1 text-xs text-gray-500">Obligatorio para emitir la orden; en una solicitud puede quedar vacío.</p>
        </div>
        <div><label className="etiqueta" htmlFor="depositoId">Depósito de destino *</label>
          <select id="depositoId" name="depositoId" defaultValue={valores.depositoId ?? opciones.depositos[0]?.valor ?? ""} className="input">{opciones.depositos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select><E k="depositoId" /></div>
        <div><label className="etiqueta" htmlFor="centroCosto">Centro de costo</label>
          <select id="centroCosto" name="centroCosto" value={centro} onChange={(e) => setCentro(e.target.value)} className="input"><option value="">—</option>{opciones.centros.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select><E k="centroCosto" /></div>
        {(centro === "FLOTA" || centro === "TRANSPORTE" || valores.equipoId) && (
          <div><label className="etiqueta" htmlFor="equipoId">Para el equipo</label>
            <select id="equipoId" name="equipoId" defaultValue={valores.equipoId ?? ""} className="input"><option value="">— General —</option>{opciones.equipos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select><E k="equipoId" /></div>
        )}
        {(centro === "AGRICULTURA" || valores.campoId) && (
          <div><label className="etiqueta" htmlFor="campoId">Para el campo</label>
            <select id="campoId" name="campoId" defaultValue={valores.campoId ?? ""} className="input"><option value="">— General —</option>{opciones.campos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select><E k="campoId" /></div>
        )}
        <div><label className="etiqueta" htmlFor="fechaEntrega">Entrega prevista</label><input id="fechaEntrega" type="date" name="fechaEntrega" defaultValue={valores.fechaEntrega} className="input" /><E k="fechaEntrega" /></div>
        <div><label className="etiqueta" htmlFor="condicionPago">Condición de pago</label><input id="condicionPago" name="condicionPago" defaultValue={valores.condicionPago} placeholder="Ej. 30 días, contado" className="input" /></div>
        <fieldset className="orden-moneda">
          <legend className="etiqueta">¿Los precios son en pesos o en dólares? *</legend>
          <div className="orden-moneda__opciones">
            <label className="orden-moneda__opcion"><input type="radio" name="moneda" value="ARS" checked={moneda === "ARS"} onChange={() => elegirMoneda("ARS")} /> Pesos ($)</label>
            <label className="orden-moneda__opcion"><input type="radio" name="moneda" value="USD" checked={moneda === "USD"} onChange={() => elegirMoneda("USD")} /> Dólares (US$)</label>
          </div>
          <E k="moneda" />
        </fieldset>
        <div className="sm:col-span-2 lg:col-span-4"><label className="etiqueta" htmlFor="observaciones">Observaciones</label><input id="observaciones" name="observaciones" defaultValue={valores.observaciones} className="input" /></div>
      </section>

      <section className="tarjeta p-4">
        <h2 className="mb-3 font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">Artículos</h2>
        <E k="lineas" />
        <div className="space-y-3">
          {lineas.map((l, i) => {
            const a = opciones.articulos.find((x) => x.valor === l.articuloId);
            const sub = Math.round(numero(l.cantidad) * numero(l.precioUnitario) * 100) / 100;
            return (
              <div key={l.clave} className="rounded-md border border-gray-100 p-3">
                <div className="grid items-start gap-2 md:grid-cols-[3fr_1fr_1.3fr_0.8fr_1.2fr_auto]">
                  <Combo id={`art-${l.clave}`} name="linArticulo" label="Artículo" opciones={opciones.articulos} valor={l.articuloId} onChange={(v) => elegirArticulo(l.clave, v)} />
                  <div><label className="etiqueta">Cantidad{a ? ` (${a.unidad.toLowerCase()})` : ""}</label><input name="linCantidad" inputMode="decimal" value={l.cantidad} onChange={(e) => cambiar(l.clave, { cantidad: e.target.value })} className="input" /></div>
                  <div><label className="etiqueta">Precio unit. (sin IVA){moneda === "USD" ? " en US$" : moneda === "ARS" ? " en $" : ""}</label><CampoMonto name="linPrecio" value={l.precioUnitario} onValor={(valor) => cambiar(l.clave, { precioUnitario: valor, precioMoneda: undefined })} className="input" /></div>
                  <div><label className="etiqueta">IVA %</label>
                    <select name="linIva" value={l.alicuotaIva} onChange={(e) => cambiar(l.clave, { alicuotaIva: e.target.value })} className="input">{opciones.alicuotas.map((x) => <option key={x} value={x}>{x.replace(".", ",")}</option>)}</select></div>
                  <div><span className="etiqueta">Subtotal</span><p className="py-2 text-right text-sm font-medium">{pesos(sub)}</p></div>
                  <div className="pt-6">{lineas.length > 1 && <button type="button" className="text-sm text-red-700 hover:underline" onClick={() => setLineas((ls) => ls.filter((x) => x.clave !== l.clave))} aria-label="Quitar artículo">Quitar</button>}</div>
                </div>
                <input name="linDetalle" value={l.detalle} onChange={(e) => cambiar(l.clave, { detalle: e.target.value })} placeholder="Detalle / especificación (opcional)" className="input mt-2 text-sm" />
                {a?.tipo === "CUBIERTA" && <p className="mt-1 text-xs text-gray-500">Cubierta: al recibirla se da de alta cada unidad con su código (CUB-0001…).</p>}
                <E k={`linea${i}`} />
              </div>
            );
          })}
        </div>
        <button type="button" className="mt-3 text-sm text-marca-700 hover:underline" onClick={() => setLineas((ls) => [...ls, { clave: Math.max(...ls.map((x) => x.clave)) + 1, articuloId: "", cantidad: "", precioUnitario: "", alicuotaIva: "21", detalle: "" }])}>+ Agregar artículo</button>
        <p className="mt-1 text-xs text-gray-500">¿No está el artículo? <Link href="/articulos/nuevo" target="_blank" className="text-marca-700 hover:underline">Crealo en Artículos</Link> y volvé a buscarlo.</p>
        {moneda === "USD" && <p className="orden-moneda__nota">Orden en dólares: al recibir la mercadería, el costo del stock se pasa a pesos con el dólar divisa del día de la recepción.</p>}
        <dl className="ml-auto mt-4 grid max-w-xs grid-cols-2 gap-1 text-sm">
          <dt className="text-gray-500">Subtotal</dt><dd className="text-right">{pesos(totales.subtotal)}</dd>
          <dt className="text-gray-500">IVA</dt><dd className="text-right">{pesos(totales.iva)}</dd>
          <dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{pesos(totales.subtotal + totales.iva)}</dd>
        </dl>
      </section>

      <div className="barra-guardar">
        <button className="btn-secundario" value="0" disabled={pendiente}>{pendiente ? "Guardando…" : "Guardar borrador"}</button>
        {puedeEnviar && <button className="btn-primario" value="1" disabled={pendiente}>Guardar y enviar a aprobación</button>}
        <Link href={cancelarHref} className="btn-secundario">Cancelar</Link>
      </div>
    </form>
  );
}
