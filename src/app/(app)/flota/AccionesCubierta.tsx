"use client";
import { useActionState, useState } from "react";
import { altaCubiertasAccion, moverCubiertaAccion, type EstadoFlota } from "./acciones";
import { CampoMonto } from "@/components/CampoMonto";

type Op = { valor: string; etiqueta: string };

const ACCIONES: Record<string, { valor: string; etiqueta: string }[]> = {
  STOCK: [{ valor: "INSTALAR", etiqueta: "Instalar" }, { valor: "BAJA", etiqueta: "Dar de baja" }],
  INSTALADA: [{ valor: "RETIRAR", etiqueta: "Retirar" }],
  RETIRADA: [{ valor: "INSTALAR", etiqueta: "Instalar" }, { valor: "REPARACION", etiqueta: "Enviar a reparar" }, { valor: "RECAPADO", etiqueta: "Enviar a recapar" }, { valor: "STOCK", etiqueta: "Volver a stock" }, { valor: "BAJA", etiqueta: "Dar de baja" }],
  REPARACION: [{ valor: "STOCK", etiqueta: "Vuelve reparada (a stock)" }, { valor: "BAJA", etiqueta: "Dar de baja" }],
  RECAPADO: [{ valor: "STOCK", etiqueta: "Vuelve recapada (a stock)" }, { valor: "BAJA", etiqueta: "Dar de baja" }],
  BAJA: [],
};

/** Acción sobre una cubierta según su estado (formulario en línea). */
export function AccionCubierta({ id, estado, equipos }: { id: number; estado: string; equipos: Op[] }) {
  const [res, enviar, pendiente] = useActionState<EstadoFlota, FormData>(moverCubiertaAccion.bind(null, id), undefined);
  const [accion, setAccion] = useState("");
  const opciones = ACCIONES[estado] ?? [];
  if (!opciones.length) return null;
  const hoy = new Date().toISOString().slice(0, 10);
  return (
    <form action={enviar} className="flex flex-wrap items-center gap-1">
      <select name="accion" value={accion} onChange={(e) => setAccion(e.target.value)} className="input !w-auto !py-1 text-xs">
        <option value="">Acción…</option>
        {opciones.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
      </select>
      {accion && <input type="date" name="fecha" defaultValue={hoy} className="input !w-36 !py-1 text-xs" />}
      {accion === "INSTALAR" && (
        <>
          <select name="equipoId" className="input !w-36 !py-1 text-xs" required><option value="">Equipo…</option>{equipos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
          <input name="posicion" placeholder="Posición (ej. 1DI)" className="input !w-28 !py-1 text-xs" required />
        </>
      )}
      {(accion === "INSTALAR" || accion === "RETIRAR") && <input name="km" inputMode="numeric" placeholder="Km del equipo" className="input !w-28 !py-1 text-xs" required />}
      {accion && accion !== "INSTALAR" && <input name="detalle" placeholder={accion === "RETIRAR" ? "Motivo" : "Detalle"} className="input !w-32 !py-1 text-xs" />}
      {["STOCK", "REPARACION", "RECAPADO"].includes(accion) && estado !== "RETIRADA" && <CampoMonto name="costo" placeholder="Costo $" className="input !w-24 !py-1 text-xs" />}
      {accion && <button className="btn-primario !px-2 !py-1 text-xs" disabled={pendiente}>OK</button>}
      {res?.mensaje && <span className={`w-full text-xs ${res.ok ? "text-green-700" : "text-red-700"}`}>{res.mensaje}</span>}
    </form>
  );
}

export function AltaCubiertas({ proveedores }: { proveedores: Op[] }) {
  const [res, enviar, pendiente] = useActionState(altaCubiertasAccion, undefined);
  return (
    <details className="tarjeta mb-5 p-4" open={!!res}>
      <summary className="cursor-pointer font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">+ Alta de cubiertas</summary>
      <form action={enviar} className="mt-3 flex flex-wrap items-end gap-2">
        <label className="block w-24"><span className="etiqueta">Cantidad *</span><input name="cantidad" defaultValue="1" inputMode="numeric" className="input" /></label>
        <label className="block w-36"><span className="etiqueta">Medida *</span><input name="medida" placeholder="295/80 R22.5" className="input" /></label>
        <label className="block w-32"><span className="etiqueta">Marca</span><input name="marca" className="input" /></label>
        <label className="block w-32"><span className="etiqueta">Modelo</span><input name="modelo" className="input" /></label>
        <label className="block w-48"><span className="etiqueta">Proveedor</span><select name="proveedorId" className="input"><option value="">—</option>{proveedores.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select></label>
        <label className="block w-40"><span className="etiqueta">Fecha de compra</span><input type="date" name="fechaCompra" className="input" /></label>
        <label className="block w-32"><span className="etiqueta">Costo unitario $</span><CampoMonto name="costoUnitario" className="input" /></label>
        <button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : "Dar de alta"}</button>
        {res?.mensaje && <p className={`w-full text-sm ${res.ok ? "text-green-700" : "text-red-700"}`}>{res.mensaje}</p>}
      </form>
      <p className="mt-2 text-xs text-gray-500">Cada cubierta queda con un código propio (CUB-0001…) para seguir su vida: instalaciones, km recorridos, reparaciones y recapados.</p>
    </details>
  );
}
