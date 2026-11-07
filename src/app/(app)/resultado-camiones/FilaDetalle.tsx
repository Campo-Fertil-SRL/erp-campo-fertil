"use client";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { detalleLineaAccion } from "./acciones";

type Item = { mes: string; fecha: string | null; camion: string; concepto: string; grupo: string | null; importe: number };
type Vista = "detalle" | "camion" | "grupo" | "grupoCamion";
const NOMBRE_GRUPO: Record<string, string> = { facturacion: "cliente", liquidacionChoferes: "chofer" };
type Fila = { clave: string; cols: string[]; cantidad: number; importe: number };

/** Agrupa los renglones según la vista elegida (FB-153); en «detalle», uno por importe. */
function agrupar(items: Item[], vista: Vista): Fila[] {
  if (vista === "detalle") return items.map((i, k) => ({ clave: String(k), cols: [i.fecha ? fecha(i.fecha) : "—", i.camion, i.concepto], cantidad: 1, importe: i.importe }));
  const m = new Map<string, Fila>();
  for (const i of items) {
    const cols = vista === "camion" ? [i.camion] : vista === "grupo" ? [i.grupo ?? "—"] : [i.grupo ?? "—", i.camion];
    const clave = cols.join("|");
    const f = m.get(clave) ?? { clave, cols, cantidad: 0, importe: 0 };
    f.cantidad++; f.importe += i.importe;
    m.set(clave, f);
  }
  return [...m.values()].sort((a, b) => b.importe - a.importe);
}
const leer = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const guardar = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };
const $ = (n: number) => n.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const etiquetaMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const fecha = (f: string) => f.split("-").reverse().join("/");

/**
 * Renglón del estado de resultados que, al hacerle clic, abre un popup con lo que lo compone mes a mes (FB-151):
 * viajes, comisiones, sueldos, ajustes, gastos, cargas de combustible, amortización…
 */
