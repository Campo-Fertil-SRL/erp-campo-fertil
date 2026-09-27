"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { confirmarImportacionAccion, revisarArchivoAccion } from "./acciones";

type Campo = { nombre: string; etiqueta: string; requerido: boolean };

export function Importador({ slug, campos, volver }: { slug: string; campos: Campo[]; volver: string }) {
  const [revision, revisar, revisando] = useActionState(revisarArchivoAccion.bind(null, slug), undefined);
  const [confirmacion, confirmar, confirmando] = useActionState(confirmarImportacionAccion.bind(null, slug), undefined);
  const [excluidas, setExcluidas] = useState<Set<number>>(new Set());
  const previa = revision?.previa;
  const usadas = previa ? campos.filter((c) => previa.columnas.some((x) => x.campo === c.nombre)) : [];
  const validas = previa?.filas.filter((f) => !Object.keys(f.errores).length) ?? [];
  const aImportar = validas.filter((f) => !excluidas.has(f.n));
  const resultado = confirmacion?.resultado;

  if (resultado) {
    return (
      <div className="tarjeta space-y-3 p-4">
        <p className="text-lg font-semibold text-green-700">Se importaron {resultado.creados} registro(s) nuevo(s).</p>
        {(resultado.completados > 0 || resultado.sinCambios > 0) && <p className="text-sm text-gray-700">Ya cargados: {resultado.completados} completado(s) con datos que faltaban · {resultado.sinCambios} sin cambios.</p>}
        {resultado.errores.length > 0 && (
          <div className="text-sm">
            <p className="font-medium text-orange-700">{resultado.errores.length} fila(s) no se importaron:</p>
            <ul className="list-disc pl-5">{resultado.errores.map((e) => <li key={e.n}>Fila {e.n}: {e.mensaje}</li>)}</ul>
          </div>
        )}
        <div className="flex gap-2"><Link href={volver} className="btn-primario">Ver el listado</Link><a href="" className="btn-secundario">Importar otro archivo</a></div>
      </div>
    );
  }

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
        <div className="tarjeta p-4">
          <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
            <b>{revision?.archivo}</b>
            <span>{previa.filas.length} filas</span>
            <span className="text-green-700">{validas.length} correctas</span>
            <span className="text-red-700">{previa.filas.length - validas.length} con errores</span>
            <span className="text-gray-600">· {previa.filas.filter((f) => !f.existente).length} nuevos · {previa.filas.filter((f) => f.existente?.completa.length).length} ya cargados a completar · {previa.filas.filter((f) => f.existente && !f.existente.completa.length).length} sin cambios</span>
          </div>
          {previa.faltantes.length > 0 && <p className="mb-2 text-sm text-red-700">Faltan columnas obligatorias: {previa.faltantes.join(", ")}.</p>}
          {previa.columnas.some((c) => !c.campo) && <p className="mb-2 text-xs text-gray-500">Columnas que no se usan: {previa.columnas.filter((c) => !c.campo).map((c) => c.titulo || "(sin título)").join(", ")}.</p>}
          <div className="max-h-[60vh] overflow-auto">
            <table className="tabla">
              <thead><tr><th>Incluir</th><th>Fila</th><th>Qué se hace</th><th>Errores</th>{usadas.map((c) => <th key={c.nombre}>{c.etiqueta}</th>)}</tr></thead>
              <tbody>
                {previa.filas.map((f) => {
                  const ok = !Object.keys(f.errores).length;
                  return (
                    <tr key={f.n} className={ok ? "" : "bg-red-50/60"}>
                      <td>{ok ? <input type="checkbox" className="h-4 w-4 accent-marca-600" checked={!excluidas.has(f.n)} onChange={(e) => setExcluidas((s) => { const n = new Set(s); if (e.target.checked) n.delete(f.n); else n.add(f.n); return n; })} /> : "—"}</td>
                      <td>{f.n}</td>
                      <td className="min-w-48 text-xs">{!f.existente ? <span className="text-green-700">Nuevo</span> : f.existente.completa.length ? <span className="text-marca-700">Ya cargado: completa {f.existente.completa.join(", ").toLowerCase()}</span> : <span className="text-gray-500">Ya cargado: sin cambios</span>}{f.existente?.distintos.length ? <span className="block text-orange-700">No se cambia lo ya cargado en: {f.existente.distintos.join(", ").toLowerCase()}</span> : null}</td>
                      <td className="text-xs text-red-700">{Object.entries(f.errores).map(([k, e]) => `${campos.find((c) => c.nombre === k)?.etiqueta ?? k}: ${e}`).join(" · ")}</td>
                      {usadas.map((c) => <td key={c.nombre} className={f.errores[c.nombre] ? "text-red-700" : ""}>{f.valores[c.nombre] ?? ""}</td>)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <form action={confirmar} className="mt-3 flex flex-wrap items-center gap-3">
            <input type="hidden" name="archivo" value={revision?.archivo ?? ""} />
            <input type="hidden" name="filas" value={JSON.stringify(aImportar.map((f) => ({ n: f.n, valores: f.valores })))} />
            <button className="btn-primario" disabled={confirmando || !aImportar.length || previa.faltantes.length > 0}>{confirmando ? "Importando…" : `Importar ${aImportar.length} fila(s)`}</button>
            <span className="text-xs text-gray-500">Al importar se vuelve a validar todo; los registros ya cargados no se duplican (solo se completa lo vacío) y cada cambio queda en la auditoría.</span>
            {confirmacion?.error && <p className="w-full text-sm text-red-700">{confirmacion.error}</p>}
          </form>
        </div>
      )}
    </div>
  );
}
