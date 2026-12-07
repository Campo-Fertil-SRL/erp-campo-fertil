import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { FILTROS_VIAJES, FILTROS_VIAJES_DEFECTO, whereViajes } from "@/lib/viajes/filtros";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ESTADOS_VIAJE, diferenciaToneladas, infoEstado, numeroViaje } from "@/lib/viajes/calculos";
import { tn, fecha, num, pesos } from "@/lib/formato";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";
import { anularViajesAccion } from "./acciones";
import { cartasPorteRepetidas, viajesRepetidos } from "@/lib/viajes/servicio";
import { cookies } from "next/headers";
import { nombreUnidad } from "@/lib/flota/choferCamion";
import { OcultarAnulados } from "./OcultarAnulados";

export const metadata = { title: "Viajes" };
// Columnas del listado (FB-046): las ocultas se agregan desde «Columnas»
const COLUMNAS: ColumnaTV[] = [
  { clave: "numero", titulo: "N°", fija: true }, { clave: "fecha", titulo: "Fecha" }, { clave: "cliente", titulo: "Cliente" },
  { clave: "recorrido", titulo: "Recorrido" }, { clave: "origen", titulo: "Origen", oculta: true }, { clave: "destino", titulo: "Destino", oculta: true },
  { clave: "producto", titulo: "Producto", oculta: true }, { clave: "equipo", titulo: "Equipo" }, { clave: "chofer", titulo: "Chofer / fletero" },
  { clave: "cartaPorte", titulo: "CTG / remito", oculta: true },
  { clave: "toneladas", titulo: "t origen", numerica: true }, { clave: "toneladasDestino", titulo: "t destino", numerica: true }, { clave: "diferencia", titulo: "Dif.", numerica: true },
  { clave: "importe", titulo: "Facturación neta", numerica: true }, { clave: "importeChofer", titulo: "Tarifa chofer", numerica: true, oculta: true },
  { clave: "comision", titulo: "Comisión estimada", numerica: true, oculta: true }, { clave: "fletero", titulo: "Importe fletero", numerica: true, oculta: true },
  { clave: "estado", titulo: "Estado" }, { clave: "retorno", titulo: "Retorno" },
  // FB-171: todos los datos del viaje se pueden agregar desde «Columnas»
  { clave: "unidad", titulo: "Unidad", oculta: true }, { clave: "camion", titulo: "Tractor", oculta: true }, { clave: "acoplado", titulo: "Acoplado", oculta: true },
  { clave: "kmCargados", titulo: "Km CTG/RTO", numerica: true, oculta: true }, { clave: "kmReales", titulo: "Km reales", numerica: true, oculta: true },
  { clave: "kmVacios", titulo: "Km vacíos", numerica: true, oculta: true }, { clave: "kmEstimados", titulo: "Km estimados", numerica: true, oculta: true },
  { clave: "kmRegreso", titulo: "Km regreso vacío", numerica: true, oculta: true },
  { clave: "toneladasAforo", titulo: "t aforo", numerica: true, oculta: true }, { clave: "toneladasNetas", titulo: "t netas", numerica: true, oculta: true },
  { clave: "tarifa", titulo: "Tarifa cliente", numerica: true, oculta: true }, { clave: "tarifaChofer", titulo: "Tarifa chofer ($/t o viaje)", numerica: true, oculta: true },
  { clave: "transportista", titulo: "Fletero", oculta: true }, { clave: "tipo", titulo: "Tipo (propio / tercero)", oculta: true },
  { clave: "movimientoInterno", titulo: "Movimiento interno", oculta: true }, { clave: "aforo", titulo: "Se afora", oculta: true },
  { clave: "vaAPlanta", titulo: "Ingreso en planta", oculta: true }, { clave: "retornoEstado", titulo: "Estado del retorno", oculta: true },
  { clave: "campo", titulo: "Campo", oculta: true }, { clave: "lote", titulo: "Lote", oculta: true },
  { clave: "facturado", titulo: "Facturado", oculta: true }, { clave: "liquidado", titulo: "Liquidado al chofer", oculta: true },
  { clave: "observaciones", titulo: "Observaciones", oculta: true },
];
const RETORNO: Record<string, string> = { PENDIENTE: "Pendiente", CONFIRMADO: "Con retorno", VACIO: "Vacío", SIN_RETORNO: "Sin retorno", NO_APLICA: "No aplica", ANULADO: "Retorno anulado" };
const POR_PAGINA = 200;

