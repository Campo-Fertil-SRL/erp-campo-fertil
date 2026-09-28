"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { ColumnaTV, FilaTV, Orden } from "@/lib/tabla";
import { comparar } from "@/lib/tabla";
import type { ConfigVista, VistaDTO } from "@/lib/vistas";
import { eliminarVistaAccion, guardarVistaAccion, preferidaAccion } from "@/app/(app)/vistas-acciones";

export interface DatosVistasCliente {
  pantalla: string; vistas: VistaDTO[]; activa: number | null; preferida: number | null; filtros: Record<string, string>; puedeCompartir: boolean;
}
interface Props {
  datos: DatosVistasCliente;
  columnas: ColumnaTV[];
  filas: FilaTV[];
  vacio?: React.ReactNode;
  /** Fila de totales (por clave de columna). */
  totales?: Record<string, React.ReactNode>;
  /** Texto bajo la tabla (ej. "se muestran las primeras 300"). */
  pie?: React.ReactNode;
}

type Config = { columnas: string[]; orden: Orden };
const claveLocal = (p: string) => `erp-columnas:${p}`;

/**
 * Tabla de listado configurable (FB-046): cada usuario elige qué columnas ver y en qué orden, ordena las filas tocando
 * el título, y guarda la combinación (con los filtros de la pantalla) como una vista con nombre. Los títulos quedan fijos.
 */
export function TablaVistas(p: Props) {
  // Al cambiar de vista se reinicia el estado
  return <Tabla key={`${p.datos.pantalla}:${p.datos.activa ?? "sistema"}`} {...p} />;
}

