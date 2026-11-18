import Link from "next/link";
import { tienePermiso } from "@/lib/auth";
import type { UsuarioSesion } from "@/lib/auth-core";
import { permisoDe } from "@/lib/entidades/catalogo";
import type { EntidadDef } from "@/lib/entidades/tipos";
import { faltantesFicha, listar, noAplicaFicha, opcionesRelaciones, whereListado } from "@/lib/entidades/servicio";
import { camposFiltrables, claveFiltro, esRango, whereFiltrosCampo } from "@/lib/entidades/filtros";
import { filtrosElegidos } from "@/lib/filtros";
import { BarraFiltros, type FiltroBarra } from "./BarraFiltros";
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
  // FB-206: filtros que elige cada usuario (estado, fechas y cualquier dato de la ficha)
  const pantallaFiltros = `entidad:${def.slug}`;
  const filtrables = camposFiltrables(def);
  const porDefecto = ["estado", ...(def.filtroFecha ? ["fecha"] : [])];
  const disponibles = [...porDefecto, ...filtrables.map(claveFiltro)];
  const elegidos = await filtrosElegidos(u.id, pantallaFiltros, disponibles, porDefecto);
  const spTxt = sp as Record<string, string | undefined>;
  const extra = whereFiltrosCampo(def, spTxt, elegidos);
  const conFecha = elegidos.includes("fecha");
  const filtroEstado = elegidos.includes("estado") ? estado : "todos";
  const { filas, total, pagina, paginas } = await listar(def, { q: sp.q, estado: filtroEstado, pagina: Number(sp.pagina) || 1, porPagina: 200, desde: conFecha ? sp.desde : undefined, hasta: conFecha ? sp.hasta : undefined, extra });
  // FB-152: con filtro de fechas en gastos de flota, la cantidad y el total de lo filtrado
  const totalGastos = def.slug === "gastos-flota" && (sp.desde || sp.hasta || sp.q)
    ? (await prisma.gastoFlota.aggregate({ where: whereListado(def, { q: sp.q, estado: filtroEstado, desde: conFecha ? sp.desde : undefined, hasta: conFecha ? sp.hasta : undefined, extra }) as never, _sum: { importe: true } }))._sum.importe : null;
  // FB-043: campos importados con el total del campo repetido en cada lote
  const superficiesRepetidas = def.slug === "campos" ? (await camposConSuperficieRepetida()).length : 0;
  // Fichas incompletas definidas en el catálogo (ej. clientes creados rápido desde un viaje)
  if (!avisos && def.completitud) {
    avisos = new Map();
    const na = await noAplicaFicha(def, filas.map((f) => f.id as number)); // FB-221
    for (const f of filas) { const x = faltantesFicha(def, f, na.get(f.id as number)); if (x.length) avisos.set(f.id as number, x); }
  }
  // Columnas: las del catálogo se ven de entrada; el resto de los datos de la ficha se pueden agregar desde «Columnas»
  const cols = [...def.columnas, ...def.campos.map((c) => c.nombre).filter((n) => !def.columnas.includes(n))].map((n) => ({ nombre: n, campo: def.campos.find((c) => c.nombre === n) }));
  const columnas: ColumnaTV[] = [
    ...cols.map((c, i) => ({ clave: c.nombre, titulo: c.campo?.etiqueta ?? c.nombre, fija: i === 0, oculta: !def.columnas.includes(c.nombre), numerica: ["decimal", "entero", "dinero", "porcentaje"].includes(c.campo?.tipo ?? "") && !c.campo?.relacion })),
    ...(avisos ? [{ clave: "_ficha", titulo: "Ficha" }] : []),
    { clave: "_estado", titulo: "Estado" },
  ];
  // Parámetros de los filtros por campo que están en uso (para el paginado y el CSV)
  const paramsCampos = Object.fromEntries(Object.entries(spTxt).filter((e): e is [string, string] => e[0].startsWith("f_") && !!e[1] && elegidos.includes(e[0].replace(/_[dh]$/, ""))));
  const qs = (mas: Record<string, string | number>) => {
    const p = new URLSearchParams({ ...fijos, ...(sp.q ? { q: sp.q } : {}), estado, ...(conFecha && sp.desde ? { desde: sp.desde } : {}), ...(conFecha && sp.hasta ? { hasta: sp.hasta } : {}), ...paramsCampos, ...Object.fromEntries(Object.entries(mas).map(([k, v]) => [k, String(v)])) });
    return `?${p}`;
  };
  const exportar = new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), estado: filtroEstado, ...(def.filtroFecha && conFecha && sp.desde ? { desde: sp.desde } : {}), ...(def.filtroFecha && conFecha && sp.hasta ? { hasta: sp.hasta } : {}), ...paramsCampos });

  // Controles de cada filtro (las listas de las relaciones solo se cargan si el filtro está a la vista)
  const relVisibles = filtrables.filter((c) => c.relacion && elegidos.includes(claveFiltro(c)));
  const opRel = relVisibles.length ? await opcionesRelaciones({ ...def, campos: relVisibles }) : {};
  const sel = (name: string, ops: { valor: string; etiqueta: string }[]) => (
    <select name={name} defaultValue={spTxt[name] ?? ""} className="input w-auto max-w-[14rem]"><option value="">Todos</option>{ops.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
  );
  const filtrosBarra: FiltroBarra[] = [
    { clave: "q", etiqueta: "Buscar", siempre: true, nodo: <input name="q" defaultValue={sp.q} placeholder="Buscar…" className="input max-w-xs" /> },
    { clave: "estado", etiqueta: "Activos / inactivos", nodo: (
      <select name="estado" defaultValue={estado} className="input w-auto">
        <option value="activos">Activos</option><option value="inactivos">Inactivos</option><option value="todos">Todos</option>
      </select>) },
    ...(def.filtroFecha ? [{ clave: "fecha", etiqueta: "Fecha (desde / hasta)", nodo: (
      <span className="flex gap-1"><input type="date" name="desde" defaultValue={sp.desde} className="input w-auto" title="Desde" /><input type="date" name="hasta" defaultValue={sp.hasta} className="input w-auto" title="Hasta" /></span>) }] : []),
    ...filtrables.map((c): FiltroBarra => {
      const k = claveFiltro(c);
      const nodo = c.relacion ? sel(k, opRel[c.nombre] ?? [])
        : c.tipo === "opcion" ? sel(k, c.opciones ?? [])
        : c.tipo === "booleano" ? sel(k, [{ valor: "si", etiqueta: "Sí" }, { valor: "no", etiqueta: "No" }])
        : esRango(c) ? (
          <span className="flex gap-1">
            <input type={c.tipo === "fecha" ? "date" : "text"} inputMode={c.tipo === "fecha" ? undefined : "decimal"} name={`${k}_d`} defaultValue={spTxt[`${k}_d`]} placeholder="desde" className="input w-32" />
            <input type={c.tipo === "fecha" ? "date" : "text"} inputMode={c.tipo === "fecha" ? undefined : "decimal"} name={`${k}_h`} defaultValue={spTxt[`${k}_h`]} placeholder="hasta" className="input w-32" />
          </span>)
        : <input name={k} defaultValue={spTxt[k]} placeholder="contiene…" className="input w-44" />;
      return { clave: k, etiqueta: c.etiqueta, nodo };
    }),
  ];
  const hayFiltros = !!(sp.q || (conFecha && (sp.desde || sp.hasta)) || Object.keys(paramsCampos).length);

  return (
    <>
      <Encabezado titulo={titulo ?? def.titulo} subtitulo={def.descripcion ?? `${total} ${total === 1 ? def.singular : def.titulo.toLowerCase()}`}>
        {acciones}
        {def.slug === "clientes" && tienePermiso(u, "clientes.editar") && <Link href="/clientes/unificar" className="btn-secundario">Unificar clientes</Link>}
        {def.slug === "lugares" && tienePermiso(u, "lugares.editar") && <Link href="/lugares/unificar" className="btn-secundario">Unificar repetidos</Link>}
        {def.slug === "gastos-flota" && <Link href="/categorias-gasto-flota" className="btn-secundario">Categorías</Link>}
        {def.slug === "categorias-gasto-flota" && <Link href="/gastos-flota" className="btn-secundario">Gastos de flota</Link>}
        {def.slug === "campos" && tienePermiso(u, "siembras.ver") && <Link href="/tablero-siembra" className="btn-secundario">Tablero de siembra</Link>}
        {def.slug === "lotes" && tienePermiso(u, "lotes.crear") && <Link href="/importar/lotes-sin-campania" className="btn-secundario">Importar lotes</Link>}
        {def.slug === "lotes" && tienePermiso(u, "lotes.crear") && <Link href="/importar/lotes" className="btn-secundario">Importar lotes por campaña</Link>}
        {def.slug === "lotes" && tienePermiso(u, "lotes.editar") && <Link href="/campos/lotes" className="btn-secundario">Pasar lotes a otro campo</Link>}
        {def.slug === "campos" && tienePermiso(u, "reportes.ver") && <Link href="/reportes/ocupacion-campos" className="btn-secundario">Ocupación de campos</Link>}
        {def.slug === "campos" && superficiesRepetidas > 0 && <Link href="/campos/superficies" className="btn-secundario !border-amber-400 !text-amber-800">Corregir superficies ({superficiesRepetidas})</Link>}
        {!sinBotonesBase && tienePermiso(u, permisoDe(def, "exportar")) && (
          <a href={`/api/exportar/${def.slug}?${exportar}`} className="btn-secundario">Exportar CSV</a>
        )}
        {!sinBotonesBase && !def.sinAlta && tienePermiso(u, permisoDe(def, "crear")) && (
          <>
            <Link href={`/importar/${def.slug}`} className="btn-secundario">Importar</Link>
            <Link href={`/${def.slug}/nuevo`} className="btn-primario">+ {def.genero === "f" ? "Nueva" : "Nuevo"} {def.singular}</Link>
          </>
        )}
      </Encabezado>
      {/* Mensaje de una acción que vuelve al listado (ej. «Se cargaron 12 gastos», FB-143) */}
      {sp.ok && sp.ok.includes(" ") && <div className="mb-3"><Aviso>{sp.ok.slice(0, 700)}</Aviso></div>}

      <BarraFiltros pantalla={pantallaFiltros} filtros={filtrosBarra} elegidos={elegidos} porDefecto={porDefecto}
        ocultos={<>{Object.entries(fijos).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}{sp.vista && <input type="hidden" name="vista" value={sp.vista} />}</>}
        limpiar={hayFiltros ? `${ruta ?? `/${def.slug}`}${Object.keys(fijos).length ? `?${new URLSearchParams(fijos)}` : ""}` : undefined} />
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
            ...(avisos ? [["_ficha", { o: avisos.get(f.id as number) ? 0 : 1, v: avisos.get(f.id as number) ? <span title={`Falta: ${avisos.get(f.id as number)!.join(", ")}`}><Insignia color="amber">Incompleta</Insignia><span className="block text-xs text-gray-500">Falta: {avisos.get(f.id as number)!.join(", ")}</span></span> : <Insignia color="green">Completa</Insignia> }] as [string, CeldaTV]] : []),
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
