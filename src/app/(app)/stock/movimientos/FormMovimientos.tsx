"use client";
// FB-356: ajuste, transferencia, baja o entrega a terceros de varios productos a la vez (un renglón por producto).
// FB-496: movimiento interno: consumo para la campaña sin un campo en especial (el costo se reparte por hectáreas).
import { startTransition, useActionState, useEffect, useState } from "react";
import { movimientosAccion, type EstadoStock } from "../acciones";
import { SelectorLote } from "@/components/SelectorLote";
import type { LotesPorArticulo } from "@/lib/agro/lotesTipos";
import { TIPOS_ENTREGA } from "@/lib/agro/tiposEntrega";

type Op = { valor: string; etiqueta: string };
export type TipoMov = "ajuste" | "transferencia" | "baja" | "entrega" | "interno";
type Renglon = { id: number; art: string; dep: string };

export function FormMovimientos({ tipo, articulos, depositos, lotes, terceros, stock, remitos = {}, ciclos = [], cicloInicial = "" }: { tipo: TipoMov; articulos: Op[]; depositos: Op[]; lotes: LotesPorArticulo; terceros: string[]; stock: Record<string, string>; remitos?: Record<string, string>; ciclos?: string[]; cicloInicial?: string }) {
  const [e, enviar, pend] = useActionState(movimientosAccion.bind(null, tipo), undefined as EstadoStock);
  const hoy = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const dep0 = depositos[0]?.valor ?? "";
  const [desde, setDesde] = useState(dep0);
  const nuevo = (id: number): Renglon => ({ id, art: "", dep: dep0 });
  const [filas, setFilas] = useState<Renglon[]>([nuevo(0)]);
  const [vuelta, setVuelta] = useState(0); // para limpiar el formulario después de guardar
  useEffect(() => { if (e?.ok) { setFilas([nuevo(0)]); setVuelta((v) => v + 1); } }, [e]); // eslint-disable-line react-hooks/exhaustive-deps
  const cambiar = (id: number, k: "art" | "dep", v: string) => setFilas((fs) => fs.map((f) => (f.id === id ? { ...f, [k]: v } : f)));
  const depFila = (f: Renglon) => (tipo === "transferencia" ? desde : f.dep);
  const unidad = (art: string) => articulos.find((a) => a.valor === art)?.etiqueta.match(/\(([^)]+)\)$/)?.[1] ?? "";
  const boton = { ajuste: "Registrar ajuste", transferencia: "Transferir", baja: "Dar de baja", entrega: "Registrar entrega", interno: "Registrar movimiento interno" }[tipo];
  return (
    <form key={vuelta} onSubmit={(ev) => { ev.preventDefault(); const datos = new FormData(ev.currentTarget); startTransition(() => enviar(datos)); }} className="space-y-4">
      {/* Lo común a todos los productos */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block"><span className="etiqueta">Fecha</span><input name="fecha" type="date" defaultValue={hoy} className="input" required /></label>
        {tipo === "transferencia" && (<>
          <label className="block"><span className="etiqueta">Desde el depósito</span><select name="desdeId" className="input" value={desde} onChange={(ev) => setDesde(ev.target.value)}>{depositos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></label>
          <label className="block"><span className="etiqueta">Hacia el depósito</span><select name="haciaId" className="input" defaultValue={depositos.find((d) => d.valor !== desde)?.valor}>{depositos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></label>
        </>)}
        {tipo === "interno" && <label className="block"><span className="etiqueta">Campaña *</span><select name="ciclo" required defaultValue={ciclos.includes(cicloInicial) ? cicloInicial : ciclos[0] ?? ""} className="input">{ciclos.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>}
        {tipo === "interno" && <label className="block lg:col-span-2"><span className="etiqueta">Motivo *</span><input name="motivo" required className="input" placeholder="Ej. combustible de la casilla, insumos generales" /></label>}
        {(tipo === "ajuste" || tipo === "baja") && <label className="block lg:col-span-2"><span className="etiqueta">Motivo *</span><input name="motivo" required className="input" placeholder={tipo === "ajuste" ? "Ej. conteo de fin de mes" : "Rotura, vencido, pérdida…"} /></label>}
        {tipo === "entrega" && (<>
          <label className="block"><span className="etiqueta">Tipo *</span><select name="tipoEntrega" required defaultValue="" className="input"><option value="">Elegí…</option>{Object.entries(TIPOS_ENTREGA).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
          <label className="block"><span className="etiqueta">A quién (cliente / tercero) *</span><input name="destinatario" list="terceros-entrega" required autoComplete="off" className="input" /></label>
          <datalist id="terceros-entrega">{terceros.map((t) => <option key={t} value={t} />)}</datalist>
          <label className="block"><span className="etiqueta">Otro comprobante (opcional)</span><input name="comprobante" className="input" /></label>
        </>)}
        {(tipo === "transferencia" || tipo === "entrega") && <label className="block lg:col-span-4"><span className="etiqueta">Observaciones</span><input name="observaciones" className="input" /></label>}
      </div>
      {/* FB-471: el remito interno lo numera el sistema con el talonario del depósito de donde sale */}
      {(tipo === "transferencia" || tipo === "entrega") && (() => {
        const deps = [...new Set(tipo === "transferencia" ? [desde] : filas.map((f) => f.dep))];
        const texto = deps.map((dp) => `${depositos.find((o) => o.valor === dp)?.etiqueta ?? ""}: ${remitos[dp] ? `N° ${remitos[dp]}` : "sin talonario (cargalo en Depósitos)"}`).join(" · ");
        return <p className="rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-800">Remito interno, lo numera el sistema · {texto}{deps.length > 1 ? " (uno por depósito)" : ""}</p>;
      })()}
      {/* Un renglón por producto */}
      <div className="space-y-2">
        {filas.map((f, i) => {
          const dep = depFila(f), st = f.art ? stock[`${f.art}-${dep}`] : undefined;
          return (
            <div key={f.id} className="grid items-start gap-2 rounded-md border border-gray-200 p-2 sm:grid-cols-2 lg:grid-cols-[2fr_1.2fr_1.3fr_1fr_auto]">
              <select name={`art_${f.id}`} value={f.art} onChange={(ev) => cambiar(f.id, "art", ev.target.value)} className="input" aria-label={`Producto ${i + 1}`}><option value="">Producto…</option>{articulos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
              {tipo === "transferencia" ? <span className="self-center text-xs text-gray-500">Sale de: {depositos.find((d) => d.valor === desde)?.etiqueta}</span>
                : <select name={`dep_${f.id}`} value={f.dep} onChange={(ev) => cambiar(f.id, "dep", ev.target.value)} className="input" aria-label="Depósito">{depositos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>}
              <div>
                {f.art ? <SelectorLote key={`${f.art}-${dep}`} lotes={lotes} articuloId={f.art} depositoId={dep} name={`lote_${f.id}`} nuevo={tipo === "ajuste"} /> : <span className="text-xs text-gray-400">Lote: elegí el producto</span>}
                {tipo === "ajuste" && f.art && <input name={`venc_${f.id}`} type="date" className="input mt-1" aria-label="Vencimiento (lote nuevo)" title="Vencimiento (si es un lote nuevo)" />}
              </div>
              <div>
                <input name={`cant_${f.id}`} inputMode="decimal" placeholder={tipo === "ajuste" ? "Cantidad contada (del lote)" : "Cantidad"} className="input" required={!!f.art} />
                {f.art && <span className="mt-1 block text-xs text-gray-500">{st !== undefined ? `Hay ${Number(st).toLocaleString("es-AR")} ${unidad(f.art)} en el depósito` : "Sin stock en ese depósito"}</span>}
              </div>
              <button type="button" className="btn-secundario" aria-label="Quitar producto" disabled={filas.length === 1} onClick={() => setFilas(filas.filter((x) => x.id !== f.id))}>✕</button>
            </div>
          );
        })}
        <button type="button" className="btn-secundario" onClick={() => setFilas([...filas, nuevo(Math.max(...filas.map((x) => x.id)) + 1)])}>+ Agregar producto</button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className={tipo === "baja" ? "btn-peligro" : "btn-primario"} disabled={pend}>{pend ? "Guardando…" : `${boton} (${filas.filter((f) => f.art).length} producto${filas.filter((f) => f.art).length === 1 ? "" : "s"})`}</button>
        <span className="text-xs text-gray-500">Se registran todos juntos: si alguno no se puede (por ejemplo, no alcanza el stock), no se registra ninguno y se avisa cuál.</span>
      </div>
      {e?.mensaje && <p className={`text-sm ${e.ok ? "text-green-700" : "text-red-700"}`}>{e.mensaje}</p>}
    </form>
  );
}