function Tabla({ datos, columnas, filas, vacio, totales, pie }: Props) {
  const router = useRouter();
  const ruta = usePathname();
  const [pendiente, iniciar] = useTransition();
  const porDefecto = useMemo<Config>(() => ({ columnas: columnas.filter((c) => !c.oculta || c.fija).map((c) => c.clave), orden: null }), [columnas]);
  const activa = datos.vistas.find((v) => v.id === datos.activa) ?? null;
  const limpiar = (c: Config): Config => {
    const validas = c.columnas.filter((k) => columnas.some((x) => x.clave === k));
    const fijas = columnas.filter((x) => x.fija && !validas.includes(x.clave)).map((x) => x.clave);
    return { columnas: [...fijas, ...validas], orden: c.orden && columnas.some((x) => x.clave === c.orden!.col) ? c.orden : null };
  };
  const [config, setConfig] = useState<Config>(() => (activa ? limpiar(activa.config) : porDefecto));
  const [panel, setPanel] = useState<"columnas" | "guardar" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const cargado = useRef(false);

  // Sin vista elegida: se recuerda en este navegador cómo la dejó el usuario (no reemplaza a las vistas guardadas)
  useEffect(() => {
    if (activa) return;
    try { const g = localStorage.getItem(claveLocal(datos.pantalla)); if (g) setConfig(limpiar(JSON.parse(g))); } catch { /* sin almacenamiento */ }
    cargado.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (activa || !cargado.current) return;
    try { localStorage.setItem(claveLocal(datos.pantalla), JSON.stringify(config)); } catch { /* sin almacenamiento */ }
  }, [config, activa, datos.pantalla]);

  const visibles = config.columnas.map((k) => columnas.find((c) => c.clave === k)!).filter(Boolean);
  const ordenadas = useMemo(() => {
    const o = config.orden;
    return o ? [...filas].sort((a, b) => comparar(a.celdas[o.col]?.o, b.celdas[o.col]?.o, o.dir)) : filas;
  }, [filas, config.orden]);
  const modificada = activa ? JSON.stringify(limpiar(activa.config)) !== JSON.stringify(config) : false;
  const puedeEditar = (v: VistaDTO) => v.propia || (v.compartida && datos.puedeCompartir);

  const tocarOrden = (col: string) => setConfig((c) => ({ ...c, orden: !c.orden || c.orden.col !== col ? { col, dir: "desc" } : c.orden.dir === "desc" ? { col, dir: "asc" } : null }));
  const alternar = (k: string) => setConfig((c) => ({ ...c, columnas: c.columnas.includes(k) ? c.columnas.filter((x) => x !== k) : [...c.columnas, k] }));
  const mover = (k: string, d: -1 | 1) => setConfig((c) => {
    const l = [...c.columnas]; const i = l.indexOf(k); const j = i + d;
    if (i < 0 || j < 0 || j >= l.length) return c;
    [l[i], l[j]] = [l[j], l[i]]; return { ...c, columnas: l };
  });
  const ir = (filtros: Record<string, string>, vista: number | "0") => router.push(`${ruta}?${new URLSearchParams({ ...filtros, vista: String(vista) })}`);
  const elegir = (valor: string) => {
    const v = datos.vistas.find((x) => String(x.id) === valor);
    if (v) ir(v.config.filtros, v.id); else { try { localStorage.removeItem(claveLocal(datos.pantalla)); } catch { /* */ } ir(datos.filtros, "0"); }
  };
  const correr = (f: () => Promise<{ ok: boolean; error?: string; id?: number }>, despues: (id?: number) => void, ok?: string) => iniciar(async () => {
    const r = await f();
    if (!r.ok) { setMsg(`Error: ${r.error}`); return; }
    setMsg(ok ?? null); setPanel(null); despues(r.id); router.refresh();
  });
  const configGuardar = (): ConfigVista => ({ ...config, filtros: datos.filtros });

  return (
    <div className="tarjeta overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-3 py-2 text-sm">
        <label className="flex items-center gap-1.5">
          <span className="text-gray-500">Vista</span>
          <select value={activa?.id ?? ""} onChange={(e) => elegir(e.target.value)} className="input !w-auto !py-1 text-sm" aria-label="Vista">
            <option value="">Predeterminada</option>
            {datos.vistas.map((v) => <option key={v.id} value={v.id}>{v.id === datos.preferida ? "★ " : ""}{v.nombre}{v.compartida ? " (compartida)" : ""}</option>)}
          </select>
        </label>
        {modificada && <span className="text-xs text-amber-700">modificada</span>}
        <button type="button" onClick={() => setPanel(panel === "columnas" ? null : "columnas")} className={`${panel === "columnas" ? "btn-primario" : "btn-secundario"} !py-1 text-sm`} aria-expanded={panel === "columnas"}>Columnas</button>
        <button type="button" onClick={() => setPanel(panel === "guardar" ? null : "guardar")} className={`${panel === "guardar" ? "btn-primario" : "btn-secundario"} !py-1 text-sm`}>Guardar vista</button>
        {activa && puedeEditar(activa) && modificada && (
          <button type="button" disabled={pendiente} className="btn-secundario !py-1 text-sm" onClick={() => correr(() => guardarVistaAccion({ id: activa.id, pantalla: datos.pantalla, nombre: activa.nombre, config: configGuardar(), compartida: activa.compartida, preferida: false }), () => ir(datos.filtros, activa.id), "Vista actualizada.")}>Actualizar «{activa.nombre}»</button>
        )}
        {activa && (
          <button type="button" disabled={pendiente} className="!py-1 text-sm text-marca-700 hover:underline" onClick={() => correr(() => preferidaAccion(datos.pantalla, datos.preferida === activa.id ? null : activa.id), () => {}, datos.preferida === activa.id ? "Ya no abre con esta vista." : "La pantalla va a abrir con esta vista.")}>
            {datos.preferida === activa.id ? "★ Abre con esta vista (quitar)" : "☆ Abrir siempre con esta vista"}
          </button>
        )}
        {activa && puedeEditar(activa) && (
          <button type="button" disabled={pendiente} className="ml-auto !py-1 text-sm text-red-700 hover:underline" onClick={() => { if (confirm(`¿Eliminar la vista «${activa.nombre}»?`)) correr(() => eliminarVistaAccion(activa.id), () => ir(datos.filtros, "0"), "Vista eliminada."); }}>Eliminar vista</button>
        )}
        {msg && <span className={`w-full text-xs ${msg.startsWith("Error") ? "text-red-700" : "text-green-700"}`} role="status">{msg}</span>}
      </div>

      {panel === "columnas" && (
        <div className="border-b border-gray-100 bg-gray-50 px-3 py-3 text-sm">
          <p className="mb-2 text-xs text-gray-500">Tildá las columnas a mostrar y ordenalas con las flechas. Las filas se ordenan tocando el título de la columna.</p>
          <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {[...visibles, ...columnas.filter((c) => !config.columnas.includes(c.clave))].map((c) => {
              const on = config.columnas.includes(c.clave);
              return (
                <li key={c.clave} className="flex items-center gap-2 rounded bg-white px-2 py-1 shadow-sm">
                  <input type="checkbox" checked={on} disabled={c.fija} onChange={() => alternar(c.clave)} className="h-4 w-4 accent-marca-600" id={`col-${c.clave}`} />
                  <label htmlFor={`col-${c.clave}`} className={`flex-1 ${on ? "" : "text-gray-500"}`}>{c.titulo}</label>
                  {on && <>
                    <button type="button" onClick={() => mover(c.clave, -1)} className="px-1 text-gray-500 hover:text-marca-700" aria-label={`Subir ${c.titulo}`}>↑</button>
                    <button type="button" onClick={() => mover(c.clave, 1)} className="px-1 text-gray-500 hover:text-marca-700" aria-label={`Bajar ${c.titulo}`}>↓</button>
                  </>}
                </li>
              );
            })}
          </ul>
          <div className="mt-2 flex gap-3 text-xs">
            <button type="button" className="text-marca-700 hover:underline" onClick={() => setConfig((c) => ({ ...c, columnas: [...c.columnas, ...columnas.filter((x) => !c.columnas.includes(x.clave)).map((x) => x.clave)] }))}>Mostrar todas</button>
            <button type="button" className="text-marca-700 hover:underline" onClick={() => setConfig(activa ? limpiar(activa.config) : porDefecto)}>Restablecer</button>
          </div>
        </div>
      )}

      {panel === "guardar" && (
        <form className="flex flex-wrap items-end gap-3 border-b border-gray-100 bg-gray-50 px-3 py-3 text-sm" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          correr(() => guardarVistaAccion({ pantalla: datos.pantalla, nombre: String(f.get("nombre") ?? ""), config: configGuardar(), compartida: f.get("compartida") === "on", preferida: f.get("preferida") === "on" }), (id) => id && ir(datos.filtros, id), "Vista guardada.");
        }}>
          <label className="block"><span className="etiqueta">Nombre de la vista</span><input name="nombre" required maxLength={60} placeholder="ej. Viajes sin facturar" className="input w-64" autoFocus /></label>
          <label className="flex items-center gap-1.5"><input type="checkbox" name="preferida" className="h-4 w-4 accent-marca-600" /> Abrir siempre con esta vista</label>
          {datos.puedeCompartir && <label className="flex items-center gap-1.5"><input type="checkbox" name="compartida" className="h-4 w-4 accent-marca-600" /> Compartir con todos los usuarios</label>}
          <button className="btn-primario !py-1.5" disabled={pendiente}>{pendiente ? "Guardando…" : "Guardar"}</button>
          <p className="w-full text-xs text-gray-500">Guarda las columnas, el orden y los filtros que estás usando ahora.</p>
        </form>
      )}

      {filas.length === 0 ? vacio : (
        <div className="max-h-[75vh] overflow-auto">
          <table className="tabla">
            <thead className="sticky top-0 z-10">
              <tr>
                {visibles.map((c) => {
                  const act = config.orden?.col === c.clave;
                  return (
                    <th key={c.clave} className={`!bg-marca-50 ${c.numerica ? "text-right" : ""}`} aria-sort={act ? (config.orden!.dir === "desc" ? "descending" : "ascending") : "none"}>
                      <button type="button" onClick={() => tocarOrden(c.clave)} title="Ordenar" className={`inline-flex items-center gap-1 uppercase hover:text-marca-800 ${act ? "text-marca-800" : ""}`}>
                        {c.titulo}<span aria-hidden className={act ? "" : "opacity-30"}>{act ? (config.orden!.dir === "desc" ? "▼" : "▲") : "↕"}</span>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {ordenadas.map((f) => (
                <tr key={f.id} className={f.clase}>
                  {visibles.map((c) => <td key={c.clave} className={`${c.numerica ? "whitespace-nowrap text-right tabular-nums" : ""} ${c.clase ?? ""}`}>{f.celdas[c.clave]?.v ?? "—"}</td>)}
                </tr>
              ))}
            </tbody>
            {totales && <tfoot className="sticky bottom-0 bg-white"><tr className="border-t-2 font-semibold">{visibles.map((c) => <td key={c.clave} className={c.numerica ? "whitespace-nowrap text-right tabular-nums" : ""}>{totales[c.clave] ?? ""}</td>)}</tr></tfoot>}
          </table>
        </div>
      )}
      {pie && <div className="border-t border-gray-100 px-3 py-2 text-xs text-gray-500">{pie}</div>}
    </div>
  );
}
