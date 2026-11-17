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
import { completarMermasAccion } from "./acciones";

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
  const [ingresos, cereales, productores] = await Promise.all([
    prisma.ingresoPlanta.findMany({ where, include: { producto: true, productor: true, silo: true, viaje: { select: { numero: true } } }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: 1000 }),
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
        {tienePermiso(u, "planta.crear") && <Link href="/planta/nuevo" className="btn-primario">+ Nuevo ingreso</Link>}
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
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Kpi titulo="Ingresos" valor={validos.length} detalle={`${aPlanta.length} a planta · ${validos.length - aPlanta.length} directo`} />
        <Kpi titulo="Kg con merma a planta" valor={num(suma((i) => (i.directo ? 0 : i.kgConMerma)))} detalle={`${num(suma((i) => (i.directo ? 0 : i.mermaKg)))} kg de merma`} />
        <Kpi titulo="Kg declarados" valor={num(suma((i) => i.kgDeclarado ?? 0))} detalle={`Medido sin merma: ${num(suma((i) => i.kgSinMerma))}`} />
        <Kpi titulo="Servicios (final)" valor={pesos(suma((i) => Number(i.totalServicios)))} detalle={`U$D ${num(suma((i) => Number(i.totalUsd)).toFixed(2))}`} />
      </div>
      <div className="tarjeta overflow-x-auto p-0">
        {ingresos.length === 0 ? <div className="p-4"><Vacio>No hay ingresos con esos filtros.</Vacio></div> : (
          <table className="tabla text-sm">
            <thead><tr><th>N°</th><th>Fecha</th><th>Cereal</th><th>Productor</th><th>De quién</th><th>CP / CTG</th><th>Silo</th><th className="text-right">Kg decl.</th><th className="text-right">Kg s/merma</th><th className="text-right">Merma</th><th className="text-right">Kg c/merma</th><th className="text-right">Hum. %</th><th className="text-right">Puntos</th><th className="text-right">Servicios</th><th>Estado</th></tr></thead>
            <tbody>
              {ingresos.map((i) => (
                <tr key={i.id} className={i.anulado ? "opacity-50 line-through" : ""}>
                  <td className="whitespace-nowrap"><Link className="text-marca-700 hover:underline" href={`/planta/${i.id}`}>{numeroIngreso(i.numero)}</Link></td>
                  <td className="whitespace-nowrap">{fecha(i.fecha)}</td>
                  <td>{i.producto.nombre}</td>
                  <td>{i.productor.razonSocial}</td>
                  <td><Insignia color={COLOR_OP[i.operacion]}>{OPERACIONES.find(([k]) => k === i.operacion)?.[1].split(" (")[0]}</Insignia>{i.directo && <span className="ml-1 text-xs text-gray-600">directo</span>}</td>
                  <td className="text-xs">{[i.cartaPorte, i.ctg].filter(Boolean).join(" · ") || "—"}{i.viaje && <div className="text-gray-500">V-{String(i.viaje.numero).padStart(5, "0")}</div>}</td>
                  <td>{i.silo?.nombre ?? "—"}</td>
                  <td className="text-right">{i.kgDeclarado != null ? num(i.kgDeclarado) : "—"}</td>
                  <td className="text-right">{num(i.kgSinMerma)}</td>
                  <td className="text-right">{num(i.mermaKg)}</td>
                  <td className="text-right font-medium">{num(i.kgConMerma)}</td>
                  <td className="text-right">{i.humedad ? num(i.humedad.toString()) : "—"}</td>
                  <td className="text-right">{i.puntos ? num(i.puntos.toString()) : "—"}</td>
                  <td className="text-right">{Number(i.totalServicios) ? pesos(i.totalServicios) : "—"}</td>
                  <td className="text-xs">{Number(i.totalUsd) ? nombreEstadoServicio(i.estadoServicios) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
