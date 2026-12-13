import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado, Insignia, Kpi, Vacio } from "@/components/ui";
import { fecha, num, pesos } from "@/lib/formato";
import { nombreEstadoServicio, OPERACIONES } from "@/lib/planta/calculos";
import { completarMermas, numeroIngreso } from "@/lib/planta/servicio";
import { cerrarIngresosAccion, completarMermasAccion } from "./acciones";
import { numeroViaje } from "@/lib/viajes/calculos";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

// FB-226: columnas del listado; las ocultas se agregan desde «Columnas» (se ordena por cualquiera y se guardan vistas)
const COLUMNAS: ColumnaTV[] = [
  { clave: "numero", titulo: "N°", fija: true }, { clave: "fecha", titulo: "Fecha" }, { clave: "cereal", titulo: "Cereal" }, { clave: "productor", titulo: "Productor" },
  { clave: "operacion", titulo: "De quién" }, { clave: "cp", titulo: "CP / CTG" }, { clave: "silo", titulo: "Silo" },
  { clave: "kgDeclarado", titulo: "Kg decl.", numerica: true }, { clave: "kgSinMerma", titulo: "Kg s/merma", numerica: true }, { clave: "merma", titulo: "Merma", numerica: true },
  { clave: "kgConMerma", titulo: "Kg c/merma", numerica: true }, { clave: "humedad", titulo: "Hum. %", numerica: true }, { clave: "puntos", titulo: "Puntos", numerica: true },
  { clave: "servicios", titulo: "Servicios", numerica: true }, { clave: "estado", titulo: "Estado" }, { clave: "cerrado", titulo: "Cerrado" },
  { clave: "romaneo", titulo: "Romaneo", oculta: true }, { clave: "fechaCp", titulo: "Fecha CP", oculta: true }, { clave: "localidad", titulo: "Localidad", oculta: true },
  { clave: "campo", titulo: "Campo", oculta: true }, { clave: "lote", titulo: "Lote", oculta: true }, { clave: "campania", titulo: "Campaña", oculta: true },
  { clave: "viaje", titulo: "Viaje", oculta: true }, { clave: "transporte", titulo: "Transporte / chofer", oculta: true }, { clave: "patente", titulo: "Patente", oculta: true },
  { clave: "directo", titulo: "Directo", oculta: true }, { clave: "kgConMermaDeclarado", titulo: "Kg c/merma decl.", numerica: true, oculta: true },
  { clave: "mermaDeclarada", titulo: "Merma decl.", numerica: true, oculta: true }, { clave: "humedadFinal", titulo: "Se dejó en %", numerica: true, oculta: true },
  { clave: "ph", titulo: "PH", numerica: true, oculta: true }, { clave: "factor", titulo: "Factor", numerica: true, oculta: true },
  { clave: "usdParitaria", titulo: "Paritaria U$D", numerica: true, oculta: true }, { clave: "usdSecado", titulo: "Secado U$D", numerica: true, oculta: true },
  { clave: "usdFumigacion", titulo: "Fumigación U$D", numerica: true, oculta: true }, { clave: "usdInhibidor", titulo: "Inhibidor U$D", numerica: true, oculta: true },
  { clave: "totalUsd", titulo: "Total U$D", numerica: true, oculta: true }, { clave: "tipoCambio", titulo: "Dólar", numerica: true, oculta: true },
  { clave: "factura", titulo: "Factura", oculta: true }, { clave: "observaciones", titulo: "Observaciones", oculta: true },
];

export const metadata = { title: "Planta · Ingresos" };
const COLOR_OP: Record<string, string> = { PROPIO: "green", ACOPIO: "blue", COMPRA: "amber", CANJE: "purple" };
const ini = () => new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10); // últimos 60 días

