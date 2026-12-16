"use client";
// FB-435: importación masiva de contratos de venta: subir la planilla, reconocer (una vez) el cereal de cada hoja y cada
// comprador, revisar los contratos (ya cargados, con error, fijaciones) y registrar.
import { useActionState, useEffect, useState } from "react";
import { claveNombre } from "@/lib/planta/claveNombre";
import { confirmarContratosAccion, revisarContratosAccion, type EstadoRevision } from "./acciones";

type Datos = NonNullable<NonNullable<EstadoRevision>["datos"]>;
type Item = Datos["reconocer"]["compradores"][number];
const fmt = (x: number | null, dec = 3) => (x === null ? "" : Math.abs(x).toLocaleString("es-AR", { maximumFractionDigits: dec }));
const fechaAR = (t: string) => t.split("-").reverse().join("/");

export function ImportarContratos() {
  const [rev, revisar, revisando] = useActionState(revisarContratosAccion, undefined);
  const [conf, confirmar, confirmando] = useActionState(confirmarContratosAccion, undefined);
  const [cereales, setCereales] = useState<Record<string, string>>({});
  const [compradores, setCompradores] = useState<Record<string, string>>({});
  const [omitir, setOmitir] = useState<Set<number>>(new Set());
  const [ver, setVer] = useState<"todas" | "nuevas" | "ya" | "error">("todas");
  const d = rev?.datos;
  useEffect(() => {
    if (!d) return;
    const ini = (xs: Item[]) => Object.fromEntries(xs.map((x) => [x.clave, x.sugerido]));
    setCereales(ini(d.reconocer.cereales)); setCompradores(ini(d.reconocer.compradores)); setOmitir(new Set());
  }, [d]);
  if (!d) {
    return (
      <form action={revisar} className="tarjeta flex flex-wrap items-end gap-2 p-4 text-sm">
        <label className="block"><span className="etiqueta">Planilla de contratos (.xlsx, una hoja por cereal)</span><input type="file" name="archivo" accept=".xlsx" required className="input" /></label>
        <button className="btn-primario" disabled={revisando}>{revisando ? "Leyendo…" : "Revisar"}</button>
        {rev?.error && <p className="w-full text-red-700">{rev.error}</p>}
        <p className="w-full text-xs text-gray-500">Se leen las hojas con las columnas Nro. Negocio, Contrato Corr. y Comprador, hasta el resumen por comprador. Las toneladas en negativo son ventas; las positivas (contratos de clientes) no se importan.</p>
      </form>
    );
  }
  const faltan = [
    ...d.reconocer.cereales.filter((x) => !cereales[x.clave]).map((x) => `cereal de la hoja «${x.nombre}»`),
    ...d.reconocer.compradores.filter((x) => !compradores[x.clave]).map((x) => `comprador «${x.nombre}»`),
  ];
  const nuevas = d.filas.filter((f) => !f.yaCargado && !f.errores.length && !omitir.has(f.n));
  const lista = d.filas.filter((f) => ver === "todas" || (ver === "nuevas" ? !f.yaCargado && !f.errores.length : ver === "ya" ? !!f.yaCargado : f.errores.length > 0));
  const sel = (valor: string, cambiar: (v: string) => void, opciones: { valor: string; etiqueta: string }[], nuevo?: string) => (
    <select value={valor} onChange={(e) => cambiar(e.target.value)} className={`input !py-1 text-sm ${valor ? "" : "border-amber-400"}`}><option value="">Elegí…</option>{nuevo && <option value="nuevo">+ Crear cliente «{nuevo}»</option>}{opciones.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
  );
  const tabla = (titulo: string, items: Item[], celda: (x: Item) => React.ReactNode) => items.length > 0 && (
    <div className="tarjeta overflow-x-auto p-3">
      <p className="mb-1 font-semibold">{titulo}</p>
      <table className="tabla text-sm"><tbody>{items.map((x) => (
        <tr key={x.clave}><td className="w-56">{x.nombre} <span className="text-xs text-gray-500">({x.filas})</span></td><td>{celda(x)}</td></tr>
      ))}</tbody></table>
    </div>
  );
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600">Hojas leídas: {d.leidas.join(", ")}{d.ignoradas.length > 0 && <> · sin contratos (no se leen): {d.ignoradas.join(", ")}</>}</p>
      <p className="text-sm">{d.filas.length} renglones · <b>{nuevas.length} para registrar</b> · {d.filas.filter((f) => f.yaCargado).length} ya cargados · {d.filas.filter((f) => f.errores.length).length} con error (no se cargan)</p>
      <div className="grid gap-3 lg:grid-cols-2">
        {tabla("Cereal de cada hoja", d.reconocer.cereales, (x) => sel(cereales[x.clave] ?? "", (v) => setCereales({ ...cereales, [x.clave]: v }), d.opciones.cereales))}
        {tabla("Compradores (cada nombre de la planilla)", d.reconocer.compradores, (x) => sel(compradores[x.clave] ?? "", (v) => setCompradores({ ...compradores, [x.clave]: v }), d.opciones.clientes, x.nombre))}
      </div>
      <form action={confirmar} className="space-y-2">
        <input type="hidden" name="datos" value={JSON.stringify({ filas: d.filas, mapas: { cereales, compradores }, omitir: [...omitir] })} />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button className="btn-primario" disabled={confirmando || !nuevas.length || faltan.length > 0 || !!conf?.resultado}>{confirmando ? "Registrando…" : `Registrar ${nuevas.length}`}</button>
          {faltan.length > 0 && <span className="text-amber-700">Falta elegir: {faltan.slice(0, 6).join(" · ")}{faltan.length > 6 ? ` y ${faltan.length - 6} más` : ""}</span>}
          <span className="ml-auto">Ver: </span>
          <select value={ver} onChange={(e) => setVer(e.target.value as typeof ver)} className="input w-auto !py-1 text-sm"><option value="todas">Todos</option><option value="nuevas">Para registrar</option><option value="ya">Ya cargados</option><option value="error">Con error</option></select>
        </div>
        {conf?.error && <p className="text-sm text-red-700">{conf.error}</p>}
        {conf?.resultado && (
          <div className="rounded border border-green-300 bg-green-50 p-2 text-sm">
            <p className="text-green-800">Registrados {conf.resultado.hechas} contratos. <a href="/planta/contratos" className="text-marca-700 underline">Ver los contratos</a></p>
            {conf.resultado.errores.length > 0 && <details open><summary className="cursor-pointer text-red-700">No se pudieron registrar ({conf.resultado.errores.length})</summary><ul className="list-disc pl-5 text-xs">{conf.resultado.errores.map((e) => <li key={e}>{e}</li>)}</ul></details>}
            {conf.resultado.avisos.length > 0 && <details open><summary className="cursor-pointer text-amber-700">Avisos ({conf.resultado.avisos.length})</summary><ul className="list-disc pl-5 text-xs">{conf.resultado.avisos.map((e) => <li key={e}>{e}</li>)}</ul></details>}
          </div>
        )}
      </form>
      <div className="tarjeta max-h-[65vh] overflow-auto p-0">
        <table className="tabla text-xs">
          <thead className="sticky top-0"><tr><th>Registrar</th><th>Hoja</th><th>N° contrato</th><th>Negocio</th><th>Fecha</th><th>Comprador</th><th className="text-right">Toneladas</th><th className="text-right">Fijadas</th><th>Entrega</th><th>Corredor</th><th>Observaciones</th><th>Estado</th></tr></thead>
          <tbody>{lista.map((f) => {
            const ok = !f.yaCargado && !f.errores.length;
            return (
              <tr key={f.n} className={ok ? "" : "text-gray-400"}>
                <td>{ok && <input type="checkbox" checked={!omitir.has(f.n)} onChange={(e) => { const n = new Set(omitir); if (e.target.checked) n.delete(f.n); else n.add(f.n); setOmitir(n); }} aria-label="Registrar este contrato" />}</td>
                <td className="whitespace-nowrap">{f.hoja} · {f.fila}</td><td className="whitespace-nowrap">{f.v.numero}</td><td className="whitespace-nowrap">{f.v.negocio}</td>
                <td className="whitespace-nowrap">{f.v.fecha ? fechaAR(f.v.fecha) : ""}</td>
                <td>{f.v.comprador}{ok && compradores[claveNombre(f.v.comprador)] === "nuevo" && <span className="ml-1 text-amber-700">(nuevo)</span>}</td>
                <td className="text-right">{fmt(f.v.toneladas)}</td><td className="text-right">{fmt(f.v.fijadas)}</td>
                <td className="whitespace-nowrap">{[f.v.desde, f.v.hasta].filter(Boolean).map(fechaAR).join(" – ")}</td>
                <td>{f.v.corredor}</td><td className="max-w-64">{f.v.obs}</td>
                <td>{f.yaCargado ? <span>{f.yaCargado === "ya cargado" ? "Ya cargado" : "Repetido en la planilla"}</span> : f.errores.length ? <span className="text-red-700">{f.errores.join(" · ")}</span> : <span className="text-amber-700">{f.avisos.join(" · ")}</span>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </div>
  );
}
