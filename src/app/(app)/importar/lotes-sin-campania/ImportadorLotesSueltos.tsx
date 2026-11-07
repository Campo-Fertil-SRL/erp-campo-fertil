"use client";
// FB-162: importar lotes sin campaña. En la vista previa se elige a qué campo corresponde cada nombre de campo de la
// planilla (o cada lote, si hace falta uno distinto); la validación final la hace el servidor al importar.
import { useActionState, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { confirmarLotesSueltosAccion, revisarLotesSueltosAccion } from "../campos/acciones";

const num = (v: string | null) => (v && v !== "NaN" ? Number(v).toLocaleString("es-AR", { maximumFractionDigits: 2 }) : "");
const clave = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function ImportadorLotesSueltos() {
  const [revision, revisar, revisando] = useActionState(revisarLotesSueltosAccion, undefined);
  const [confirmacion, confirmar, confirmando] = useActionState(confirmarLotesSueltosAccion, undefined);
  const previa = revision?.previa;
  // Campo elegido por cada nombre de la planilla, y los que se cambian para un lote en particular
  const [porTexto, setPorTexto] = useState<Record<string, string>>({});
  const [porFila, setPorFila] = useState<Record<number, string>>({});
  const [excluidas, setExcluidas] = useState<Set<number>>(new Set());
  useEffect(() => {
    if (!previa) return;
    setPorTexto(Object.fromEntries(previa.equivalencias.map((e) => [clave(e.texto), e.campoId ? String(e.campoId) : ""])));
    setPorFila({}); setExcluidas(new Set());
  }, [previa]);
  const filas = useMemo(() => (previa?.filas ?? []).map((f) => {
    const elegido = porFila[f.n] ?? porTexto[clave(f.campoArchivo)] ?? "";
    // Los errores que dependían del campo se recalculan al elegirlo; los demás (hectáreas, repetidos) los vuelve a ver el servidor
    const errores = f.errores.filter((e) => !/elegí a qué campo|campo elegido/.test(e));
    if (!elegido) errores.push("elegí a qué campo corresponde");
    return { ...f, campoId: elegido ? Number(elegido) : null, errores };
  }), [previa, porTexto, porFila]);
  const aImportar = filas.filter((f) => !f.errores.length && !excluidas.has(f.n));
  const r = confirmacion?.resultado;
  const campos = previa?.campos ?? [];
  const select = (valor: string, cambiar: (v: string) => void, extra = "") => (
    <select value={valor} onChange={(e) => cambiar(e.target.value)} className={`input !py-1 ${extra} ${valor ? "" : "!border-amber-400"}`}>
      <option value="">— elegí el campo —</option>
      {campos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
    </select>
  );

  if (r) return (
    <div className="tarjeta space-y-2 p-4 text-sm">
      <p className="text-lg font-semibold text-green-700">Importación terminada</p>
      <ul className="list-disc pl-5"><li>{r.creados} lote(s) nuevos</li><li>{r.actualizados} lote(s) existentes completados</li></ul>
      <div className="flex flex-wrap gap-2 pt-2">
        <Link href="/lotes" className="btn-primario">Ver lotes</Link>
        <Link href="/campos/lotes" className="btn-secundario">Pasar lotes a otro campo</Link>
        <a href="" className="btn-secundario">Importar otro archivo</a>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <form action={revisar} className="tarjeta flex flex-wrap items-end gap-3 p-4">
        <label className="block">
          <span className="etiqueta">Archivo (.xlsx o .csv)</span>
          <input type="file" name="archivo" accept=".xlsx,.csv,.txt" required className="block text-sm file:mr-3 file:rounded-md file:border-0 file:bg-marca-600 file:px-3 file:py-2 file:text-white" />
        </label>
        <button className="btn-secundario" disabled={revisando}>{revisando ? "Revisando…" : "Revisar archivo"}</button>
        {revision?.error && <p className="w-full text-sm text-red-700">{revision.error}</p>}
      </form>

      {previa && (
        <>
          <div className="tarjeta p-4">
            <h2 className="mb-1 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">1. ¿A qué campo corresponde?</h2>
            <p className="mb-3 text-sm text-gray-600">Por cada nombre de campo que trae la planilla, elegí el campo del sistema (se propone el que tiene el mismo nombre). Si un lote va a otro campo, cambialo en su fila más abajo. {!campos.length && <b>No hay campos cargados: importalos primero.</b>}</p>
            <table className="tabla text-sm">
              <thead><tr><th>En la planilla dice</th><th className="text-right">Lotes</th><th>Campo del sistema</th></tr></thead>
              <tbody>
                {previa.equivalencias.map((e) => (
                  <tr key={clave(e.texto)}>
                    <td className="font-medium">{e.texto || <span className="text-gray-500">(sin campo)</span>}</td>
                    <td className="text-right">{e.lotes}</td>
                    <td>{select(porTexto[clave(e.texto)] ?? "", (v) => setPorTexto((x) => ({ ...x, [clave(e.texto)]: v })), "w-72")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="tarjeta p-4">
            <h2 className="mb-1 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">2. Revisá los lotes</h2>
            <div className="mb-2 flex flex-wrap gap-3 text-sm"><b>{revision?.archivo}</b><span>{filas.length} lote(s)</span><span>{aImportar.length} para importar</span><span>{filas.filter((f) => f.errores.length).length} con errores</span></div>
            <p className="mb-3 text-xs text-gray-500">Columnas: {previa.columnas.map((c) => `${c.titulo} → ${c.uso}`).join(" · ")}</p>
            <div className="max-h-[60vh] overflow-auto">
              <table className="tabla text-sm">
                <thead className="sticky top-0 z-10"><tr className="[&>th]:!bg-marca-50"><th>Incluir</th><th>Fila</th><th>Lote</th><th>Campo en la planilla</th><th>Campo del sistema</th><th className="text-right">Ha</th><th className="text-right">Ha productivas</th><th>Observaciones</th></tr></thead>
                <tbody>
                  {filas.map((f) => {
                    const ok = !f.errores.length;
                    return (
                      <tr key={f.n} className={ok ? "" : "bg-red-50/60"}>
                        <td>{ok ? <input type="checkbox" className="h-4 w-4 accent-marca-600" checked={!excluidas.has(f.n)} onChange={(e) => setExcluidas((s) => { const n = new Set(s); if (e.target.checked) n.delete(f.n); else n.add(f.n); return n; })} /> : "—"}</td>
                        <td>{f.n}</td>
                        <td className="font-medium">{f.lote}</td>
                        <td>{f.campoArchivo || "—"}</td>
                        <td>{select(f.campoId ? String(f.campoId) : "", (v) => setPorFila((x) => ({ ...x, [f.n]: v })), "w-56")}</td>
                        <td className="text-right tabular-nums">{num(f.hectareas) || f.textos.hectareas || "—"}</td>
                        <td className="text-right tabular-nums">{num(f.productivas) || f.textos.productivas || "—"}</td>
                        <td className="min-w-64 text-xs">
                          {f.errores.map((e) => <span key={e} className="block text-red-700">✖ {e}</span>)}
                          {f.avisos.filter((a) => f.campoId === previa.filas.find((x) => x.n === f.n)?.campoId).map((a) => <span key={a} className="block text-gray-600">• {a}</span>)}
                          {f.observaciones && <span className="block text-gray-500">{f.observaciones}</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <form action={confirmar} className="mt-3 flex flex-wrap items-center gap-3">
              <input type="hidden" name="archivo" value={revision?.archivo ?? ""} />
              <input type="hidden" name="filas" value={JSON.stringify(aImportar.map(({ errores: _e, avisos: _a, ...resto }) => resto))} />
              <button className="btn-primario" disabled={confirmando || !aImportar.length}>{confirmando ? "Importando…" : `Importar ${aImportar.length} lote(s)`}</button>
              <span className="text-xs text-gray-500">Se guarda todo junto (o nada si aparece un error). Reimportar no duplica: completa lo que le falte al lote.</span>
              {confirmacion?.error && <div className="w-full text-sm text-red-700"><p>{confirmacion.error}</p>{confirmacion.errores?.map((e) => <p key={e}>{e}</p>)}</div>}
            </form>
          </div>
        </>
      )}
    </div>
  );
}
