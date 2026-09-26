"use client";
import { startTransition, useActionState, useEffect, useRef } from "react";
import type { EstadoCompra } from "../acciones";

type Pendiente = { itemId: string; articulo: string; unidad: string; pendiente: string; esCubierta: boolean; esInsumo: boolean };

/** Recepción total o parcial: se carga lo que llegó de cada artículo (vacío = no llegó). */
export function FormRecepcion({ accion, pendientes, depositos, depositoId }: { accion: (p: EstadoCompra, f: FormData) => Promise<EstadoCompra>; pendientes: Pendiente[]; depositos: { valor: string; etiqueta: string }[]; depositoId: string }) {
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (estado?.ok) ref.current?.reset(); }, [estado]);
  const err = estado?.errores ?? {};
  const hoy = new Date().toISOString().slice(0, 10);
  const todo = () => ref.current?.querySelectorAll<HTMLInputElement>("input[name=recCantidad]").forEach((i) => { i.value = i.dataset.pendiente ?? ""; });
  return (
    <form ref={ref} onSubmit={(e) => { e.preventDefault(); const datos = new FormData(e.currentTarget); startTransition(() => enviar(datos)); }} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="block"><span className="etiqueta">Fecha *</span><input type="date" name="fecha" defaultValue={hoy} className="input" />{err.fecha && <span className="text-xs text-red-600">{err.fecha}</span>}</label>
        <label className="block"><span className="etiqueta">Depósito *</span><select name="depositoId" defaultValue={depositoId} className="input">{depositos.map((d) => <option key={d.valor} value={d.valor}>{d.etiqueta}</option>)}</select>{err.depositoId && <span className="text-xs text-red-600">{err.depositoId}</span>}</label>
        <label className="block"><span className="etiqueta">Remito</span><input name="remito" placeholder="0001-00012345" className="input" /></label>
        <label className="block"><span className="etiqueta">Observaciones</span><input name="observaciones" className="input" /></label>
      </div>
      <table className="tabla">
        <thead><tr><th>Artículo</th><th className="text-right">Pendiente</th><th>Recibido ahora</th><th>Lote / vencimiento (insumos)</th></tr></thead>
        <tbody>
          {pendientes.map((p) => (
            <tr key={p.itemId}>
              <td>{p.articulo}{p.esCubierta && <div className="text-xs text-gray-500">Se da de alta cada cubierta con su código</div>}</td>
              <td className="text-right">{p.pendiente.replace(".", ",")} {p.unidad}</td>
              <td>
                <input type="hidden" name="recItem" value={p.itemId} />
                <input name="recCantidad" inputMode="decimal" data-pendiente={p.pendiente.replace(".", ",")} className="input w-28" aria-label={`Cantidad recibida de ${p.articulo}`} />
                {err[`item${p.itemId}`] && <p className="text-xs text-red-600">{err[`item${p.itemId}`]}</p>}
              </td>
              <td>
                {p.esInsumo ? (
                  <div className="flex gap-1"><input name="recLote" placeholder="Lote" className="input w-24" /><input type="date" name="recVencimiento" className="input w-36" /></div>
                ) : (<><input type="hidden" name="recLote" value="" /><input type="hidden" name="recVencimiento" value="" />—</>)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-secundario" onClick={todo}>Completar con todo lo pendiente</button>
        <button className="btn-primario" disabled={pendiente}>{pendiente ? "Registrando…" : "Registrar recepción"}</button>
        {estado?.mensaje && <p className={`text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`}>{estado.mensaje}</p>}
      </div>
      <p className="text-xs text-gray-500">El stock sube recién al registrar la recepción, al precio de la orden. Se puede recibir en varias entregas.</p>
    </form>
  );
}