export default async function Viajes({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("viajes.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const f = await prepararFiltros(u.id, "viajes", await searchParams, FILTROS_VIAJES, FILTROS_VIAJES_DEFECTO);
  const sp = f.sp;
  const ve = (k: string) => f.elegidos.includes(k);
  const vistas = await vistasPantalla(u, "viajes", sp, "/viajes");
  const pagina = Math.max(1, Number(sp.pagina) || 1);
  // FB-171: «Ocultar anulados» (se recuerda en esta computadora)
  const sinAnulados = (await cookies()).get("viajes-sin-anulados")?.value === "1";
  const repetidas = await cartasPorteRepetidas(); // FB-312
  // FB-329: viajes con CTG / remito repetido: se marcan en el listado y el administrador puede ver solo esos
  const repes = repetidas.length ? await viajesRepetidos() : new Map<number, { tipo: string; numero: string; otros: { id: number; numero: number }[] }>();
  const esAdmin = u.rolCodigo === "ADMINISTRADOR";
  const soloRepetidos = esAdmin && sp.repetidos === "1";
  const base = whereViajes(sp, sinAnulados);
  const where = soloRepetidos ? { ...base, id: { in: [...repes.keys()] } } : base;
  const [viajes, total, unidades, choferes, clientes, totales] = await Promise.all([
    prisma.viaje.findMany({ where, include: { cliente: true, origen: true, destino: true, unidad: true, camion: true, acoplado: true, chofer: true, transportista: true, viajeIda: true, viajeRetorno: true, producto: true, campo: { select: { nombre: true } }, lote: { select: { nombre: true } } }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], skip: (pagina - 1) * POR_PAGINA, take: POR_PAGINA }),
    prisma.viaje.count({ where }),
    prisma.unidad.findMany({ orderBy: [{ activo: "desc" }, { nombre: "asc" }], include: { camion: { select: { patente: true, interno: true } }, acoplado: { select: { patente: true, interno: true } } } }),
    prisma.chofer.findMany({ orderBy: { apellido: "asc" } }),
    prisma.cliente.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" } }),
    prisma.viaje.aggregate({ where: { ...where, estado: where.estado ?? { not: "CANCELADO" } }, _sum: { importe: true, toneladas: true } }),
  ]);
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  // FB-206: listas de los filtros agregados (solo si están a la vista)
  const op = (valor: number, etiqueta: string) => ({ valor: String(valor), etiqueta });
  const extras = {
    productos: ve("producto") ? (await prisma.productoCarga.findMany({ orderBy: { nombre: "asc" }, select: { id: true, nombre: true } })).map((x) => op(x.id, x.nombre)) : [],
    lugares: ve("origen") || ve("destino") ? (await prisma.lugar.findMany({ orderBy: { nombre: "asc" }, select: { id: true, nombre: true } })).map((x) => op(x.id, x.nombre)) : [],
    fleteros: ve("fletero") ? (await prisma.proveedor.findMany({ where: { esFletero: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } })).map((x) => op(x.id, x.razonSocial)) : [],
  };
  const sel = (name: string, ops: { valor: string; etiqueta: string }[]) => (
    <select name={name} defaultValue={sp[name] ?? ""} className="input w-auto max-w-[14rem]"><option value="">Todos</option>{ops.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
  );
  const anular = tienePermiso(u, "viajes.anular");
  const qs = (p: number) => `?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([k, v]) => v && k !== "pagina" && k !== "ok" && k !== "vista")) as Record<string, string>, pagina: String(p) })}`;

  return (
    <>
      <Encabezado titulo="Viajes" subtitulo={`${total} viajes · ${num(totales._sum.toneladas ?? 0)} t · ${pesos(totales._sum.importe ?? 0)} facturación neta sin IVA (sin anulados)`}>
        {tienePermiso(u, "viajes.exportar") && <a className="btn-secundario" href={`/api/exportar-viajes${qs(1)}`}>Exportar CSV</a>}
        {tienePermiso(u, "viajes.crear") && <Link href="/importar/viajes" className="btn-secundario">Importar viajes</Link>}
        <Link href="/transporte/prioridad" className="btn-secundario">Estado y prioridad de carga</Link>
        <Link href="/viajes/turnos" className="btn-secundario">Turnos / cupos</Link>
        {tienePermiso(u, "viajes.crear") && <Link href="/viajes/nuevo" className="btn-primario">+ Nuevo viaje</Link>}
      </Encabezado>
      {sp.ok && <Aviso tipo={sp.ok.startsWith("Error") ? "error" : "ok"}>{sp.ok}</Aviso>}
      {repetidas.length > 0 && (
        <Aviso tipo="error"><b>CTG o remitos repetidos</b> (cargados antes del control): {repetidas.map((r) => `${r.tipo} ${r.clave} en ${r.viajes}`).join(" · ")}. Corregí el número en esos viajes o anulá el que sobra.
          {esAdmin && <span className="ml-2 inline-block">{soloRepetidos
            ? <Link href={`/viajes?${new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => !!e[1] && e[0] !== "repetidos" && e[0] !== "pagina")).toString()}`} className="btn-secundario !py-1 text-xs">Ver todos los viajes</Link>
            : <Link href={`/viajes?${new URLSearchParams([...Object.entries(sp).filter((e): e is [string, string] => !!e[1] && e[0] !== "pagina"), ["repetidos", "1"]]).toString()}`} className="btn-peligro !py-1 text-xs">Ver solo los repetidos ({repes.size})</Link>}</span>}
        </Aviso>
      )}
      <BarraFiltros pantalla="viajes" elegidos={f.elegidos} porDefecto={f.porDefecto}
        ocultos={sp.vista && <input type="hidden" name="vista" value={sp.vista} />}
        extra={<OcultarAnulados activo={sinAnulados} />}
        filtros={[
          { clave: "q", etiqueta: "Buscar", siempre: true, nodo: <input name="q" defaultValue={sp.q} placeholder="N° de viaje o CTG / remito" className="input w-56" /> },
          { clave: "estado", etiqueta: "Estado", nodo: (
            <select name="estado" defaultValue={sp.estado ?? ""} className="input w-auto">
              <option value="">Todos los estados</option>
              <option value="activos">En curso / pendientes</option>
              {ESTADOS_VIAJE.map((e) => <option key={e.codigo} value={e.codigo}>{e.nombre}</option>)}
            </select>) },
          { clave: "unidad", etiqueta: "Equipo", nodo: (
            <select name="unidad" defaultValue={sp.unidad ?? ""} className="input w-auto">
              <option value="">Todos los equipos</option>
              {/* FB-171: por dominios (tractor + acoplado) */}
              {unidades.map((c) => <option key={c.id} value={c.id}>{nombreUnidad(c.camion, c.acoplado)}{c.activo ? "" : " (inactivo)"}</option>)}
            </select>) },
          { clave: "chofer", etiqueta: "Chofer", nodo: (
            <select name="chofer" defaultValue={sp.chofer ?? ""} className="input w-auto">
              <option value="">Todos los choferes</option>
              {choferes.map((c) => <option key={c.id} value={c.id}>{c.apellido}, {c.nombre}</option>)}
            </select>) },
          { clave: "cliente", etiqueta: "Cliente", nodo: (
            <select name="cliente" defaultValue={sp.cliente ?? ""} className="input w-auto">
              <option value="">Todos los clientes</option>
              {clientes.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}
            </select>) },
          { clave: "fecha", etiqueta: "Fecha (desde / hasta)", nodo: (
            <span className="flex gap-1"><input type="date" name="desde" defaultValue={sp.desde} className="input w-auto" title="Desde" /><input type="date" name="hasta" defaultValue={sp.hasta} className="input w-auto" title="Hasta" /></span>) },
          { clave: "producto", etiqueta: "Producto", nodo: sel("producto", extras.productos) },
          { clave: "origen", etiqueta: "Origen", nodo: sel("origen", extras.lugares) },
          { clave: "destino", etiqueta: "Destino", nodo: sel("destino", extras.lugares) },
          { clave: "fletero", etiqueta: "Fletero", nodo: sel("fletero", extras.fleteros) },
          { clave: "tipo", etiqueta: "Propio / tercero", nodo: sel("tipo", [{ valor: "PROPIO", etiqueta: "Equipo propio" }, { valor: "CONTRATADO", etiqueta: "Equipo de tercero" }]) },
          { clave: "planta", etiqueta: "Ingreso en planta", nodo: sel("planta", [{ valor: "si", etiqueta: "Sí" }, { valor: "no", etiqueta: "No" }]) },
        ]} />
      {/* Anular los viajes tildados (FB-121) */}
      {anular && (
        <form id="anularViajes" action={anularViajesAccion} className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="volver" value={`/viajes${qs(pagina)}`} />
          <span className="text-gray-600">Para anular viajes, tildalos y</span>
          <input name="motivo" placeholder="Motivo (ej. importados dos veces)" className="input !py-1 w-64" required />
          <button className="btn-peligro !py-1">Anular los tildados</button>
        </form>
      )}
      <TablaVistas
        datos={vistas}
        columnas={anular ? [{ clave: "sel", titulo: "", fija: true }, ...COLUMNAS] : COLUMNAS}
        vacio={<Vacio>No hay viajes con estos filtros.</Vacio>}
        pie={paginas > 1 ? `Se muestran ${viajes.length} de ${total}: el orden por columna se aplica a esta página.` : undefined}
        filas={viajes.map((v) => {
          const e = infoEstado(v.estado);
          const dif = diferenciaToneladas(v.toneladas, v.toneladasDestino);
          const equipo = v.tipoTransporte === "CONTRATADO" ? (v.fleteroDominio ? `Tercero · ${v.fleteroDominio}` : "Tercero") : v.unidad?.nombre ?? v.camion?.patente ?? v.camion?.interno ?? null;
          const chofer = v.tipoTransporte === "CONTRATADO" ? [v.transportista?.razonSocial, v.fleteroChofer].filter(Boolean).join(" · ") || null : v.chofer ? `${v.chofer.apellido}, ${v.chofer.nombre}` : null;
          return {
            id: v.id, clase: v.estado === "CANCELADO" ? "opacity-60" : undefined,
            celdas: {
              sel: cel(v.estado !== "CANCELADO" && !v.liquidacionId && !v.facturaId ? <input type="checkbox" name="viaje" value={v.id} form="anularViajes" className="h-4 w-4 accent-marca-600" aria-label={`Tildar ${numeroViaje(v.numero)}`} /> : <span className="text-xs text-gray-400" title={v.estado === "CANCELADO" ? "Ya está anulado" : "Liquidado o facturado: no se puede anular"}>—</span>, null),
              numero: cel(<span className="whitespace-nowrap font-medium"><Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{numeroViaje(v.numero)}</Link>{v.cartaPorte && <span className="block text-xs font-normal text-gray-500">CTG/remito {v.cartaPorte}</span>}{v.aCompletar && <span className="block"><Insignia color="amber">A completar</Insignia></span>}{repes.has(v.id) && <span className="block" title={`También en ${repes.get(v.id)!.otros.map((o) => numeroViaje(o.numero)).join(", ")}`}><Insignia color="red">{repes.get(v.id)!.tipo === "CTG" ? "CTG repetida" : "Remito repetido"}</Insignia></span>}</span>, v.numero),
              fecha: cel(<span className="whitespace-nowrap">{fecha(v.fecha)}</span>, v.fecha),
              cliente: cel(<>{v.aCompletar ? <span className="text-amber-700">A completar</span> : v.cliente.razonSocial}</>, v.cliente.razonSocial),
              recorrido: cel(`${v.origen.nombre} → ${v.destino.nombre}`),
              origen: cel(v.origen.nombre), destino: cel(v.destino.nombre),
              producto: cel(v.producto?.nombre ?? "—", v.producto?.nombre ?? null),
              equipo: cel(<span className="whitespace-nowrap">{v.tipoTransporte === "CONTRATADO" ? <span className="text-gray-500">Tercero</span> : v.unidad ? <>{v.unidad.nombre}<div className="text-xs text-gray-500">{v.camion?.patente ?? v.camion?.interno}{v.acoplado ? ` + ${v.acoplado.patente ?? v.acoplado.interno}` : ""}</div></> : v.camion?.patente ?? v.camion?.interno ?? "—"}</span>, equipo),
              chofer: cel(chofer ?? "—", chofer),
              cartaPorte: cel(v.cartaPorte ?? "—", v.cartaPorte),
              toneladas: cel(tn(v.toneladas), v.toneladas),
              toneladasDestino: cel(tn(v.toneladasDestino), v.toneladasDestino),
              diferencia: cel(<span className={dif && dif.diferencia.isNegative() ? "text-red-700" : ""}>{dif ? tn(dif.diferencia.toString()) : "—"}</span>, dif ? Number(dif.diferencia) : null),
              importe: cel(pesos(v.importe), v.importe),
              importeChofer: cel(pesos(v.importeChofer), v.importeChofer),
              comision: cel(pesos(v.comisionImporte), v.comisionImporte),
              fletero: cel(pesos(v.fleteroImporte), v.fleteroImporte),
              estado: cel(<Insignia color={e.color}>{e.nombre}</Insignia>, e.nombre),
              unidad: cel(v.unidad?.nombre ?? "—", v.unidad?.nombre ?? null),
              camion: cel(v.camion?.patente ?? v.camion?.interno ?? v.fleteroDominio ?? "—", v.camion?.patente ?? v.fleteroDominio ?? null),
              acoplado: cel(v.acoplado?.patente ?? v.acoplado?.interno ?? v.fleteroAcoplado ?? "—", v.acoplado?.patente ?? v.fleteroAcoplado ?? null),
              kmCargados: cel(v.kmCargados != null ? num(v.kmCargados) : "—", v.kmCargados), kmReales: cel(v.kmReales != null ? num(v.kmReales) : "—", v.kmReales),
              kmVacios: cel(v.kmVacios != null ? num(v.kmVacios) : "—", v.kmVacios), kmEstimados: cel(v.kmEstimados != null ? num(v.kmEstimados) : "—", v.kmEstimados),
              kmRegreso: cel(v.kmVaciosRegreso != null ? num(v.kmVaciosRegreso) : "—", v.kmVaciosRegreso),
              toneladasAforo: cel(tn(v.toneladasAforo), v.toneladasAforo), toneladasNetas: cel(tn(v.toneladasNetas), v.toneladasNetas),
              tarifa: cel(v.tarifaValor ? `${pesos(v.tarifaValor)}${v.tarifaModalidad === "POR_VIAJE" ? " /viaje" : " /t"}` : "—", v.tarifaValor),
              tarifaChofer: cel(v.tarifaChoferValor ? `${pesos(v.tarifaChoferValor)}${v.tarifaChoferModalidad === "POR_VIAJE" ? " /viaje" : " /t"}` : "—", v.tarifaChoferValor),
              transportista: cel(v.transportista?.razonSocial ?? "—", v.transportista?.razonSocial ?? null),
              tipo: cel(v.tipoTransporte === "CONTRATADO" ? "Tercero" : "Propio"),
              movimientoInterno: cel(v.movimientoInterno ? "Sí" : "No"), aforo: cel(v.aforo ? "Sí" : "No"), vaAPlanta: cel(v.vaAPlanta ? "Sí" : "No"),
              retornoEstado: cel(RETORNO[v.retornoEstado] ?? v.retornoEstado),
              campo: cel(v.campo?.nombre ?? "—", v.campo?.nombre ?? null), lote: cel(v.lote?.nombre ?? "—", v.lote?.nombre ?? null),
              facturado: cel(v.facturaId ? "Sí" : "No"), liquidado: cel(v.liquidacionId ? "Sí" : "No"),
              observaciones: cel(v.observaciones ?? "—", v.observaciones),
              retorno: cel(<span className="whitespace-nowrap text-xs">
                {v.viajeIda && <Link className="text-marca-700 hover:underline" href={`/viajes/${v.viajeIda.id}`}>↩ retorno de {numeroViaje(v.viajeIda.numero)}</Link>}
                {v.viajeRetorno && <Link className="text-marca-700 hover:underline" href={`/viajes/${v.viajeRetorno.id}`}>↪ vuelta {numeroViaje(v.viajeRetorno.numero)}</Link>}
                {!v.viajeIda && !v.viajeRetorno && v.retornoEstado === "PENDIENTE" && <Insignia color="amber">Sin retorno</Insignia>}
              </span>, v.viajeIda ? "retorno" : v.viajeRetorno ? "vuelta" : v.retornoEstado),
            },
          };
        })}
      />
      {paginas > 1 && (
        <div className="mt-3 flex items-center justify-end gap-2 text-sm">
          {pagina > 1 && <Link className="btn-secundario" href={qs(pagina - 1)}>← Anterior</Link>}
          <span className="text-gray-500">Página {pagina} de {paginas}</span>
          {pagina < paginas && <Link className="btn-secundario" href={qs(pagina + 1)}>Siguiente →</Link>}
        </div>
      )}
    </>
  );
}
