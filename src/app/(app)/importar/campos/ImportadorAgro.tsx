"use client";
// Importador de Campos y de Lotes por campaña (FB-080): mismo flujo que el resto (revisar → vista previa → importar).
import { useActionState, useState } from "react";
import Link from "next/link";
import { confirmarCamposAccion, confirmarLotesAccion, revisarCamposAccion, revisarLotesAccion } from "./acciones";
import type { FilaCampoNuevo, FilaLote } from "@/lib/agro/importarCamposLotes";

const fmtFecha = (iso: string | null) => (iso && iso !== "?" ? iso.split("-").reverse().join("/") : "");
const num = (v: string | null) => (v && v !== "NaN" ? Number(v).toLocaleString("es-AR", { maximumFractionDigits: 4 }) : "");
const FORMA: Record<string, string> = { MONTO_HA: "Monto por ha", GRANO_HA: "Grano por ha", CARNE_HA: "Kilos de carne por ha" };
const GRANO: Record<string, string> = { SOJA: "Soja", MAIZ: "Maíz", TRIGO: "Trigo", GIRASOL: "Girasol", SORGO: "Sorgo" };

function arrendamiento(f: FilaCampoNuevo) {
  if (!f.forma || f.forma === "?") return f.textos.forma || "—";
  const v = num(f.valorHa) || f.textos.valor;
  if (f.forma === "MONTO_HA") return `${f.moneda === "USD" ? "USD" : f.moneda === "ARS" ? "$" : f.textos.moneda || "?"} ${v} por ha`;
  if (f.forma === "GRANO_HA") return `${v} qq de ${f.grano && f.grano !== "?" ? GRANO[f.grano].toLowerCase() : f.textos.grano || "?"} por ha`;
  return `${v} kg de carne por ha`;
}

type Fila = (FilaCampoNuevo | FilaLote) & { n: number; errores: string[]; avisos: string[] };

