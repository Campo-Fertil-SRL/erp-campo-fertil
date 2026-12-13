"use client";
// FB-413: importación masiva de ingresos / egresos de planta: subir la planilla, reconocer (una vez por nombre)
// productores, operación, campos, silos y compradores, revisar los renglones (ya cargados, falta el viaje) y registrar.
import { useActionState, useEffect, useMemo, useState } from "react";
import type { TipoPlanilla } from "@/lib/planta/importarPlanta";
import { confirmarPlanillaAccion, revisarPlanillaAccion, type EstadoRevision } from "./acciones";

type Datos = NonNullable<NonNullable<EstadoRevision>["datos"]>;
type Item = Datos["reconocer"]["personas"][number];
const OPER = [["ACOPIO", "Acopio (sigue siendo de él)"], ["COMPRA", "Compra"], ["CANJE", "Canje"]] as const;
const fmt = (t: string) => (t ? Number(t).toLocaleString("es-AR") : "");
const fechaAR = (t: string) => t.split("-").reverse().join("/");

export function ImportarPlanilla({ tipo }: { tipo: TipoPlanilla }) {
  const [rev, revisar, revisando] = useActionState(revisarPlanillaAccion.bind(null, tipo), undefined);
  const [conf, confirmar, confirmando] = useActionState(confirmarPlanillaAccion.bind(null, tipo), undefined);
  const [clientes, setClientes] = useState<Record<string, string>>({});
  const [operaciones, setOperaciones] = useState<Record<string, string>>({});
  const [lotes, setLotes] = useState<Record<string, string>>({});
  const [silos, setSilos] = useState<Record<string, string>>({});
  const [omitir, setOmitir] = useState<Set<number>>(new Set());
  const [ver, setVer] = useState<"todas" | "viaje" | "ya" | "error">("todas");
  const d = rev?.datos;
  // Las sugerencias como valor inicial de cada elección
  useEffect(() => {
    if (!d) return;
    const ini = (xs: Item[]) => Object.fromEntries(xs.map((x) => [x.clave, x.sugerido]));
    setClientes({ ...ini(d.reconocer.personas), ...ini(d.reconocer.compradores) });
    setLotes(ini(d.reconocer.campos)); setSilos(ini(d.reconocer.silos)); setOperaciones({}); setOmitir(new Set());
  }, [d]);
  const internos = useMemo(() => new Set(d?.opciones.internos ?? []), [d]);
  if (!d) {
    return (
      <form action={revisar} className="tarjeta flex flex-wrap items-end gap-2 p-4 text-sm">
        <label className="block"><span className="etiqueta">Planilla de {tipo === "ingreso" ? "ingresos" : "egresos"} (.xlsx, una hoja por cereal)</span><input type="file" name="archivo" accept=".xlsx" required className="input" /></label>
        <button className="btn-primario" disabled={revisando}>{revisando ? "Leyendo…" : "Revisar"}</button>
        {rev?.error && <p className="w-full text-red-700">{rev.error}</p>}
        <p className="w-full text-xs text-gray-500">Se leen las hojas con columnas Fecha y CTG (una por cereal, con el nombre del cereal). Nada se guarda hasta que confirmes.</p>
      </form>
    );
  }
  const quien = tipo === "ingreso" ? "Productor" : "Titular";
  const faltan = [
    ...d.reconocer.personas.filter((x) => !clientes[x.clave]).map((x) => `${quien.toLowerCase()} «${x.nombre}»`),
    ...(tipo === "ingreso" ? d.reconocer.personas.filter((x) => clientes[x.clave] && !internos.has(clientes[x.clave]) && !operaciones[x.clave]).map((x) => `operación de «${x.nombre}»`) : []),
    ...(tipo === "egreso" ? d.reconocer.silos.filter((x) => !silos[x.clave]).map((x) => `silo del ${x.nombre.toLowerCase()}`) : []),
    // Lo propio necesita el campo (o el lote) para registrar la cosecha
    ...(tipo === "ingreso" ? d.reconocer.campos.filter((x) => !lotes[x.clave] && ((x as { personas?: string[] }).personas ?? []).some((p) => internos.has(clientes[p] ?? ""))).map((x) => `campo «${x.nombre}»`) : []),
  ];
  const nuevas = d.filas.filter((f) => !f.yaCargado && !f.errores.length && !omitir.has(f.n));
  const lista = d.filas.filter((f) => ver === "todas" || (ver === "viaje" ? f.avisos.some((a) => a.startsWith("Falta")) : ver === "ya" ? !!f.yaCargado : f.errores.length > 0));
  const sel = (valor: string, cambiar: (v: string) => void, opciones: { valor: string; etiqueta: string }[], vacio = "Elegí…", nuevo?: string) => (
    <select value={valor} onChange={(e) => cambiar(e.target.value)} className={`input !py-1 text-sm ${valor ? "" : "border-amber-400"}`}><option value="">{vacio}</option>{nuevo && <option value="nuevo">+ Crear cliente «{nuevo}»</option>}{opciones.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
  );
  const tabla = (titulo: string, items: Item[], celda: (x: Item) => React.ReactNode, extra?: (x: Item) => React.ReactNode) => items.length > 0 && (
    <div className="tarjeta overflow-x-auto p-3">
      <p className="mb-1 font-semibold">{titulo}</p>
      <table className="tabla text-sm"><tbody>{items.map((x) => (
        <tr key={x.clave}><td className="w-64">{x.nombre} <span className="text-xs text-gray-500">({x.filas})</span></td><td>{celda(x)}</td>{extra && <td>{extra(x)}</td>}</tr>
      ))}</tbody></table>
    </div>
  );
  return (
    <div className="space-y-4">
      {d.ignoradas.length > 0 && <p className="text-sm text-amber-700">No se leyeron: {d.ignoradas.join(" · ")}</p>}
      <p className="text-sm">{d.filas.length} renglones · <b>{nuevas.length} para registrar</b> · {d.filas.filter((f) => f.yaCargado).length} ya cargados · {d.filas.filter((f) => f.avisos.some((a) => a.startsWith("Falta"))).length} sin viaje en Transporte</p>
      <div className="grid gap-3 lg:grid-cols-2">
        {tabla(`${quien}es (cada nombre de la planilla)`, d.reconocer.personas, (x) => sel(clientes[x.clave] ?? "", (v) => setClientes({ ...clientes, [x.clave]: v }), d.opciones.clientes, "Elegí…", x.nombre),
          tipo === "ingreso" ? (x) => (clientes[x.clave] && clientes[x.clave] !== "nuevo" && internos.has(clientes[x.clave]) ? <span className="text-xs text-gray-500">Propio</span>
            : sel(operaciones[x.clave] ?? "", (v) => setOperaciones({ ...operaciones, [x.clave]: v }), OPER.map(([valor, etiqueta]) => ({ valor, etiqueta })), "¿Operación?")) : undefined)}
        {tabla("Compradores (Remitente comercial)", d.reconocer.compradores, (x) => sel(clientes[x.clave] ?? "", (v) => setClientes({ ...clientes, [x.clave]: v }), d.opciones.clientes, "Sin comprador", x.nombre))}
        {tabla("Campos (lo propio necesita el campo o el lote: ahí se registra la cosecha)", d.reconocer.campos, (x) => sel(lotes[x.clave] ?? "", (v) => setLotes({ ...lotes, [x.clave]: v }), d.opciones.lotes, "Sin campo (solo el texto, de terceros)"))}
        {tabla(tipo === "ingreso" ? "Silos" : "De qué silo sale cada cereal (los que no son directos)", d.reconocer.silos, (x) => sel(silos[x.clave] ?? "", (v) => setSilos({ ...silos, [x.clave]: v }), d.opciones.silos, tipo === "ingreso" ? "Sin silo" : "Elegí…"))}
      </div>
      <form action={confirmar} className="space-y-2">
        <input type="hidden" name="datos" value={JSON.stringify({ filas: d.filas, mapas: { clientes, operaciones, lotes, silos }, omitir: [...omitir] })} />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button className="btn-primario" disabled={confirmando || !nuevas.length || faltan.length > 0}>{confirmando ? "Registrando…" : `Registrar ${nuevas.length}`}</button>
          {faltan.length > 0 && <span className="text-amber-700">Falta elegir: {faltan.slice(0, 6).join(" · ")}{faltan.length > 6 ? ` y ${faltan.length - 6} más` : ""}</span>}
          <span className="ml-auto">Ver: </span>
          <select value={ver} onChange={(e) => setVer(e.target.value as typeof ver)} className="input w-auto !py-1 text-sm"><option value="todas">Todos</option><option value="viaje">Falta el viaje</option><option value="ya">Ya cargados</option><option value="error">Con error</option></select>
        </div>
        {conf?.error && <p className="text-sm text-red-700">{conf.error}</p>}
        {conf?.resultado && (
          <div className="rounded border border-green-300 bg-green-50 p-2 text-sm">
            <p className="text-green-800">Registrados {conf.resultado.hechas}.</p>
            {conf.resultado.errores.length > 0 && <details open><summary className="cursor-pointer text-red-700">No se pudieron registrar ({conf.resultado.errores.length})</summary><ul className="list-disc pl-5 text-xs">{conf.resultado.errores.map((e) => <li key={e}>{e}</li>)}</ul></details>}
            {conf.resultado.avisos.length > 0 && <details><summary className="cursor-pointer text-amber-700">Avisos ({conf.resultado.avisos.length})</summary><ul className="list-disc pl-5 text-xs">{conf.resultado.avisos.map((e) => <li key={e}>{e}</li>)}</ul></details>}
          </div>
        )}
      </form>
      <div className="tarjeta max-h-[60vh] overflow-auto p-0">
        <table className="tabla text-xs">
          <thead className="sticky top-0"><tr><th>Registrar</th><th>Hoja</th><th>Fecha</th><th>CTG</th><th>{quien}</th><th>{tipo === "ingreso" ? "Campo" : "Destino"}</th><th className="text-right">Kg</th><th>Directo</th><th>Viaje</th><th>Estado</th></tr></thead>
          <tbody>{lista.map((f) => {
            const kg = tipo === "ingreso" ? f.v.kgSM || f.v.directo || f.v.kgDeclarado : f.v.netos || f.v.directo;
            return (
              <tr key={f.n} className={f.yaCargado || f.errores.length ? "text-gray-400" : ""}>
                <td>{!f.yaCargado && !f.errores.length && <input type="checkbox" checked={!omitir.has(f.n)} onChange={(e) => { const n = new Set(omitir); if (e.target.checked) n.delete(f.n); else n.add(f.n); setOmitir(n); }} aria-label="Registrar este renglón" />}</td>
                <td className="whitespace-nowrap">{f.hoja}</td><td className="whitespace-nowrap">{fechaAR(f.v.fecha)}</td><td>{f.v.ctg}</td>
                <td>{tipo === "ingreso" ? f.v.productor : f.v.titular}</td><td>{tipo === "ingreso" ? f.v.campo : f.v.destino}</td>
                <td className="text-right">{fmt(kg)}</td><td>{f.v.directo ? "Sí" : ""}</td>
                <td className="whitespace-nowrap">{f.viaje ?? (f.avisos.some((a) => a.startsWith("Falta")) ? <span className="font-medium text-red-700">Falta el viaje</span> : "—")}</td>
                <td>{f.yaCargado ? `Ya cargado (${f.yaCargado})` : f.errores.length ? <span className="text-red-700">{f.errores.join(" · ")}</span> : <span className="text-amber-700">{f.avisos.filter((a) => !a.startsWith("Falta")).join(" · ")}</span>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </div>
  );
}
