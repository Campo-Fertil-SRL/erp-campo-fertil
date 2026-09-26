"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import type { OpcionesViaje } from "@/lib/viajes/consultas";
import { cotizarViaje, type EstadoAccion } from "./acciones";
import { pesos } from "@/lib/formato";

type Props = {
  accion: (p: EstadoAccion, f: FormData) => Promise<EstadoAccion>;
  opciones: OpcionesViaje;
  valores: Record<string, string>;
  tarifaSnapshot?: string | null;
  cancelarHref: string;
};

const MODALIDAD: Record<string, string> = { POR_TONELADA: "por tonelada", POR_KM: "por km", POR_VIAJE: "por viaje" };

export function FormViaje({ accion, opciones, valores, tarifaSnapshot, cancelarHref }: Props) {
  const [estado, enviar, pendiente] = useActionState(accion, undefined);
  const inicial = estado?.valores ?? valores;
  const [v, setV] = useState<Record<string, string>>(inicial);
  const [cot, setCot] = useState<Awaited<ReturnType<typeof cotizarViaje>>>(null);
  const [, iniciar] = useTransition();
  const err = estado?.errores ?? {};
  const primera = useRef(true);

  useEffect(() => {
    if (estado?.valores) setV(estado.valores);
  }, [estado]);

  const set = (k: string, val: string) =>
    setV((prev) => {
      const n = { ...prev, [k]: val };
      if (k === "camionId" && !prev.choferId) n.choferId = opciones.camiones.find((c) => c.valor === val)?.chofer ?? "";
      if ((k === "origenId" || k === "destinoId") && !prev.kmEstimados) {
        const o = opciones.lugares.find((l) => l.valor === n.origenId)?.km;
        const d = opciones.lugares.find((l) => l.valor === n.destinoId)?.km;
        if (o != null && d != null && n.origenId !== n.destinoId) n.kmEstimados = String(Math.abs(d - o));
      }
      return n;
    });

  const claveCot = [v.fecha, v.clienteId, v.origenId, v.destinoId, v.productoId, v.toneladas, v.kmCargados, v.kmEstimados].join("|");
  useEffect(() => {
    if (primera.current && tarifaSnapshot) { primera.current = false; return; }
    primera.current = false;
    const t = setTimeout(() => iniciar(async () => setCot(await cotizarViaje({ fecha: v.fecha ?? "", clienteId: v.clienteId ?? "", origenId: v.origenId ?? "", destinoId: v.destinoId ?? "", productoId: v.productoId ?? "", toneladas: v.toneladas ?? "", kmCargados: v.kmCargados ?? "", kmEstimados: v.kmEstimados ?? "" }))), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveCot]);

  const Sel = ({ k, label, lista, req }: { k: string; label: string; lista: { valor: string; etiqueta: string }[]; req?: boolean }) => (
    <div>
      <label className="etiqueta" htmlFor={k}>{label} {req && <span className="text-red-500">*</span>}</label>
      <select id={k} name={k} value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} className={`input ${err[k] ? "!border-red-400" : ""}`}>
        <option value="">{req ? "Seleccionar…" : "— Ninguno —"}</option>
        {lista.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
      </select>
      {err[k] && <p className="mt-1 text-xs text-red-600">{err[k]}</p>}
    </div>
  );
  const Inp = ({ k, label, tipo = "text", req, ph, modo }: { k: string; label: string; tipo?: string; req?: boolean; ph?: string; modo?: "decimal" | "numeric" }) => (
    <div>
      <label className="etiqueta" htmlFor={k}>{label} {req && <span className="text-red-500">*</span>}</label>
      <input id={k} name={k} type={tipo} inputMode={modo} placeholder={ph} value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} className={`input ${err[k] ? "!border-red-400" : ""}`} />
      {err[k] && <p className="mt-1 text-xs text-red-600">{err[k]}</p>}
    </div>
  );

  return (
    <form action={enviar} className="space-y-5">
      {estado?.mensaje && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</div>}
      <input type="hidden" name="viajeIdaId" value={v.viajeIdaId ?? ""} />
      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 text-sm font-semibold text-gray-700">Carga</legend>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Inp({ k: "fecha", label: "Fecha", tipo: "date", req: true })}
          {Sel({ k: "clienteId", label: "Cliente", lista: opciones.clientes, req: true })}
          {Sel({ k: "productoId", label: "Producto", lista: opciones.productos })}
          {Sel({ k: "origenId", label: "Origen", lista: opciones.lugares, req: true })}
          {Sel({ k: "destinoId", label: "Destino", lista: opciones.lugares, req: true })}
          {Inp({ k: "toneladas", label: "Toneladas", modo: "decimal", ph: "Ej. 30,5" })}
        </div>
      </fieldset>
      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 text-sm font-semibold text-gray-700">Asignación</legend>
        <div className="mb-3 flex gap-4 text-sm">
          <label className="flex items-center gap-1"><input type="radio" name="tipoTransporte" value="PROPIO" checked={(v.tipoTransporte ?? "PROPIO") === "PROPIO"} onChange={() => set("tipoTransporte", "PROPIO")} /> Transporte propio</label>
          <label className="flex items-center gap-1"><input type="radio" name="tipoTransporte" value="CONTRATADO" checked={v.tipoTransporte === "CONTRATADO"} onChange={() => set("tipoTransporte", "CONTRATADO")} /> Flete contratado a un tercero</label>
        </div>
        {v.tipoTransporte === "CONTRATADO" ? (
          <div className="grid gap-4 sm:grid-cols-3">
            {Sel({ k: "transportistaId", label: "Transportista", lista: opciones.transportistas, req: true })}
            <p className="text-xs text-gray-500 sm:col-span-2 self-end">El importe del viaje es lo que se le paga al transportista: cuenta como costo (por ejemplo, costo logístico de la cosecha).</p>
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              {Sel({ k: "camionId", label: "Camión", lista: opciones.camiones })}
              {Sel({ k: "acopladoId", label: "Acoplado", lista: opciones.acoplados })}
              {Sel({ k: "choferId", label: "Chofer", lista: opciones.choferes })}
            </div>
            <p className="mt-2 text-xs text-gray-500">Con camión y chofer el viaje queda “Asignado” y el camión pasa a estado Asignado automáticamente.</p>
          </>
        )}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {Sel({ k: "cosechaId", label: "Cosecha que transporta (opcional)", lista: opciones.cosechas })}
        </div>
      </fieldset>
      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 text-sm font-semibold text-gray-700">Kilómetros</legend>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Inp({ k: "kmEstimados", label: "Km estimados", modo: "numeric" })}
          {Inp({ k: "kmReales", label: "Km reales", modo: "numeric" })}
          {Inp({ k: "kmCargados", label: "Km cargados", modo: "numeric" })}
          {Inp({ k: "kmVacios", label: "Km vacíos", modo: "numeric" })}
        </div>
      </fieldset>
      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 text-sm font-semibold text-gray-700">Facturación</legend>
        <div className="mb-3 rounded-md bg-marca-50 px-3 py-2 text-sm">
          {tarifaSnapshot && !cot ? (
            <>Tarifa aplicada (guardada en el viaje): <b>{tarifaSnapshot}</b></>
          ) : cot?.tarifa ? (
            <>Tarifa: <b>{cot.tarifa.nombre}</b> — {pesos(cot.tarifa.valor)} {MODALIDAD[cot.tarifa.modalidad]} → importe estimado <b>{pesos(cot.importe)}</b></>
          ) : cot ? (
            <span className="text-orange-700">No hay tarifa vigente para esta combinación. Cargá una en Tarifas o informá el importe manual.</span>
          ) : (
            <span className="text-gray-500">Completá fecha, cliente, origen y destino para ver la tarifa.</span>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {Inp({ k: "importeManual", label: "Importe manual (opcional, reemplaza la tarifa)", modo: "decimal" })}
          <div className="sm:col-span-2">
            <label className="etiqueta" htmlFor="observaciones">Observaciones</label>
            <textarea id="observaciones" name="observaciones" rows={2} value={v.observaciones ?? ""} onChange={(e) => set("observaciones", e.target.value)} className="input" />
          </div>
        </div>
      </fieldset>
      <div className="flex gap-2">
        <button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : "Guardar viaje"}</button>
        <Link href={cancelarHref} className="btn-secundario">Cancelar</Link>
      </div>
    </form>
  );
}