/** Ingresos de cereal a la planta (FB-160) con filtros y totales. */
export default async function IngresosPlanta({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("planta.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican; sin «Fecha», todas las fechas)
  const f = await prepararFiltros(u.id, "planta", await searchParams, {
    fecha: ["desde", "hasta"], cereal: ["cereal"], productor: ["productor"], operacion: ["operacion"], anulados: ["anulados"],
    campo: ["campo"], lote: ["lote"], campania: ["campania"], silo: ["silo"], directo: ["directo"],
  }, ["fecha", "cereal", "productor", "operacion", "anulados"]);
  const sp = f.sp;
  const vistas = await vistasPantalla(u, "planta", sp, "/planta"); // FB-226
  const puedeCerrar = tienePermiso(u, "planta.editar"); // FB-230
  const ve = (k: string) => f.elegidos.includes(k);
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(sp.desde ?? "") ? sp.desde! : ini();
  const hasta = /^\d{4}-\d{2}-\d{2}$/.test(sp.hasta ?? "") ? sp.hasta! : new Date().toISOString().slice(0, 10);
  const id = (k: string) => (sp[k] && Number.isInteger(Number(sp[k])) ? Number(sp[k]) : null);
  const where = {
    ...(ve("fecha") ? { fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) } } : {}),
    ...(id("cereal") ? { productoId: id("cereal")! } : {}), ...(id("productor") ? { productorId: id("productor")! } : {}),
    ...(sp.operacion ? { operacion: sp.operacion } : {}), ...(sp.anulados === "1" ? {} : { anulado: false }),
    ...(id("campo") ? { campoId: id("campo")! } : {}), ...(id("lote") ? { loteId: id("lote")! } : {}), ...(id("campania") ? { campaniaId: id("campania")! } : {}),
    ...(id("silo") ? { siloId: id("silo")! } : {}), ...(sp.directo === "si" || sp.directo === "no" ? { directo: sp.directo === "si" } : {}),
  };
  const op = <T extends { id: number }>(xs: T[], et: (x: T) => string) => xs.map((x) => ({ valor: String(x.id), etiqueta: et(x) }));
  const [campos, lotes, campanias, silos] = await Promise.all([
    ve("campo") ? prisma.campo.findMany({ where: { ingresosPlanta: { some: {} } }, orderBy: { nombre: "asc" } }) : [],
    ve("lote") ? prisma.lote.findMany({ where: { ingresosPlanta: { some: {} } }, orderBy: { nombre: "asc" }, include: { campo: { select: { nombre: true } } } }) : [],
    ve("campania") ? prisma.campania.findMany({ where: { ingresosPlanta: { some: {} } }, orderBy: { nombre: "desc" } }) : [],
    ve("silo") ? prisma.siloPlanta.findMany({ orderBy: { nombre: "asc" } }) : [],
  ]);
  const sel = (name: string, ops: { valor: string; etiqueta: string }[], ancho = "w-auto") => (
    <select name={name} defaultValue={sp[name] ?? ""} className={`input ${ancho}`}><option value="">Todos</option>{ops.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
  );
  // FB-228: viajes marcados «Ingreso en planta» que todavía no tienen su ingreso
  const sinIngresar = await prisma.viaje.findMany({
    where: { vaAPlanta: true, estado: { not: "CANCELADO" }, ingresoPlanta: null },
    include: { producto: { select: { nombre: true } }, origen: { select: { nombre: true } }, chofer: { select: { apellido: true, nombre: true } }, transportista: { select: { razonSocial: true } }, camion: { select: { patente: true, interno: true } } },
    orderBy: [{ fecha: "asc" }, { numero: "asc" }], take: 300,
  });
  const [ingresos, cereales, productores] = await Promise.all([
    prisma.ingresoPlanta.findMany({ where, include: { producto: true, productor: true, silo: true, viaje: { select: { numero: true } }, campo: { select: { nombre: true } }, lote: { select: { nombre: true } }, campania: { select: { nombre: true } } }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: 1000 }),
    prisma.productoCarga.findMany({ where: { activo: true, esCereal: true }, orderBy: { nombre: "asc" } }),
    prisma.cliente.findMany({ where: { ingresosPlanta: { some: {} } }, orderBy: { razonSocial: "asc" } }),
  ]);
  // FB-193: ingresos ya cargados con puntos de humedad y merma en 0
  const faltan = tienePermiso(u, "planta.editar") ? await completarMermas(u.id, false) : { cantidad: 0, kg: 0 };
  const validos = ingresos.filter((i) => !i.anulado);
  const suma = (f: (i: (typeof validos)[number]) => number) => validos.reduce((a, i) => a + f(i), 0);
  const aPlanta = validos.filter((i) => !i.directo);
  return (
    <>
      <Encabezado titulo="Planta · Ingresos" subtitulo="Cereal que entra a la planta (o va directo al cliente), con lo declarado, lo medido y los servicios">
        <Link href="/planta/egresos" className="btn-secundario">Egresos</Link>
        <Link href="/planta/stock" className="btn-secundario">Stock</Link>
        <Link href="/planta/servicios" className="btn-secundario">Servicios</Link>
        {tienePermiso(u, "planta.crear") && <><Link href="/planta/nuevo" className="btn-primario">+ Nuevo ingreso</Link><Link href="/planta/importar?tipo=ingreso" className="btn-secundario">Importar planilla</Link></>}
      </Encabezado>
      {sp.mermas && <div className="mb-3"><Aviso>Merma por humedad completada en {sp.mermas} ingreso(s).</Aviso></div>}
      {faltan.cantidad > 0 && (
        <form action={completarMermasAccion} className="tarjeta mb-4 flex flex-wrap items-center justify-between gap-2 border-amber-300 bg-amber-50 p-3 text-sm">
          <span>Hay <b>{faltan.cantidad}</b> ingreso(s) con puntos de humedad y la merma en 0. Calcularla (según las mermas de su cereal) los deja con <b>{num(faltan.kg)} kg</b> de merma en total.</span>
          <button className="btn-primario">Calcular mermas</button>
        </form>
      )}
      <div className="tarjeta mb-4 p-3">
        <BarraFiltros pantalla="planta" elegidos={f.elegidos} porDefecto={f.porDefecto} className="" filtros={[
          { clave: "fecha", etiqueta: "Fecha (desde / hasta)", nodo: <span className="flex gap-1"><input type="date" name="desde" defaultValue={desde} className="input w-auto" title="Desde" /><input type="date" name="hasta" defaultValue={hasta} className="input w-auto" title="Hasta" /></span> },
          { clave: "cereal", etiqueta: "Cereal", nodo: sel("cereal", op(cereales, (c) => c.nombre)) },
          { clave: "productor", etiqueta: "Productor", nodo: sel("productor", op(productores, (c) => c.razonSocial), "w-56") },
          { clave: "operacion", etiqueta: "De quién es", nodo: sel("operacion", OPERACIONES.map(([k, t]) => ({ valor: k, etiqueta: t.split(" (")[0] }))) },
          { clave: "campo", etiqueta: "Campo", nodo: sel("campo", op(campos, (c) => c.nombre)) },
          { clave: "lote", etiqueta: "Lote", nodo: sel("lote", op(lotes, (l) => `${l.campo.nombre} · ${l.nombre}`)) },
          { clave: "campania", etiqueta: "Campaña", nodo: sel("campania", op(campanias, (c) => c.nombre)) },
          { clave: "silo", etiqueta: "Silo", nodo: sel("silo", op(silos, (c) => c.nombre)) },
          { clave: "directo", etiqueta: "Directo", nodo: sel("directo", [{ valor: "si", etiqueta: "Solo directos" }, { valor: "no", etiqueta: "Solo a planta" }]) },
          { clave: "anulados", etiqueta: "Ver anulados", nodo: <label className="flex items-center gap-1 py-2 text-sm"><input type="checkbox" name="anulados" value="1" defaultChecked={sp.anulados === "1"} /> Ver anulados</label> },
        ]} />
      </div>
      {/* FB-228: viajes pendientes de ingresar */}
      {sinIngresar.length > 0 && (
        <details className="tarjeta mb-4 border-amber-300 bg-amber-50 p-3 text-sm">
          <summary className="cursor-pointer font-semibold text-amber-900">{sinIngresar.length} viaje(s) pendiente(s) de ingresar a planta <span className="font-normal text-amber-800">(marcados «Ingreso en planta» y todavía sin su ingreso) — ver</span></summary>
          <div className="mt-2 overflow-x-auto">
            <table className="tabla text-sm">
              <thead><tr><th>Fecha</th><th>Viaje</th><th>Cereal</th><th>Origen</th><th>Chofer / fletero</th><th>CTG / remito</th>{tienePermiso(u, "planta.crear") && <th></th>}</tr></thead>
              <tbody>
                {sinIngresar.map((x) => (
                  <tr key={x.id}>
                    <td className="whitespace-nowrap">{fecha(x.fecha)}</td>
                    <td className="whitespace-nowrap"><Link className="text-marca-700 hover:underline" href={`/viajes/${x.id}`}>{numeroViaje(x.numero)}</Link>{x.camion && <span className="block text-xs text-gray-500">{x.camion.patente ?? x.camion.interno}</span>}</td>
                    <td>{x.producto?.nombre ?? "—"}</td>
                    <td>{x.origen.nombre}</td>
                    <td>{x.chofer ? `${x.chofer.apellido}, ${x.chofer.nombre}` : x.transportista?.razonSocial ?? "—"}</td>
                    <td>{x.cartaPorte ?? "—"}</td>
                    {tienePermiso(u, "planta.crear") && <td><Link href={`/planta/nuevo?viaje=${x.id}`} className="btn-secundario !py-1 text-xs">Cargar ingreso</Link></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Kpi titulo="Ingresos" valor={validos.length} detalle={`${aPlanta.length} a planta · ${validos.length - aPlanta.length} directo`} />
        <Kpi titulo="Kg con merma a planta" valor={num(suma((i) => (i.directo ? 0 : i.kgConMerma)))} detalle={`${num(suma((i) => (i.directo ? 0 : i.mermaKg)))} kg de merma`} />
        <Kpi titulo="Kg declarados" valor={num(suma((i) => i.kgDeclarado ?? 0))} detalle={`Medido sin merma: ${num(suma((i) => i.kgSinMerma))}`} />
        <Kpi titulo="Servicios (final)" valor={pesos(suma((i) => Number(i.totalServicios)))} detalle={`U$D ${num(suma((i) => Number(i.totalUsd)).toFixed(2))}`} />
      </div>
      {sp.cerrados && <div className="mb-3"><Aviso>{sp.cerrados}</Aviso></div>}
      {/* FB-230: cerrar / reabrir los tildados */}
      {puedeCerrar && (
        <form id="cerrarIngresos" action={cerrarIngresosAccion} className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="volver" value={`/planta?${new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => !!e[1] && !["ok", "cerrados", "mermas"].includes(e[0])))}`} />
          <span className="text-gray-600">Tildá ingresos y</span>
          <button name="accion" value="cerrar" className="btn-primario !py-1">🔒 Cerrar los tildados</button>
          <button name="accion" value="reabrir" className="btn-secundario !py-1">Reabrir los tildados</button>
          <span className="text-xs text-gray-500">Un ingreso cerrado no se modifica ni se recalcula su merma.</span>
        </form>
      )}
      <TablaVistas
        datos={vistas}
        columnas={puedeCerrar ? [{ clave: "sel", titulo: "", fija: true }, ...COLUMNAS] : COLUMNAS}
        vacio={<Vacio>No hay ingresos con esos filtros.</Vacio>}
        totales={validos.length ? {
          // Fila de totales abajo de la tabla (sin los anulados)
          numero: `Total (${validos.length})`,
          kgDeclarado: num(suma((i) => i.kgDeclarado ?? 0)), kgSinMerma: num(suma((i) => i.kgSinMerma)), merma: num(suma((i) => i.mermaKg)), kgConMerma: num(suma((i) => i.kgConMerma)),
          kgConMermaDeclarado: num(suma((i) => i.kgConMermaDeclarado ?? 0)), mermaDeclarada: num(suma((i) => i.mermaDeclarada ?? 0)),
          servicios: pesos(suma((i) => Number(i.totalServicios))),
          usdParitaria: num(suma((i) => Number(i.usdParitaria)).toFixed(2)), usdSecado: num(suma((i) => Number(i.usdSecado)).toFixed(2)), usdFumigacion: num(suma((i) => Number(i.usdFumigacion)).toFixed(2)),
          usdInhibidor: num(suma((i) => Number(i.usdInhibidor)).toFixed(2)), totalUsd: num(suma((i) => Number(i.totalUsd)).toFixed(2)),
        } : undefined}
        filas={ingresos.map((i) => {
          const n = (x: { toString(): string } | null | undefined) => (x == null ? cel("—", null) : cel(num(x.toString()), Number(x.toString())));
          const usd = (x: { toString(): string }) => (Number(x) ? cel(num(Number(x).toFixed(2)), Number(x)) : cel("—", null));
          return {
            id: i.id, clase: i.anulado ? "opacity-50 line-through" : undefined,
            celdas: {
              sel: cel(i.anulado ? <span className="text-xs text-gray-400">—</span> : <input type="checkbox" name="ingreso" value={i.id} form="cerrarIngresos" className="h-4 w-4 accent-marca-600" aria-label={`Tildar ${numeroIngreso(i.numero)}`} />, null),
              cerrado: cel(i.cerrado ? <Insignia color="gray">🔒 Cerrado</Insignia> : "", i.cerrado ? 1 : 0),
              numero: cel(<Link className="whitespace-nowrap text-marca-700 hover:underline" href={`/planta/${i.id}`}>{numeroIngreso(i.numero)}</Link>, i.numero),
              fecha: cel(<span className="whitespace-nowrap">{fecha(i.fecha)}</span>, i.fecha),
              cereal: cel(i.producto.nombre), productor: cel(i.productor.razonSocial),
              operacion: cel(<><Insignia color={COLOR_OP[i.operacion]}>{OPERACIONES.find(([k]) => k === i.operacion)?.[1].split(" (")[0]}</Insignia>{i.directo && <span className="ml-1 text-xs text-gray-600">directo</span>}</>, i.operacion),
              cp: cel(<span className="text-xs">{[i.cartaPorte, i.ctg].filter(Boolean).join(" · ") || "—"}{i.viaje && <span className="block text-gray-500">V-{String(i.viaje.numero).padStart(5, "0")}</span>}</span>, [i.cartaPorte, i.ctg].filter(Boolean).join(" ") || null),
              silo: cel(i.silo?.nombre ?? "—", i.silo?.nombre ?? null),
              kgDeclarado: n(i.kgDeclarado), kgSinMerma: n(i.kgSinMerma), merma: n(i.mermaKg),
              kgConMerma: cel(<span className="font-medium">{num(i.kgConMerma)}</span>, i.kgConMerma),
              humedad: n(i.humedad), puntos: n(i.puntos),
              servicios: Number(i.totalServicios) ? cel(pesos(i.totalServicios), Number(i.totalServicios)) : cel("—", null),
              estado: cel(<span className="text-xs">{Number(i.totalUsd) ? nombreEstadoServicio(i.estadoServicios) : "—"}</span>, Number(i.totalUsd) ? nombreEstadoServicio(i.estadoServicios) : null),
              romaneo: cel(i.romaneo ?? "—", i.romaneo), fechaCp: i.fechaCartaPorte ? cel(fecha(i.fechaCartaPorte), i.fechaCartaPorte) : cel("—", null),
              localidad: cel(i.localidad ?? "—", i.localidad), campo: cel(i.campo?.nombre ?? i.campoTexto ?? "—", i.campo?.nombre ?? i.campoTexto),
              lote: cel(i.lote?.nombre ?? "—", i.lote?.nombre ?? null), campania: cel(i.campania?.nombre ?? "—", i.campania?.nombre ?? null),
              viaje: i.viaje ? cel(`V-${String(i.viaje.numero).padStart(5, "0")}`, i.viaje.numero) : cel("—", null),
              transporte: cel([i.transporte, i.chofer].filter(Boolean).join(" · ") || "—", [i.transporte, i.chofer].filter(Boolean).join(" ") || null), patente: cel(i.patente ?? "—", i.patente),
              directo: cel(i.directo ? "Sí" : "No"), kgConMermaDeclarado: n(i.kgConMermaDeclarado), mermaDeclarada: n(i.mermaDeclarada),
              humedadFinal: n(i.humedadFinal), ph: n(i.ph), factor: n(i.factor),
              usdParitaria: usd(i.usdParitaria), usdSecado: usd(i.usdSecado), usdFumigacion: usd(i.usdFumigacion), usdInhibidor: usd(i.usdInhibidor), totalUsd: usd(i.totalUsd),
              tipoCambio: n(i.tipoCambio), factura: cel(i.numeroFactura ?? "—", i.numeroFactura), observaciones: cel(i.observaciones ?? "", i.observaciones),
            },
          };
        })}
      />
    </>
  );
}
