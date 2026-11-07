import Link from "next/link";
import { tienePermiso } from "@/lib/auth";
import type { UsuarioSesion } from "@/lib/auth-core";
import { permisoDe } from "@/lib/entidades/catalogo";
import type { EntidadDef } from "@/lib/entidades/tipos";
import { faltantesFicha, listar, whereListado } from "@/lib/entidades/servicio";
import { prisma } from "@/lib/db";
import { pesos } from "@/lib/formato";
import { formatearCelda } from "@/lib/entidades/presentacion";
import { camposConSuperficieRepetida } from "@/lib/agro/superficies";
import { vistasPantalla } from "@/lib/vistas";
import type { CeldaTV, ColumnaTV } from "@/lib/tabla";
import { TablaVistas } from "@/components/TablaVistas";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";

export type FiltrosPagina = { q?: string; estado?: string; pagina?: string; vista?: string; ok?: string; desde?: string; hasta?: string };

/**
 * Listado genérico de un maestro (buscador, filtro de activos, paginado, exportar, importar y alta).
 * `fijos` son parámetros que se conservan en filtros y paginado (ej. la solapa de Flota).
 */
export async function ListadoEntidad({ def, u, sp, fijos = {}, titulo, avisos, acciones, hrefFila, sinBotonesBase, ruta }: {
  def: EntidadDef; u: UsuarioSesion; sp: FiltrosPagina; fijos?: Record<string, string>; titulo?: string;
  /** Avisos por registro (ej. ficha incompleta): se muestran en una columna, no bloquean nada. */
  avisos?: Map<number, string[]>;
  acciones?: React.ReactNode;
  /** Enlace de cada fila (por defecto /{slug}/{id}). */
  hrefFila?: (f: Record<string, unknown>) => string;
  /** Oculta Exportar/Importar/Nuevo genéricos (listados combinados que traen sus propios botones). */
  sinBotonesBase?: boolean;
  /** Dirección de la pantalla (para abrir la vista preferida); por defecto /{slug}. */
  ruta?: string;
}) {
  const estado = (["activos", "inactivos", "todos"].includes(sp.estado ?? "") ? sp.estado : "activos") as "activos" | "inactivos" | "todos";
  // Columnas y vistas guardadas (FB-046)
  const vistas = await vistasPantalla(u, `entidad:${def.slug}`, sp, ruta ?? `/${def.slug}`, fijos);
  const { filas, total, pagina, paginas } = await listar(def, { q: sp.q, estado, pagina: Number(sp.pagina) || 1, porPagina: 200, desde: sp.desde, hasta: sp.hasta });
  // FB-152: con filtro de fechas en gastos de flota, la cantidad y el total de lo filtrado
  const totalGastos = def.slug === "gastos-flota" && (sp.desde || sp.hasta || sp.q)
    ? (await prisma.gastoFlota.aggregate({ where: whereListado(def, { q: sp.q, estado, desde: sp.desde, hasta: sp.hasta }) as never, _sum: { importe: true } }))._sum.importe : null;
  // FB-043: campos importados con el total del campo repetido en cada lote
  const superficiesRepetidas = def.slug === "campos" ? (await camposConSuperficieRepetida()).length : 0;
  // Fichas incompletas definidas en el catálogo (ej. clientes creados rápido desde un viaje)
  if (!avisos && def.completitud) {
    avisos = new Map();
    for (const f of filas) { const x = faltantesFicha(def, f); if (x.length) avisos.set(f.id as number, x); }
  }
  // Columnas: las del catálogo se ven de entrada; el resto de los datos de la ficha se pueden agregar desde «Columnas»
  const cols = [...def.columnas, ...def.campos.map((c) => c.nombre).filter((n) => !def.columnas.includes(n))].map((n) => ({ nombre: n, campo: def.campos.find((c) => c.nombre === n) }));
  const columnas: ColumnaTV[] = [
    ...cols.map((c, i) => ({ clave: c.nombre, titulo: c.campo?.etiqueta ?? c.nombre, fija: i === 0, oculta: !def.columnas.includes(c.nombre), numerica: ["decimal", "entero", "dinero", "porcentaje"].includes(c.campo?.tipo ?? "") && !c.campo?.relacion })),
    ...(avisos ? [{ clave: "_ficha", titulo: "Ficha" }] : []),
    { clave: "_estado", titulo: "Estado" },
  ];
  const qs = (extra: Record<string, string | number>) => {
    const p = new URLSearchParams({ ...fijos, ...(sp.q ? { q: sp.q } : {}), estado, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, String(v)])) });
    return `?${p}`;
  };
  const exportar = new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), estado, ...(def.filtroFecha && sp.desde ? { desde: sp.desde } : {}), ...(def.filtroFecha && sp.hasta ? { hasta: sp.hasta } : {}) });

  return (
    <>
      <Encabezado titulo={titulo ?? def.titulo} subtitulo={def.descripcion ?? `${total} ${total === 1 ? def.singular : def.titulo.toLowerCase()}`}>
        {acciones}
        {def.slug === "clientes" && tienePermiso(u, "clientes.editar") && <Link href="/clientes/unificar" className="btn-secundario">Unificar clientes</Link>}
        {def.slug === "gastos-flota" && <Link href="/categorias-gasto-flota" className="btn-secundario">Categorías</Link>}
        {def.slug === "categorias-gasto-flota" && <Link href="/gastos-flota" className="btn-secundario">Gastos de flota</Link>}
        {def.slug === "campos" && tienePermiso(u, "siembras.ver") && <Link href="/tablero-siembra" className="btn-secundario">Tablero de siembra</Link>}
        {def.slug === "campos" && <Link href="/costos-campos" className="btn-secundario">Costos por campaña</Link>}
        {(def.slug === "campos" || def.slug === "lotes") && tienePermiso(u, "lotes.crear") && <Link href="/importar/lotes-sin-campania" className="btn-secundario">Importar lotes</Link>}
        {(def.slug === "campos" || def.slug === "lotes") && tienePermiso(u, "lotes.crear") && <Link href="/importar/lotes" className="btn-secundario">Importar lotes por campaña</Link>}
        {(def.slug === "campos" || def.slug === "lotes") && tienePermiso(u, "lotes.editar") && <Link href="/campos/lotes" className="btn-secundario">Pasar lotes a otro campo</Link>}
        {def.slug === "campos" && tienePermiso(u, "reportes.ver") && <Link href="/reportes/ocupacion-campos" className="btn-secundario">Ocupación de campos</Link>}
        {def.slug === "campos" && superficiesRepetidas > 0 && <Link href="/campos/superficies" className="btn-secundario !border-amber-400 !text-amber-800">Corregir superficies ({superficiesRepetidas})</Link>}
        {!sinBotonesBase && tienePermiso(u, permisoDe(def, "exportar")) && (
          <a href={`/api/exportar/${def.slug}?${exportar}`} className="btn-secundario">Exportar CSV</a>
        )}
        {!sinBotonesBase && tienePermiso(u, permisoDe(def, "crear")) && (
          <>
            <Link href={`/importar/${def.slug}`} className="btn-secundario">Importar</Link>
            <Link href={`/${def.slug}/nuevo`} className="btn-primario">+ {def.genero === "f" ? "Nueva" : "Nuevo"} {def.singular}</Link>
          </>
        )}
      </Encabezado>
      {/* Mensaje de una acción que vuelve al listado (ej. «Se cargaron 12 gastos», FB-143) */}
      {sp.ok && sp.ok.includes(" ") && <div className="mb-3"><Aviso>{sp.ok.slice(0, 200)}</Aviso></div>}

      <form className="mb-4 flex flex-wrap gap-2">
        {Object.entries(fijos).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        {sp.vista && <input type="hidden" name="vista" value={sp.vista} />}
        <input name="q" defaultValue={sp.q} placeholder="Buscar…" className="input max-w-xs" />
        <select name="estado" defaultValue={estado} className="input w-auto">
          <option value="activos">Activos</option>
          <option value="inactivos">Inactivos</option>
          <option value="todos">Todos</option>
        </select>
        {def.filtroFecha && (
          <>
            <label className="flex items-center gap-1 text-sm text-gray-600">Desde <input type="date" name="desde" defaultValue={sp.desde} className="input w-auto" /></label>
            <label className="flex items-center gap-1 text-sm text-gray-600">Hasta <input type="date" name="hasta" defaultValue={sp.hasta} className="input w-auto" /></label>
          </>
        )}
        <button className="btn-secundario">Filtrar</button>
        {def.filtroFecha && (sp.desde || sp.hasta || sp.q) && <a href={`/${def.slug}`} className="self-center text-sm text-marca-700 hover:underline">Limpiar filtros</a>}
      </form>
      {totalGastos !== null && <p className="-mt-2 mb-3 text-sm text-gray-700">{total} gasto(s) · total <b>{pesos(totalGastos)}</b></p>}

      <TablaVistas
        datos={vistas}
        columnas={columnas}
        filas={filas.map((f) => ({
          id: String(f.id), clase: f.activo === false ? "opacity-60" : undefined,
          celdas: Object.fromEntries([
            ...cols.map((c, i): [string, CeldaTV] => {
              const cel = formatearCelda(c.campo, f, c.nombre);
              const cont = cel.color ? <Insignia color={cel.color}>{cel.texto}</Insignia> : cel.texto;
              const bruto = f[c.nombre];
              const orden = c.campo?.relacion ? cel.texto : bruto instanceof Date ? bruto.getTime() : typeof bruto === "number" ? bruto : bruto != null && ["decimal", "entero", "dinero", "porcentaje"].includes(c.campo?.tipo ?? "") ? Number(String(bruto)) : cel.texto === "—" ? null : cel.texto;
              return [c.nombre, { v: i === 0 ? <Link href={hrefFila ? hrefFila(f) : `/${def.slug}/${f.id}`} className="font-medium text-marca-700 hover:underline">{cont}</Link> : cont, o: orden }];
            }),
            ...(avisos ? [["_ficha", { o: avisos.get(f.id as number) ? 0 : 1, v: avisos.get(f.id as number) ? <span title={`Falta: ${avisos.get(f.id as number)!.join(", ")}`}><Insignia color="amber">Incompleta</Insignia><span className="block text-[11px] text-gray-500">Falta: {avisos.get(f.id as number)!.join(", ")}</span></span> : <Insignia color="green">Completa</Insignia> }] as [string, CeldaTV]] : []),
            ["_estado", { o: f.activo === false ? 0 : 1, v: f.activo === false ? <Insignia>Inactivo</Insignia> : "" }] as [string, CeldaTV],
          ]),
        }))}
        vacio={<Vacio>No hay registros{sp.q ? " que coincidan con la búsqueda" : ""}.</Vacio>}
        pie={paginas > 1 ? `Se muestran ${filas.length} de ${total}: el orden por columna se aplica a esta página.` : undefined}
      />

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