export function FilaDetalle({ linea, nombre, desde, hasta, camionId, className, children }: { linea: string; nombre: string; desde: string; hasta: string; camionId: number | null; className?: string; children: ReactNode }) {
  // FB-154: el mes de la celda donde se hizo clic (null = todo el período: nombre del renglón o Total)
  const [abierto, setAbierto] = useState<{ mes: string | null } | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  // FB-153: cada uno elige cómo verlo (se recuerda en este navegador, por renglón)
  const clave = `erp.popupResultado.${linea}`;
  const [vista, setVista] = useState<Vista>("detalle");
  const [porMes, setPorMes] = useState(true);
  useEffect(() => {
    const g = leer(clave);
    if (g) { const [v, p] = g.split("|"); if (["detalle", "camion", "grupo", "grupoCamion"].includes(v)) setVista(v as Vista); setPorMes(p !== "total"); }
  }, [clave]);
  const elegir = (v: Vista, p: boolean) => { setVista(v); setPorMes(p); guardar(clave, `${v}|${p ? "mes" : "total"}`); };
  useEffect(() => {
    if (!abierto) return;
    let vigente = true;
    setItems(null);
    const d = abierto.mes ?? desde, h = abierto.mes ?? hasta;
    detalleLineaAccion(d, h, linea, camionId).then((r) => { if (vigente) setItems(r.items); });
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(null); };
    window.addEventListener("keydown", esc);
    return () => { vigente = false; window.removeEventListener("keydown", esc); };
  }, [abierto, desde, hasta, linea, camionId]);
  const conGrupo = !!items?.some((i) => i.grupo);
  const g = NOMBRE_GRUPO[linea] ?? "tipo";
  const opciones: [Vista, string][] = [["detalle", "Detalle"], ...(camionId ? [] : [["camion", "Por camión"] as [Vista, string]]), ...(conGrupo ? [["grupo", `Por ${g}`] as [Vista, string]] : []), ...(conGrupo && !camionId ? [["grupoCamion", `Por ${g} y camión`] as [Vista, string]] : [])];
  const v: Vista = opciones.some(([k]) => k === vista) ? vista : "detalle";
  const titulos = v === "detalle" ? ["Fecha", ...(camionId ? [] : ["Camión"]), "Detalle"] : v === "camion" ? ["Camión"] : [g[0].toUpperCase() + g.slice(1)]; // «por cliente y camión»: el camión va como título (FB-158)
  const unMes = !!abierto?.mes || desde === hasta;
  const separar = porMes && !unMes;
  const secciones: [string, Item[]][] = !items ? [] : separar ? [...new Set(items.map((i) => i.mes))].map((m) => [m, items.filter((i) => i.mes === m)]) : [["total", items]];
  const total = items?.reduce((a, i) => a + i.importe, 0) ?? 0;

  return (
    <>
      <tr className={`${className ?? ""} cursor-pointer hover:bg-marca-50/60`} title="Clic en un mes para ver cómo está compuesto ese mes (en el nombre o el total: todo el período)"
        onClick={(e) => {
          const t = e.target as HTMLElement;
          if (t.closest("a, button")) return;
          const mes = t.closest("td")?.getAttribute("data-mes");
          setAbierto({ mes: mes && mes !== "total" ? mes : null });
        }}>
        {children}
      </tr>
      {abierto && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setAbierto(null)}>
          <div className="tarjeta flex max-h-[85vh] w-full max-w-3xl flex-col p-0" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={nombre}>
            <div className="flex items-start justify-between border-b border-gray-100 p-4">
              <div>
                <h2 className="font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">{nombre}</h2>
                <p className="text-xs text-gray-600">{abierto.mes ? etiquetaMes(abierto.mes).toUpperCase() : `Del ${etiquetaMes(desde)} al ${etiquetaMes(hasta)}`} · {camionId ? "este camión" : "toda la flota"} · {items ? `${items.length} renglón(es)` : "calculando…"}</p>
              </div>
              <button type="button" className="btn-secundario !py-1 text-sm" onClick={() => setAbierto(null)}>Cerrar</button>
            </div>
            {items && items.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-gray-100 px-4 py-2 text-sm">
                <span className="text-gray-600">Ver:</span>
                {opciones.map(([k, t]) => <label key={k} className="flex items-center gap-1"><input type="radio" checked={v === k} onChange={() => elegir(k, porMes)} /> {t}</label>)}
                {!unMes && <span className="ml-auto flex items-center gap-3">
                  <label className="flex items-center gap-1"><input type="radio" checked={porMes} onChange={() => elegir(v, true)} /> Mes a mes</label>
                  <label className="flex items-center gap-1"><input type="radio" checked={!porMes} onChange={() => elegir(v, false)} /> Todo el período</label>
                </span>}
              </div>
            )}
            <div className="overflow-auto p-4">
              {!items ? <p className="text-sm text-gray-500">Calculando…</p> : items.length === 0 ? <p className="text-sm text-gray-500">No hay importes en este período.</p> : (
                <table className="tabla text-sm">
                  <thead><tr>{titulos.map((t) => <th key={t}>{t}</th>)}{v !== "detalle" && <th className="text-right">Cant.</th>}<th className="text-right">Importe</th></tr></thead>
                  {secciones.map(([m, del]) => (
                    <tbody key={m}>
                      {separar && <tr className="bg-marca-50 font-semibold text-marca-900"><td colSpan={titulos.length + (v !== "detalle" ? 1 : 0)} className="uppercase">{etiquetaMes(m)}</td><td className="text-right">{$(del.reduce((a, i) => a + i.importe, 0))}</td></tr>}
                      {/* FB-158: por cliente y camión → cada camión como título con su subtotal y debajo sus clientes */}
                      {v === "grupoCamion" && [...new Set(del.map((i) => i.camion))]
                        .map((c) => ({ c, filas: del.filter((i) => i.camion === c) }))
                        .sort((a, b) => b.filas.reduce((x, i) => x + i.importe, 0) - a.filas.reduce((x, i) => x + i.importe, 0))
                        .map(({ c, filas }) => [
                          <tr key={`c-${c}`} className="bg-gray-50 font-semibold"><td>{c}</td><td className="text-right">{filas.length}</td><td className="text-right">{$(filas.reduce((x, i) => x + i.importe, 0))}</td></tr>,
                          ...agrupar(filas, "grupo").map((f) => (
                            <tr key={`${c}-${f.clave}`}><td className="pl-6">{f.cols[0]}</td><td className="text-right">{f.cantidad}</td><td className={`whitespace-nowrap text-right ${f.importe < 0 ? "text-red-700" : ""}`}>{$(f.importe)}</td></tr>
                          )),
                        ])}
                      {v !== "grupoCamion" && agrupar(del, v).map((f) => (
                        <tr key={f.clave}>
                          {(v === "detalle" && camionId ? [f.cols[0], f.cols[2]] : f.cols).map((c, k) => <td key={k} className={k === 0 && v === "detalle" ? "whitespace-nowrap" : ""}>{c}</td>)}
                          {v !== "detalle" && <td className="text-right">{f.cantidad}</td>}
                          <td className={`whitespace-nowrap text-right ${f.importe < 0 ? "text-red-700" : ""}`}>{$(f.importe)}</td>
                        </tr>
                      ))}
                    </tbody>
                  ))}
                  <tfoot><tr className="border-t-2 font-semibold"><td colSpan={titulos.length + (v !== "detalle" ? 1 : 0)}>Total</td><td className="text-right">{$(total)}</td></tr></tfoot>
                </table>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
