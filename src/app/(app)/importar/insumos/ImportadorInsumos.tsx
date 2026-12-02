"use client";
// FB-308: importador de insumos (revisar → vista previa → importar).
import { useActionState, useState } from "react";
import Link from "next/link";
import { confirmarInsumosAccion, revisarInsumosAccion } from "./acciones";
import { CATEGORIAS_INSUMO, UNIDADES_INSUMO, type FilaInsumo } from "@/lib/agro/insumosTipos";

const num = (v: string | null) => (v ? Number(v).toLocaleString("es-AR", { maximumFractionDigits: 4 }) : "");
const precio = (v: string | null, m: string) => (v ? `${m === "USD" ? "US$" : "$"} ${num(v)}` : "—");

export function ImportadorInsumos() {
  const [revision, revisar, revisando] = useActionState(revisarInsumosAccion, undefined);
  const [confirmacion, confirmar, confirmando] = useActionState(confirmarInsumosAccion, undefined);
  const [excluidas, setExcluidas] = useState<Set<number>>(new Set());
  const previa = revision?.previa;
  const filas = previa?.filas ?? [];
  const validas = filas.filter((f) => !f.errores.length);
  const aImportar = validas.filter((f) => !excluidas.has(f.n));
  const r = confirmacion?.resultado;
  const deps = previa?.depositos ?? [];

  if (r) {
    return (
      <div className="tarjeta space-y-2 p-4 text-sm">
        <p className="text-lg font-semibold text-green-700">Importación terminada</p>
        <ul className="list-disc pl-5">
          <li>{r.creados} insumo(s) nuevos</li>
          <li>{r.actualizados} insumo(s) actualizados</li>
          {r.depositos > 0 && <li>{r.depositos} depósito(s) nuevos</li>}
          <li>{r.movimientos} movimiento(s) de stock</li>
        </ul>
        <div className="flex flex-wrap gap-2 pt-2">
          <Link href="/insumos" className="btn-primario">Ver insumos</Link>
          <Link href="/stock" className="btn-secundario">Ver stock</Link>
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
          <div className="mb-2 flex flex-wrap items-center gap-3 text-sm"><b>{revision?.archivo}</b>{previa.resumen.map((x) => <span key={x}>{x}</span>)}</div>
          <p className="mb-3 text-xs text-gray-500">Columnas: {previa.columnas.map((c) => `${c.titulo} → ${c.uso}`).join(" · ")}</p>
          <div className="max-h-[60vh] overflow-auto">
            <table className="tabla text-sm">
              <thead className="sticky top-0 z-10">
                <tr className="[&>th]:!bg-marca-50">
                  <th>Incluir</th><th>Fila</th><th>Código</th><th>Producto</th><th>Categoría</th><th>Unidad</th><th className="text-right">Costo</th><th className="text-right">Venta</th>
                  {deps.map((d) => <th key={d.nombre} className="text-right">{d.nombre}{d.nuevo ? " (nuevo)" : ""}</th>)}
                  <th>Observaciones</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f: FilaInsumo) => {
                  const ok = !f.errores.length;
                  return (
                    <tr key={f.n} className={ok ? "" : "bg-red-50/60"}>
                      <td>{ok ? <input type="checkbox" className="h-4 w-4 accent-marca-600" checked={!excluidas.has(f.n)} onChange={(e) => setExcluidas((s) => { const n = new Set(s); if (e.target.checked) n.delete(f.n); else n.add(f.n); return n; })} /> : "—"}</td>
                      <td>{f.n}</td>
                      <td className="whitespace-nowrap">{f.codigo ?? "—"}</td>
                      <td className="font-medium">{f.nombre || "—"}</td>
                      <td>{f.categoria ? CATEGORIAS_INSUMO[f.categoria] : "—"}</td>
                      <td>{f.unidad ? UNIDADES_INSUMO[f.unidad] : "—"}</td>
                      <td className="whitespace-nowrap text-right tabular-nums">{precio(f.precioCosto, f.moneda)}</td>
                      <td className="whitespace-nowrap text-right tabular-nums">{precio(f.precioVenta, f.moneda)}</td>
                      {deps.map((d) => <td key={d.nombre} className="text-right tabular-nums">{num(f.cantidades.find((c) => c.deposito === d.nombre)?.cantidad ?? null) || "—"}</td>)}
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
            <button className="btn-primario" disabled={confirmando || !aImportar.length}>{confirmando ? "Importando…" : `Importar ${aImportar.length} insumo(s)`}</button>
            <span className="text-xs text-gray-500">Se guarda todo junto (o nada si aparece un error). Las filas con errores no se importan. Volver a subir el archivo no duplica: actualiza.</span>
            {confirmacion?.error && <div className="w-full text-sm text-red-700"><p>{confirmacion.error}</p>{confirmacion.errores?.map((e) => <p key={e}>{e}</p>)}</div>}
          </form>
        </div>
      )}
    </div>
  );
}
