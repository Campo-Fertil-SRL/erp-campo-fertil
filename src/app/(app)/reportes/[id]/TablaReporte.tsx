"use client";
import { useMemo, useState } from "react";
import type { Celda, Columna } from "@/lib/reportes/catalogo";
import { esNumerica, textoCelda } from "@/lib/reportes/celdas";
import { comparar } from "@/lib/tabla";

type Orden = { col: number; dir: "desc" | "asc" } | null;

const valor = (v: Celda) => (v instanceof Date ? v.getTime() : v);
const ordenar = (a: Celda, b: Celda, dir: "desc" | "asc") => comparar(valor(a), valor(b), dir);

/**
 * Tabla de un reporte en pantalla (FB-044): los títulos quedan fijos al bajar y cada columna se ordena
 * tocando su título — primero de mayor a menor, después de menor a mayor, y un tercer toque vuelve al orden original.
 */
export function TablaReporte({ columnas, filas, totales }: { columnas: Columna[]; filas: Celda[][]; totales?: Celda[] }) {
  const [orden, setOrden] = useState<Orden>(null);
  const vista = useMemo(() => (orden ? [...filas].sort((a, b) => ordenar(a[orden.col], b[orden.col], orden.dir)) : filas), [filas, orden]);
  const tocar = (col: number) => setOrden((o) => (!o || o.col !== col ? { col, dir: "desc" } : o.dir === "desc" ? { col, dir: "asc" } : null));
  const numCls = (j: number) => (esNumerica(columnas[j]) ? "whitespace-nowrap text-right tabular-nums" : "");

  return (
    <div className="max-h-[75vh] overflow-auto">
      <table className="tabla">
        <thead className="sticky top-0 z-10">
          <tr>
            {columnas.map((c, j) => {
              const activa = orden?.col === j;
              return (
                <th key={c.titulo} className={`!bg-marca-50 ${esNumerica(c) ? "text-right" : ""}`} aria-sort={activa ? (orden!.dir === "desc" ? "descending" : "ascending") : "none"}>
                  <button type="button" onClick={() => tocar(j)} title="Ordenar" className={`inline-flex items-center gap-1 uppercase hover:text-marca-800 ${activa ? "text-marca-800" : ""}`}>
                    {c.titulo}
                    <span aria-hidden className={activa ? "" : "opacity-30"}>{activa ? (orden!.dir === "desc" ? "▼" : "▲") : "↕"}</span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        {/* Una celda de texto con un segundo renglón (ej. el chofer debajo del dominio, FB-133) lo muestra más chico, y
            esas tablas llevan más espacio entre filas */}
        <tbody className={filas.some((f) => f.some((v) => typeof v === "string" && v.includes("\n"))) ? "[&_td]:py-3 [&_tr]:border-b [&_tr]:border-gray-200" : ""}>
          {vista.map((fila, i) => (
            <tr key={i}>
              {fila.map((v, j) => <td key={j} className={`${numCls(j)} ${typeof v === "number" && v < 0 && columnas[j].tipo === "pesos" ? "text-red-700" : ""}`}>{typeof v === "string" && v.includes("\n") ? <><span className="whitespace-nowrap">{v.split("\n")[0]}</span><div className="whitespace-nowrap text-xs text-gray-600">{v.split("\n").slice(1).join(" · ")}</div></> : textoCelda(v, columnas[j])}</td>)}
            </tr>
          ))}
        </tbody>
        {totales && <tfoot className="sticky bottom-0 bg-white"><tr className="border-t-2 font-semibold">{totales.map((v, j) => <td key={j} className={numCls(j)}>{v === null ? "" : textoCelda(v, columnas[j])}</td>)}</tr></tfoot>}
      </table>
    </div>
  );
}