export function ImportadorAgro({ tipo }: { tipo: "campos" | "lotes" }) {
  const esCampos = tipo === "campos";
  const [revision, revisar, revisando] = useActionState(esCampos ? revisarCamposAccion : revisarLotesAccion, undefined);
  const [confirmacion, confirmar, confirmando] = useActionState(esCampos ? confirmarCamposAccion : confirmarLotesAccion, undefined);
  const [excluidas, setExcluidas] = useState<Set<number>>(new Set());
  const previa = revision?.previa;
  const filas = (previa?.filas ?? []) as Fila[];
  const validas = filas.filter((f) => !f.errores.length);
  const aImportar = validas.filter((f) => !excluidas.has(f.n));
  const r = confirmacion?.resultado as unknown as Record<string, number> | undefined;

  if (r) {
    return (
      <div className="tarjeta space-y-2 p-4 text-sm">
        <p className="text-lg font-semibold text-green-700">Importación terminada</p>
        {esCampos ? (
          <ul className="list-disc pl-5"><li>{r.creados} campo(s) nuevos</li><li>{r.actualizados} campo(s) actualizados</li>{r.agronomos > 0 && <li>{r.agronomos} ingeniero(s) agrónomo(s) nuevos (completá su ficha)</li>}</ul>
        ) : (
          <ul className="list-disc pl-5">
            <li>{r.lotes} lote(s) nuevos</li>
            <li>{r.siembras} cultivo(s) cargados{r.siembrasActualizadas ? ` · ${r.siembrasActualizadas} actualizados` : ""}</li>
            <li>{r.ganado} lote(s) con ganadería{r.ganadoActualizado ? ` · ${r.ganadoActualizado} actualizados` : ""}</li>
            {r.campanias > 0 && <li>{r.campanias} campaña(s) nuevas</li>}
            {r.cultivos > 0 && <li>{r.cultivos} cultivo(s) nuevos en la lista</li>}
          </ul>
        )}
        <div className="flex flex-wrap gap-2 pt-2">
          <Link href="/campos" className="btn-primario">Ver campos</Link>
          {esCampos ? <Link href="/importar/lotes" className="btn-secundario">Importar lotes por campaña</Link> : <Link href="/costos-campos" className="btn-secundario">Ver costos por campaña</Link>}
          <a href="" className="btn-secundario">Importar otro archivo</a>
        </div>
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
            <b>{revision?.archivo}</b>
            {previa.resumen.map((x) => <span key={x}>{x}</span>)}
          </div>
          <p className="mb-3 text-xs text-gray-500">Columnas: {previa.columnas.map((c) => `${c.titulo} → ${c.uso}`).join(" · ")}</p>
          <div className="max-h-[60vh] overflow-auto">
            <table className="tabla">
              <thead className="sticky top-0 z-10">
                <tr className="[&>th]:!bg-marca-50">
                  <th>Incluir</th><th>Fila</th>
                  {esCampos ? <><th>Campo</th><th className="text-right">Ha</th><th>Tenencia</th><th>Arrendamiento / valor estimado</th><th>Contrato</th><th>Agrónomo</th></>
                    : <><th>Campaña</th><th>Campo</th><th>Lote</th><th className="text-right">Ha</th><th>Uso</th><th>Cultivo</th></>}
                  <th>Observaciones</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => {
                  const ok = !f.errores.length;
                  return (
                    <tr key={f.n} className={ok ? "" : "bg-red-50/60"}>
                      <td>{ok ? <input type="checkbox" className="h-4 w-4 accent-marca-600" checked={!excluidas.has(f.n)} onChange={(e) => setExcluidas((s) => { const n = new Set(s); if (e.target.checked) n.delete(f.n); else n.add(f.n); return n; })} /> : "—"}</td>
                      <td>{f.n}</td>
                      {esCampos ? (() => { const c = f as FilaCampoNuevo; return (<>
                        <td className="font-medium">{c.campo || "—"}</td>
                        <td className="text-right tabular-nums">{num(c.hectareas) || c.textos.hectareas || "—"}</td>
                        <td>{c.tenencia === "ALQUILADO" ? "Alquilado" : c.tenencia === "PROPIO" ? "Propio" : c.textos.tenencia || "—"}</td>
                        <td className="whitespace-nowrap">{arrendamiento(c)}{c.tenencia === "PROPIO" ? <span className="text-xs text-gray-500"> (estimado)</span> : ""}</td>
                        <td className="whitespace-nowrap text-xs">{c.inicio || c.vencimiento ? `${fmtFecha(c.inicio) || "—"} → ${fmtFecha(c.vencimiento) || "—"}` : "—"}</td>
                        <td>{c.agronomo ?? "—"}</td>
                      </>); })() : (() => { const l = f as FilaLote; return (<>
                        <td>{l.ciclo || l.textos.campania || "—"}</td>
                        <td className="font-medium">{l.campo || "—"}</td>
                        <td>{l.lote || "—"}</td>
                        <td className="text-right tabular-nums">{num(l.hectareas) || l.textos.hectareas || "—"}</td>
                        <td>{l.uso === "AGRICULTURA" ? "Agricultura" : l.uso === "GANADERIA" ? "Ganadería" : l.textos.uso || "—"}</td>
                        <td>{l.uso === "AGRICULTURA" ? l.cultivo ?? "—" : "—"}</td>
                      </>); })()}
                      <td className="min-w-64 text-xs">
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
            <span className="text-xs text-gray-500">Se guarda todo junto (o nada si aparece un error). Las filas con errores no se importan: corregilas y volvé a subir el archivo (lo ya cargado no se duplica: se actualiza).</span>
            {confirmacion?.error && <div className="w-full text-sm text-red-700"><p>{confirmacion.error}</p>{confirmacion.errores?.map((e) => <p key={e}>{e}</p>)}</div>}
          </form>
        </div>
      )}
    </div>
  );
}
