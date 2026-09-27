import Link from "next/link";
import { tienePermiso } from "@/lib/auth";
import type { UsuarioSesion } from "@/lib/auth-core";
import { permisoDe } from "@/lib/entidades/catalogo";
import type { EntidadDef } from "@/lib/entidades/tipos";
import { faltantesFicha, listar } from "@/lib/entidades/servicio";
import { formatearCelda } from "@/lib/entidades/presentacion";
import { Encabezado, Insignia, Vacio } from "@/components/ui";

export type FiltrosPagina = { q?: string; estado?: string; pagina?: string };

/**
 * Listado genérico de un maestro (buscador, filtro de activos, paginado, exportar, importar y alta).
 * `fijos` son parámetros que se conservan en filtros y paginado (ej. la solapa de Flota).
 */
export async function ListadoEntidad({ def, u, sp, fijos = {}, titulo, avisos, acciones, hrefFila, sinBotonesBase }: {
  def: EntidadDef; u: UsuarioSesion; sp: FiltrosPagina; fijos?: Record<string, string>; titulo?: string;
  /** Avisos por registro (ej. ficha incompleta): se muestran en una columna, no bloquean nada. */
  avisos?: Map<number, string[]>;
  acciones?: React.ReactNode;
  /** Enlace de cada fila (por defecto /{slug}/{id}). */
  hrefFila?: (f: Record<string, unknown>) => string;
  /** Oculta Exportar/Importar/Nuevo genéricos (listados combinados que traen sus propios botones). */
  sinBotonesBase?: boolean;
}) {
  const estado = (["activos", "inactivos", "todos"].includes(sp.estado ?? "") ? sp.estado : "activos") as "activos" | "inactivos" | "todos";
  const { filas, total, pagina, paginas } = await listar(def, { q: sp.q, estado, pagina: Number(sp.pagina) || 1 });
  // Fichas incompletas definidas en el catálogo (ej. clientes creados rápido desde un viaje)
  if (!avisos && def.completitud) {
    avisos = new Map();
    for (const f of filas) { const x = faltantesFicha(def, f); if (x.length) avisos.set(f.id as number, x); }
  }
  const cols = def.columnas.map((n) => ({ nombre: n, campo: def.campos.find((c) => c.nombre === n) }));
  const qs = (extra: Record<string, string | number>) => {
    const p = new URLSearchParams({ ...fijos, ...(sp.q ? { q: sp.q } : {}), estado, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, String(v)])) });
    return `?${p}`;
  };
  const exportar = new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), estado });

  return (
    <>
      <Encabezado titulo={titulo ?? def.titulo} subtitulo={def.descripcion ?? `${total} ${total === 1 ? def.singular : def.titulo.toLowerCase()}`}>
        {acciones}
        {def.slug === "campos" && tienePermiso(u, "reportes.ver") && <Link href="/reportes/ocupacion-campos" className="btn-secundario">Ocupación de campos</Link>}
        {!sinBotonesBase && tienePermiso(u, permisoDe(def, "exportar")) && (
          <a href={`/api/exportar/${def.slug}?${exportar}`} className="btn-secundario">Exportar CSV</a>
        )}
        {!sinBotonesBase && tienePermiso(u, permisoDe(def, "crear")) && (
          <>
            <Link href={`/importar/${def.slug}`} className="btn-secundario">Importar</Link>
            <Link href={`/${def.slug}/nuevo`} className="btn-primario">+ Nuevo {def.singular}</Link>
          </>
        )}
      </Encabezado>

      <form className="mb-4 flex flex-wrap gap-2">
        {Object.entries(fijos).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <input name="q" defaultValue={sp.q} placeholder="Buscar…" className="input max-w-xs" />
        <select name="estado" defaultValue={estado} className="input w-auto">
          <option value="activos">Activos</option>
          <option value="inactivos">Inactivos</option>
          <option value="todos">Todos</option>
        </select>
        <button className="btn-secundario">Filtrar</button>
      </form>

      <div className="tarjeta overflow-x-auto">
        {filas.length === 0 ? (
          <Vacio>No hay registros{sp.q ? " que coincidan con la búsqueda" : ""}.</Vacio>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                {cols.map((c) => <th key={c.nombre}>{c.campo?.etiqueta ?? c.nombre}</th>)}
                {avisos && <th>Ficha</th>}
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={String(f.id)} className={f.activo === false ? "opacity-60" : ""}>
                  {cols.map((c, i) => {
                    const cel = formatearCelda(c.campo, f, c.nombre);
                    const cont = cel.color ? <Insignia color={cel.color}>{cel.texto}</Insignia> : cel.texto;
                    return (
                      <td key={c.nombre} className={i === 0 ? "font-medium" : ""}>
                        {i === 0 ? <Link href={hrefFila ? hrefFila(f) : `/${def.slug}/${f.id}`} className="text-marca-700 hover:underline">{cont}</Link> : cont}
                      </td>
                    );
                  })}
                  {avisos && (
                    <td>{avisos.get(f.id as number) ? <span title={`Falta: ${avisos.get(f.id as number)!.join(", ")}`}><Insignia color="amber">Incompleta</Insignia><span className="block text-[11px] text-gray-500">Falta: {avisos.get(f.id as number)!.join(", ")}</span></span> : <Insignia color="green">Completa</Insignia>}</td>
                  )}
                  <td className="text-right">{f.activo === false && <Insignia>Inactivo</Insignia>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {paginas > 1 && (
        <div className="mt-3 flex items-center justify-end gap-2 text-sm">
          {pagina > 1 && <Link className="btn-secundario" href={qs({ pagina: pagina - 1 })}>← Anterior</Link>}
          <span className="text-gray-500">Página {pagina} de {paginas}</span>
          {pagina < paginas && <Link className="btn-secundario" href={qs({ pagina: pagina + 1 })}>Siguiente →</Link>}
        </div>
      )}
    </>
  );
}
