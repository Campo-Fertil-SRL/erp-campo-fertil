"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { confirmarCamposAccion, revisarCamposAccion } from "./acciones";

export function ImportadorCampos() {
  const [revision, revisar, revisando] = useActionState(revisarCamposAccion, undefined);
  const [confirmacion, confirmar, confirmando] = useActionState(confirmarCamposAccion, undefined);
  const [excluidas, setExcluidas] = useState<Set<number>>(new Set());
  const previa = revision?.previa;
  const validas = previa?.filas.filter((f) => !f.errores.length) ?? [];
  const aImportar = validas.filter((f) => !excluidas.has(f.n));
  const r = confirmacion?.resultado;

  if (r) {
    return (
      <div className="tarjeta space-y-2 p-4 text-sm">
        <p className="text-lg font-semibold text-green-700">Importación terminada</p>
        <ul className="list-disc pl-5">
          <li>{r.campos} campo(s) y {r.lotes} lote(s) nuevos</li>
          <li>{r.siembras} cultivo(s) cargados en los lotes{r.campanias ? ` (${r.campanias} campaña(s) nuevas)` : ""}</li>
          {r.ganado > 0 && <li>{r.ganado} lote(s) con ganado desde hoy (cuando el ganado salga, cargá la fecha en la ficha del campo)</li>}
          {r.agronomos > 0 && <li>{r.agronomos} ingeniero(s) agrónomo(s) nuevos: completá sus datos en Agricultura → Ingenieros agrónomos</li>}
          {r.cultivos > 0 && <li>{r.cultivos} cultivo(s) nuevos en la lista de cultivos</li>}
          {r.incompletos > 0 && <li className="text-orange-700">{r.incompletos} ficha(s) quedaron marcadas “para completar” (faltan hectáreas o agrónomo)</li>}
        </ul>
        <div className="flex gap-2 pt-2"><Link href="/campos" className="btn-primario">Ver campos y lotes</Link><a href="" className="btn-secundario">Importar otro archivo</a></div>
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
          <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
            <b>{revision?.archivo}</b><span>{previa.filas.length} filas</span>
            <span className="text-green-700">{validas.length} para importar</span>
            {previa.filas.length > validas.length && <span className="text-red-700">{previa.filas.length - validas.length} con errores</span>}
            <span className="text-gray-600">· {previa.resumen.join(" · ")}</span>
          </div>
          <p className="mb-3 text-xs text-gray-500">Columnas: {previa.columnas.map((c) => `${c.titulo} → ${c.uso}`).join(" · ")}</p>
          <div className="max-h-[60vh] overflow-auto">
            <table className="tabla">
              <thead><tr><th>Incluir</th><th>Fila</th><th>Campo</th><th>Lote</th><th className="text-right">Ha</th><th>Ubicación</th><th>Cultivo</th><th className="text-right">Ha ganado</th><th>Ing. agrónomo</th><th>Observaciones</th></tr></thead>
              <tbody>
                {previa.filas.map((f) => {
                  const ok = !f.errores.length;
                  return (
                    <tr key={f.n} className={ok ? "" : "bg-red-50/60"}>
                      <td>{ok ? <input type="checkbox" className="h-4 w-4 accent-marca-600" checked={!excluidas.has(f.n)} onChange={(e) => setExcluidas((s) => { const n = new Set(s); if (e.target.checked) n.delete(f.n); else n.add(f.n); return n; })} /> : "—"}</td>
                      <td>{f.n}</td><td className="font-medium">{f.campo}</td><td>{f.lote}</td>
                      <td className="text-right">{f.hectareas ?? <span className="text-orange-700">falta</span>}</td>
                      <td>{f.ubicacion ?? "—"}</td><td>{f.cultivo ?? "—"}</td>
                      <td className="text-right">{f.haGanado === null ? "—" : f.haGanado || "sí"}</td>
                      <td>{f.agronomo ?? "—"}</td>
                      <td className="text-xs">
                        {f.errores.map((e) => <span key={e} className="block text-red-700">✖ {e}</span>)}
                        {f.avisos.map((a) => <span key={a} className="block text-gray-600">• {a}</span>)}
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
            <button className="btn-primario" disabled={confirmando || !aImportar.length}>{confirmando ? "Importando…" : `Importar ${aImportar.length} fila(s)`}</button>
            <span className="text-xs text-gray-500">Se guarda todo junto (o nada si aparece un error). Los datos que faltan se completan después: esas fichas quedan marcadas.</span>
            {confirmacion?.error && <div className="w-full text-sm text-red-700"><p>{confirmacion.error}</p>{confirmacion.errores?.map((e) => <p key={e}>{e}</p>)}</div>}
          </form>
        </div>
      )}
    </div>
  );
}
