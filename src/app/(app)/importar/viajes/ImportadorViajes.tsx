"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { confirmarViajesAccion, revisarViajesAccion } from "./acciones";

const fmtFecha = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");
const pesos = (v?: string) => (v ? Number(v).toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }) : "—");

export function ImportadorViajes() {
  const [revision, revisar, revisando] = useActionState(revisarViajesAccion, undefined);
  const [confirmacion, confirmar, confirmando] = useActionState(confirmarViajesAccion, undefined);
  const [excluidas, setExcluidas] = useState<Set<number>>(new Set());
  const previa = revision?.previa;
  const validas = previa?.filas.filter((f) => !f.errores.length) ?? [];
  const aImportar = validas.filter((f) => !excluidas.has(f.n));
  const nuevos = aImportar.filter((f) => !f.existente).length, completan = aImportar.length - nuevos;
  const r = confirmacion?.resultado;

  if (r) {
    return (
      <div className="tarjeta space-y-2 p-4 text-sm">
        <p className="text-lg font-semibold text-green-700">Importación terminada</p>
        <ul className="list-disc pl-5">
          <li>{r.viajes} viaje(s) cargados{r.desde ? ` (del ${fmtFecha(r.desde)} al ${fmtFecha(r.hasta)})` : ""}</li>
          {r.completados > 0 && <li>{r.completados} viaje(s) ya cargados completados con los datos que les faltaban</li>}
          <li>{r.finalizados} finalizados, listos para liquidar</li>
          {r.pendientes > 0 && <li className="text-orange-700">{r.pendientes} quedaron Pendientes porque el chofer no tiene unidad: abrí cada viaje y asignale la unidad</li>}
          {r.clientes > 0 && <li>{r.clientes} cliente(s) nuevo(s): completá sus fichas en Clientes</li>}
          {r.lugares > 0 && <li>{r.lugares} origen(es)/destino(s) nuevo(s)</li>}
          {r.productos > 0 && <li>{r.productos} cereal(es) nuevo(s)</li>}
        </ul>
        <div className="flex gap-2 pt-2"><Link href="/viajes" className="btn-primario">Ver viajes</Link><a href="" className="btn-secundario">Importar otro archivo</a></div>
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
            <span className="text-green-700">{validas.filter((f) => !f.existente).length} para importar</span>
            {validas.some((f) => f.existente) && <span className="text-amber-700">{validas.filter((f) => f.existente).length} completan viajes ya cargados</span>}
            {previa.filas.length > validas.length && <span className="text-red-700">{previa.filas.length - validas.length} con errores (no se importan)</span>}
            {previa.resumen.length > 0 && <span className="text-gray-600">· {previa.resumen.join(" · ")}</span>}
          </div>
          <p className="mb-3 text-xs text-gray-500">Columnas: {previa.columnas.map((c) => `${c.titulo} → ${c.uso}`).join(" · ")}</p>
          <div className="max-h-[60vh] overflow-auto">
            <table className="tabla">
              <thead className="sticky top-0 z-10"><tr className="[&>th]:!bg-marca-50"><th>Incluir</th><th>Fila</th><th>Fecha</th><th>Cliente</th><th>Cereal</th><th>Origen → Destino</th><th className="text-right">Km</th><th>Carta de porte</th><th className="text-right">Toneladas</th><th className="text-right">Tarifa</th><th className="text-right">Importe</th><th>Chofer</th><th>Unidad</th><th>Observaciones</th></tr></thead>
              <tbody>
                {previa.filas.map((f) => {
                  const ok = !f.errores.length;
                  return (
                    <tr key={f.n} className={!ok ? "bg-red-50/60" : f.existente ? "bg-amber-50/60" : ""}>
                      <td>{ok ? <input type="checkbox" className="h-4 w-4 accent-marca-600" checked={!excluidas.has(f.n)} onChange={(e) => setExcluidas((s) => { const n = new Set(s); if (e.target.checked) n.delete(f.n); else n.add(f.n); return n; })} /> : "—"}</td>
                      <td>{f.n}</td><td className="whitespace-nowrap">{fmtFecha(f.fecha) || f.fechaTexto}</td><td className="font-medium">{f.cliente}</td><td>{f.producto ?? "—"}</td>
                      <td>{f.origen ?? "—"} → {f.destino ?? "—"}</td><td className="text-right">{f.km ?? "—"}</td><td>{f.cartaPorte ?? "—"}</td>
                      <td className="text-right tabular-nums">{f.toneladas ?? f.kilos ?? "—"}</td><td className="text-right tabular-nums">{f.tarifa ?? "—"}</td><td className="text-right tabular-nums">{pesos(f.importe)}</td>
                      <td>{f.choferNombre ?? f.chofer}</td><td>{f.unidad ?? <span className="text-orange-700">sin unidad</span>}</td>
                      <td className="min-w-64 text-xs">
                        {f.existente && <span className="block font-medium text-amber-800">Ya cargado ({f.existente.numero}): se completa {f.completar?.map((c) => c.texto).join(", ")}</span>}
                        {f.errores.map((e) => <span key={e} className="block text-red-700">✖ {e}</span>)}
                        {f.avisos.map((a) => <span key={a} className="block text-gray-600">• {a}</span>)}
                        {f.campo && <span className="block text-marca-800">Propia: {f.campo}{f.lote ? ` · lote ${f.lote}` : ""}{f.toneladasNetas ? ` · neto ${Number(f.toneladasNetas).toLocaleString("es-AR", { maximumFractionDigits: 2 })} t` : ""}{f.mermaPorcentaje ? ` (merma ${Number(f.mermaPorcentaje).toLocaleString("es-AR", { maximumFractionDigits: 2 })} %)` : ""}</span>}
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
            <button className="btn-primario" disabled={confirmando || !aImportar.length}>{confirmando ? "Importando…" : [nuevos ? `Importar ${nuevos} viaje(s)` : "", completan ? `${nuevos ? "y c" : "C"}ompletar ${completan} ya cargado(s)` : ""].filter(Boolean).join(" ")}</button>
            <span className="text-xs text-gray-500">Se guarda todo junto (o nada si aparece un error). Las filas con errores no se importan: corregilas en la planilla y volvé a subirla (los viajes ya cargados no se duplican: solo se les completan los datos que les faltan, sin pisar lo cargado).</span>
            {confirmacion?.error && <div className="w-full text-sm text-red-700"><p>{confirmacion.error}</p>{confirmacion.errores?.map((e) => <p key={e}>{e}</p>)}</div>}
          </form>
        </div>
      )}
    </div>
  );
}
