"use client";
import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { crearCategoriaAccion, crearGastoAccion, usoDelMesAccion, type EstadoGasto } from "./acciones";
import { montoSinFormato } from "@/components/CampoMonto";

const LINEAS: [string, string][] = [["peajes", "Peajes"], ["leyesSociales", "Leyes sociales"], ["gastosFijos", "Gastos fijos (seguro, patente, rastreo)"], ["revisionTecnica", "Revisión técnica"], ["otros", "Otros gastos"]];
const GRUPO: Record<string, string> = { UNIDAD: "Unidades (tractor + acoplado)", CAMION: "Tractores sin unidad", ACOPLADO: "Acoplados sin unidad", OTRO: "Otros equipos" };
const $ = (n: number) => n.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });
const cent = (n: number) => Math.round(n * 100) / 100;

/**
 * Nuevo gasto de flota (FB-143): un vehículo como siempre o, tildando varios, repartido entre ellos (partes iguales o el
 * monto de cada uno) y, si se indica, en varios meses. Muestra antes de guardar cuántos gastos se van a crear.
 */
export function FormGastoFlota({ equipos, proveedores, categorias: iniciales, hoy }: { equipos: { id: number; nombre: string; categoria: string }[]; proveedores: { id: number; nombre: string }[]; categorias: { codigo: string; nombre: string }[]; hoy: string }) {
  const [categorias, setCategorias] = useState(iniciales);
  const [nueva, setNueva] = useState<{ nombre: string; linea: string; error?: string } | null>(null); // FB-150: alta rápida
  const [f, setF] = useState({ fecha: hoy, categoria: "", descripcion: "", numeroFactura: "", proveedorId: "", importe: "", observaciones: "", meses: "1" });
  const [sel, setSel] = useState<number[]>([]);
  const [modoMeses, setModoMeses] = useState<"DIVIDIR" | "REPETIR">("DIVIDIR"); // FB-149
  const [reparto, setReparto] = useState<"IGUALES" | "MONTOS" | "USO">("IGUALES");
  const [uso, setUso] = useState<{ fuente: "km" | "viajes" | null; mes: string; pesos: Record<number, number> } | null>(null);
  const [montos, setMontos] = useState<Record<number, string>>({});
  const [estado, setEstado] = useState<EstadoGasto>();
  const [pend, start] = useTransition();
  const err = estado?.errores ?? {};
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const total = Number(montoSinFormato(f.importe)) || 0;
  const meses = Math.max(1, Math.floor(Number(f.meses) || 1));
  // FB-147: con «Según el uso del mes» se consulta el uso (km del GPS o viajes) de los vehículos en el mes de la fecha
  useEffect(() => {
    if (reparto !== "USO" || sel.length < 2 || !f.fecha) { setUso(null); return; }
    let vigente = true;
    usoDelMesAccion(f.fecha, sel).then((r) => { if (vigente) setUso(r); });
    return () => { vigente = false; };
  }, [reparto, sel, f.fecha]);
  const partes = useMemo(() => {
    if (reparto === "MONTOS" && sel.length > 1) return sel.map((id) => Number(montoSinFormato(montos[id] ?? "")) || 0);
    if (reparto === "USO" && sel.length > 1) {
      const p = sel.map((id) => uso?.pesos[id] ?? 0), suma = p.reduce((a, b) => a + b, 0);
      return p.map((x) => (suma > 0 ? cent((total * x) / suma) : 0));
    }
    return sel.map(() => cent(total / Math.max(sel.length, 1)));
  }, [sel, reparto, montos, total, uso]);
  const sumaMontos = cent(partes.reduce((a, b) => a + b, 0));

  const tildar = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const guardar = () => start(async () => {
    const r = await crearGastoAccion({
      fecha: f.fecha, categoria: f.categoria, descripcion: f.descripcion, numeroFactura: f.numeroFactura || null, observaciones: f.observaciones || null,
      proveedorId: f.proveedorId ? Number(f.proveedorId) : null, importe: montoSinFormato(f.importe), reparto, meses, modoMeses,
      equipos: sel.map((id) => ({ equipoId: id, importe: reparto === "MONTOS" ? montoSinFormato(montos[id] ?? "") : null })),
    });
    setEstado(r);
  });
  const cls = (k: string) => `input ${err[k] ? "!border-red-400" : ""}`;
  const Err = ({ k }: { k: string }) => (err[k] ? <span className="mt-1 block text-xs text-red-700">{err[k]}</span> : null);

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); guardar(); }}>
      {estado?.mensaje && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</div>}
      <section className="tarjeta grid gap-4 p-4 sm:grid-cols-3">
        <label><span className="etiqueta">{modoMeses === "REPETIR" ? "Desde (fecha)" : "Fecha"} <span className="text-red-600">*</span></span><input type="date" value={f.fecha} onChange={set("fecha")} className={cls("fecha")} /><Err k="fecha" /></label>
        <div><label className="etiqueta" htmlFor="categoria">Categoría <span className="text-red-600">*</span></label>
          <select id="categoria" value={f.categoria} onChange={set("categoria")} className={cls("categoria")}><option value="">Seleccionar…</option>{categorias.map((c) => <option key={c.codigo} value={c.codigo}>{c.nombre}</option>)}</select><Err k="categoria" />
          {!nueva ? <button type="button" className="mt-1 text-xs text-marca-700 hover:underline" onClick={() => setNueva({ nombre: "", linea: "otros" })}>+ Nueva categoría</button> : (
            <span className="mt-2 block space-y-2 rounded-md border border-dashed border-marca-300 p-2">
              <input className="input" placeholder="Nombre (ej. Peaje)" value={nueva.nombre} onChange={(e) => setNueva({ ...nueva, nombre: e.target.value })} />
              <select className="input" value={nueva.linea} onChange={(e) => setNueva({ ...nueva, linea: e.target.value })}>{LINEAS.map(([v, t]) => <option key={v} value={v}>Va a: {t}</option>)}</select>
              {nueva.error && <span className="block text-xs text-red-700">{nueva.error}</span>}
              <span className="flex gap-2">
                <button type="button" className="btn-primario !py-1 text-sm" onClick={async () => {
                  const r = await crearCategoriaAccion(nueva.nombre, nueva.linea);
                  if (!r.ok) { setNueva({ ...nueva, error: r.mensaje }); return; }
                  setCategorias((cs) => (cs.some((c) => c.codigo === r.categoria.codigo) ? cs : [...cs, r.categoria]));
                  setF((x) => ({ ...x, categoria: r.categoria.codigo })); setNueva(null);
                }}>Crear</button>
                <button type="button" className="btn-secundario !py-1 text-sm" onClick={() => setNueva(null)}>Cancelar</button>
              </span>
            </span>
          )}</div>
        <label><span className="etiqueta">{modoMeses === "REPETIR" && meses > 1 ? "Importe por mes ($)" : "Importe total ($)"} <span className="text-red-600">*</span></span><input inputMode="decimal" value={f.importe} onChange={set("importe")} className={cls("importe")} placeholder="Ej. 900000" /><Err k="importe" /></label>
        <label><span className="etiqueta">Descripción <span className="text-red-600">*</span></span><input value={f.descripcion} onChange={set("descripcion")} className={cls("descripcion")} /><Err k="descripcion" /></label>
        <label><span className="etiqueta">N° de factura</span><input value={f.numeroFactura} onChange={set("numeroFactura")} className="input" /><span className="mt-1 block text-xs text-gray-500">Si el gasto lleva factura</span></label>
        <label><span className="etiqueta">Proveedor</span><select value={f.proveedorId} onChange={set("proveedorId")} className={cls("proveedorId")}><option value="">— Ninguno —</option>{proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select><Err k="proveedorId" /></label>
        <label className="sm:col-span-3"><span className="etiqueta">Observaciones</span><textarea value={f.observaciones} onChange={set("observaciones")} className="input" rows={2} /></label>
      </section>

      <section className="tarjeta p-4">
        <h2 className="mb-1 text-sm font-semibold">Vehículo / equipo <span className="text-red-600">*</span></h2>
        <p className="mb-3 text-xs text-gray-600">Tildá uno o, para repartir el gasto, varios. El gasto de una unidad se carga a su tractor (en el resultado de camiones suma a la unidad).</p>
        <Err k="equipos" />
        <div className="grid gap-4 sm:grid-cols-2">
          {Object.entries(GRUPO).map(([cat, titulo]) => {
            const lista = equipos.filter((e) => e.categoria === cat);
            if (!lista.length) return null;
            return (
              <div key={cat}>
                <div className="mb-1 flex items-center justify-between text-xs font-semibold uppercase text-marca-800">{titulo}
                  <button type="button" className="text-[11px] font-normal normal-case text-marca-700 hover:underline" onClick={() => setSel((s) => (lista.every((e) => s.includes(e.id)) ? s.filter((x) => !lista.some((e) => e.id === x)) : [...new Set([...s, ...lista.map((e) => e.id)])]))}>{lista.every((e) => sel.includes(e.id)) ? "Destildar todos" : "Tildar todos"}</button>
                </div>
                <div className="max-h-56 space-y-1 overflow-auto rounded-md border border-gray-100 p-2">
                  {lista.map((e) => <label key={e.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sel.includes(e.id)} onChange={() => tildar(e.id)} /> {e.nombre}</label>)}
                </div>
              </div>
            );
          })}
        </div>

        {sel.length > 1 && (
          <div className="mt-4 rounded-md border border-dashed border-marca-300 p-3">
            <div className="mb-2 flex flex-wrap gap-4 text-sm">
              <span className="font-medium">Repartir entre los {sel.length} vehículos:</span>
              <label className="flex items-center gap-1"><input type="radio" checked={reparto === "IGUALES"} onChange={() => setReparto("IGUALES")} /> En partes iguales</label>
              <label className="flex items-center gap-1"><input type="radio" checked={reparto === "USO"} onChange={() => setReparto("USO")} /> Según el uso del mes (estimado)</label>
              <label className="flex items-center gap-1"><input type="radio" checked={reparto === "MONTOS"} onChange={() => { setReparto("MONTOS"); setMontos(Object.fromEntries(sel.map((id, i) => [id, montos[id] ?? String(partes[i] || "")]))); }} /> Con el monto de cada uno</label>
            </div>
            {reparto === "USO" && (
              <p className="mb-2 text-xs text-gray-600">
                {!uso ? "Calculando…" : uso.fuente === "km" ? `En proporción a los km de ${uso.mes.split("-").reverse().join("/")} («Km por mes», GPS). Es una estimación.`
                  : uso.fuente === "viajes" ? `No hay km cargados en ${uso.mes.split("-").reverse().join("/")}: en proporción a la cantidad de viajes de ese mes. Es una estimación.`
                  : <span className="text-red-700">No hay km ni viajes cargados en {uso.mes.split("-").reverse().join("/")} para estos vehículos: elegí otra forma de repartir.</span>}
                {uso?.fuente && meses > 1 && " La misma proporción se usa en todos los meses."}
              </p>
            )}
            <table className="tabla text-sm">
              <tbody>
                {sel.map((id, i) => (
                  <tr key={id}><td>{equipos.find((e) => e.id === id)?.nombre}{reparto === "USO" && uso?.fuente && <span className="ml-2 text-xs text-gray-500">{(uso.pesos[id] ?? 0).toLocaleString("es-AR")} {uso.fuente === "km" ? "km" : "viaje(s)"}</span>}</td>
                    <td className="w-48 text-right">{reparto === "MONTOS" ? <input inputMode="decimal" className="input text-right" value={montos[id] ?? ""} onChange={(e) => setMontos({ ...montos, [id]: e.target.value })} /> : $(partes[i])}</td></tr>
                ))}
                <tr className="font-semibold"><td>Suma</td><td className={`text-right ${reparto === "MONTOS" && sumaMontos !== cent(total) ? "text-red-700" : ""}`}>{$(sumaMontos)}{reparto === "MONTOS" && sumaMontos !== cent(total) && <span className="block text-xs font-normal">Tiene que dar {$(total)}</span>}</td></tr>
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-4 rounded-md border border-gray-100 p-3">
          <div className="mb-2 flex flex-wrap gap-4 text-sm">
            <span className="font-medium">Meses:</span>
            <label className="flex items-center gap-1"><input type="radio" checked={modoMeses === "DIVIDIR"} onChange={() => setModoMeses("DIVIDIR")} /> Dividir el importe en cuotas</label>
            <label className="flex items-center gap-1"><input type="radio" checked={modoMeses === "REPETIR"} onChange={() => setModoMeses("REPETIR")} /> Repetir el mismo importe cada mes (como una amortización)</label>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label><span className="etiqueta">{modoMeses === "REPETIR" ? "Cantidad de meses que se repite" : "Repartir en meses"}</span><input inputMode="numeric" value={f.meses} onChange={set("meses")} className={`${cls("meses")} w-28`} /><Err k="meses" /></label>
            <p className="pb-2 text-xs text-gray-600">{modoMeses === "REPETIR"
              ? "Se repite el importe todos los meses desde la fecha (ej. rastreo satelital de $ 35.000 por mes, 12 meses desde 01/11/2026). Para cambiarlo más adelante, anulá los meses que no correspondan y cargá el nuevo."
              : "1 = todo en el mes de la fecha. Ej. 12: un seguro anual queda en 12 cuotas, una por mes desde la fecha."}</p>
          </div>
        </div>
      </section>

      {sel.length > 0 && total > 0 && (
        <p className="rounded-md bg-marca-50 px-3 py-2 text-sm text-marca-900">
          Se van a cargar <b>{sel.length * meses} gasto(s)</b>: {sel.length > 1 ? `${sel.length} vehículos` : "1 vehículo"}{meses > 1 ? ` × ${meses} meses` : ""}
          {sel.length * meses > 1 && <> · {meses > 1 ? (modoMeses === "REPETIR" ? `${$(partes[0] ?? 0)} por mes${sel.length > 1 ? " el primero" : ""}, total ${$(cent(total * meses))}` : `cada cuota de un vehículo ≈ ${$(cent((partes[0] ?? 0) / meses))}`) : `≈ ${$(partes[0] ?? 0)} cada uno`}</>}.
        </p>
      )}

      <div className="tarjeta sticky bottom-0 flex gap-2 p-3">
        <button className="btn-primario" disabled={pend}>{pend ? "Guardando…" : "Guardar"}</button>
        <Link href="/gastos-flota" className="btn-secundario">Cancelar</Link>
      </div>
    </form>
  );
}
