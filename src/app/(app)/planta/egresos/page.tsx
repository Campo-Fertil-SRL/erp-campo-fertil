import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Encabezado, Kpi, Vacio } from "@/components/ui";
import { fecha, num, pesos } from "@/lib/formato";
import { numeroEgreso } from "@/lib/planta/egresos";
import { asignarEntregas } from "@/lib/planta/contratos";
import { TablaVistas } from "@/components/TablaVistas";
import { desaplicarEgresosAccion } from "./acciones";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

// FB-257: columnas del listado (se tildan renglones para sumarlos; columnas, orden y vistas como en Ingresos)
const COLUMNAS: ColumnaTV[] = [
  { clave: "numero", titulo: "N°", fija: true }, { clave: "fecha", titulo: "Fecha" }, { clave: "cereal", titulo: "Cereal" }, { clave: "titular", titulo: "De quién" },
  { clave: "cp", titulo: "CP / CTG" }, { clave: "silo", titulo: "Silo(s)" }, { clave: "transporte", titulo: "Transporte / chofer" }, { clave: "destino", titulo: "Destino" },
  { clave: "comprador", titulo: "Se entrega a", oculta: true }, { clave: "contrato", titulo: "Contrato de venta" },
  { clave: "kgNetos", titulo: "Kg netos", numerica: true }, { clave: "kgDescargados", titulo: "Desc. destino", numerica: true }, { clave: "kgAplicados", titulo: "Aplicados", numerica: true },
  { clave: "flete", titulo: "Flete", numerica: true }, { clave: "factura", titulo: "Factura" },
  { clave: "romaneo", titulo: "Romaneo", oculta: true }, { clave: "patente", titulo: "Patente", oculta: true }, { clave: "kgDeclarados", titulo: "Kg declarados", numerica: true, oculta: true },
  { clave: "humedad", titulo: "Humedad %", numerica: true, oculta: true }, { clave: "observaciones", titulo: "Observaciones", oculta: true },
];

export const metadata = { title: "Planta · Egresos" };
const ini = () => new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10); // últimos 60 días

/** Egresos de cereal de la planta (FB-184) con filtros y totales. */
export default async function EgresosPlanta({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("planta.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican; sin «Fecha», todas las fechas)
  const f = await prepararFiltros(u.id, "planta-egresos", await searchParams, {
    fecha: ["desde", "hasta"], cereal: ["cereal"], titular: ["titular"], anulados: ["anulados"],
    destino: ["destino"], transporte: ["transporte"], contrato: ["contrato"], directo: ["directo"], sinDescarga: ["sinDescarga"],
  }, ["fecha", "cereal", "titular", "anulados"]);
  const sp = f.sp;
  const vistas = await vistasPantalla(u, "planta-egresos", sp, "/planta/egresos"); // FB-257
  const ve = (k: string) => f.elegidos.includes(k);
  const contiene = (k: string) => (sp[k]?.trim() ? { contains: sp[k]!.trim(), mode: "insensitive" as const } : undefined);
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(sp.desde ?? "") ? sp.desde! : ini();
  const hasta = /^\d{4}-\d{2}-\d{2}$/.test(sp.hasta ?? "") ? sp.hasta! : new Date().toISOString().slice(0, 10);
  const where = {
    ...(ve("fecha") ? { fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) } } : {}),
    ...(contiene("destino") ? { destino: contiene("destino") } : {}), ...(contiene("transporte") ? { transporte: contiene("transporte") } : {}),
    ...(contiene("contrato") ? { contrato: contiene("contrato") } : {}),
    ...(sp.directo === "si" || sp.directo === "no" ? { directo: sp.directo === "si" } : {}),
    ...(sp.sinDescarga === "1" ? { kgDescargados: null } : {}),
    ...(sp.cereal && /^\d+$/.test(sp.cereal) ? { productoId: Number(sp.cereal) } : {}), ...(sp.titular && /^\d+$/.test(sp.titular) ? { titularId: Number(sp.titular) } : {}),
    ...(sp.anulados === "1" ? {} : { anulado: false }),
  };
  const [egresos, cereales, titulares, asig, contratos] = await Promise.all([
    prisma.egresoPlanta.findMany({ where, include: { producto: true, titular: true, comprador: { select: { razonSocial: true } }, silos: { include: { silo: true } } }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: 1000 }),
    prisma.productoCarga.findMany({ where: { activo: true, esCereal: true }, orderBy: { nombre: "asc" } }),
    prisma.cliente.findMany({ where: { egresosPlanta: { some: {} } }, orderBy: { razonSocial: "asc" } }),
    asignarEntregas(), // FB-232: a qué contrato de venta se aplicó cada egreso propio
    prisma.contratoCereal.findMany({ where: { anulado: false }, select: { id: true, numero: true } }),
  ]);
  const nroContrato = new Map(contratos.map((c) => [c.id, c.numero]));
  const validos = egresos.filter((e) => !e.anulado);
  const suma = (f: (e: (typeof validos)[number]) => number) => validos.reduce((a, e) => a + f(e), 0);
  return (
    <>
      <Encabezado titulo="Planta · Egresos" subtitulo="Cereal que sale de la planta: de quién es, de qué silo, lo descargado en destino y el flete">
        <Link href="/planta/stock" className="btn-secundario">Stock</Link>
        {tienePermiso(u, "planta.crear") && <><Link href="/planta/egresos/nuevo" className="btn-primario">+ Nuevo egreso</Link><Link href="/planta/importar?tipo=egreso" className="btn-secundario">Importar planilla</Link></>}
      </Encabezado>
      <div className="tarjeta mb-4 p-3">
        <BarraFiltros pantalla="planta-egresos" elegidos={f.elegidos} porDefecto={f.porDefecto} className="" filtros={[
          { clave: "fecha", etiqueta: "Fecha (desde / hasta)", nodo: <span className="flex gap-1"><input type="date" name="desde" defaultValue={desde} className="input w-auto" title="Desde" /><input type="date" name="hasta" defaultValue={hasta} className="input w-auto" title="Hasta" /></span> },
          { clave: "cereal", etiqueta: "Cereal", nodo: <select name="cereal" defaultValue={sp.cereal ?? ""} className="input w-auto"><option value="">Todos</option>{cereales.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select> },
          { clave: "titular", etiqueta: "De quién", nodo: <select name="titular" defaultValue={sp.titular ?? ""} className="input w-56"><option value="">Todos</option>{titulares.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}</select> },
          { clave: "destino", etiqueta: "Destino", nodo: <input name="destino" defaultValue={sp.destino} placeholder="contiene…" className="input w-44" /> },
          { clave: "transporte", etiqueta: "Transporte", nodo: <input name="transporte" defaultValue={sp.transporte} placeholder="contiene…" className="input w-44" /> },
          { clave: "contrato", etiqueta: "Contrato", nodo: <input name="contrato" defaultValue={sp.contrato} placeholder="contiene…" className="input w-36" /> },
          { clave: "directo", etiqueta: "Directo", nodo: <select name="directo" defaultValue={sp.directo ?? ""} className="input w-auto"><option value="">Todos</option><option value="si">Solo directos</option><option value="no">Solo de planta</option></select> },
          { clave: "sinDescarga", etiqueta: "Sin descarga en destino", nodo: <label className="flex items-center gap-1 py-2 text-sm"><input type="checkbox" name="sinDescarga" value="1" defaultChecked={sp.sinDescarga === "1"} /> Solo sin descarga</label> },
          { clave: "anulados", etiqueta: "Ver anulados", nodo: <label className="flex items-center gap-1 py-2 text-sm"><input type="checkbox" name="anulados" value="1" defaultChecked={sp.anulados === "1"} /> Ver anulados</label> },
        ]} />
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Kpi titulo="Egresos" valor={validos.length} detalle={`${validos.filter((e) => e.directo).length} directo`} />
        <Kpi titulo="Kg netos que salieron" valor={num(suma((e) => e.kgNetos))} />
        <Kpi titulo="Kg descargados en destino" valor={num(suma((e) => e.kgDescargados ?? 0))} detalle={`${validos.filter((e) => e.kgDescargados === null).length} sin cargar`} />
        <Kpi titulo="Flete (total con IVA)" valor={pesos(suma((e) => Number(e.totalFlete ?? 0)))} />
      </div>
      <TablaVistas
        datos={vistas}
        tildar
        accionesSel={tienePermiso(u, "planta.editar") ? [{ etiqueta: "Desaplicar contratos", confirmar: "¿Desaplicar de sus contratos los {n} egresos tildados? Quedan pendientes de aplicar (los contratos recuperan esas toneladas).", accion: desaplicarEgresosAccion }] : undefined}
        columnas={COLUMNAS}
        vacio={<div className="p-4"><Vacio>No hay egresos con esos filtros.</Vacio></div>}
        totales={validos.length ? {
          numero: `Total (${validos.length})`,
          kgNetos: num(suma((e) => e.kgNetos)), kgDescargados: num(suma((e) => e.kgDescargados ?? 0)), kgAplicados: num(suma((e) => e.kgAplicados ?? 0)),
          kgDeclarados: num(suma((e) => e.kgDeclarados ?? 0)), flete: pesos(suma((e) => Number(e.totalFlete ?? 0))),
        } : undefined}
        filas={egresos.map((e) => {
          const n = (x: number | null | undefined) => (x == null ? cel("—", null) : cel(num(x), x));
          const partes = asig.porEgreso.get(e.id);
          const contrato = !partes ? (e.contrato ?? "—") : partes.map((p, i) => p.contratoId
            ? <Link key={i} href={`/planta/contratos/${p.contratoId}`} className="mr-1 text-marca-700 hover:underline">{nroContrato.get(p.contratoId)}{partes.length > 1 ? ` (${p.tn.toFixed(2).replace(".", ",")} t)` : ""}</Link>
            : <span key={i} className="mr-1 text-amber-700">pendiente de aplicar{partes.length > 1 ? ` (${p.tn.toFixed(2).replace(".", ",")} t)` : ""}</span>);
          const textoContrato = partes ? partes.map((p) => (p.contratoId ? nroContrato.get(p.contratoId) : "pendiente de aplicar")).join(" ") : e.contrato;
          return {
            id: e.id, clase: e.anulado ? "opacity-50 line-through" : undefined,
            celdas: {
              numero: cel(<Link className="whitespace-nowrap text-marca-700 hover:underline" href={`/planta/egresos/${e.id}`}>{numeroEgreso(e.numero)}</Link>, e.numero),
              fecha: cel(<span className="whitespace-nowrap">{fecha(e.fecha)}</span>, e.fecha),
              cereal: cel(e.producto.nombre), titular: cel(e.titular.razonSocial),
              cp: cel(<span className="text-xs">{[e.cartaPorte, e.ctg].filter(Boolean).join(" · ") || "—"}</span>, [e.cartaPorte, e.ctg].filter(Boolean).join(" ") || null),
              silo: cel(<span className="text-xs">{e.directo ? "directo" : e.silos.map((z) => `${z.silo.nombre}${e.silos.length > 1 ? ` (${num(z.kg)})` : ""}`).join(", ")}</span>, e.directo ? "directo" : e.silos.map((z) => z.silo.nombre).join(", ")),
              transporte: cel(<span className="text-xs">{[e.transporte, e.chofer].filter(Boolean).join(" · ") || "—"}</span>, [e.transporte, e.chofer].filter(Boolean).join(" ") || null),
              destino: cel(<span className="text-xs">{e.destino ?? "—"}</span>, e.destino),
              comprador: cel(e.comprador?.razonSocial ?? "—", e.comprador?.razonSocial ?? null),
              contrato: cel(<span className="text-xs">{contrato}</span>, textoContrato ?? null),
              kgNetos: cel(<span className="font-medium">{num(e.kgNetos)}</span>, e.kgNetos), kgDescargados: n(e.kgDescargados), kgAplicados: n(e.kgAplicados),
              flete: e.totalFlete != null ? cel(pesos(e.totalFlete), Number(e.totalFlete)) : cel("—", null),
              factura: cel(<span className="text-xs">{e.facturaFlete ?? "—"}</span>, e.facturaFlete),
              romaneo: cel(e.romaneo ?? "—", e.romaneo), patente: cel(e.patente ?? "—", e.patente), kgDeclarados: n(e.kgDeclarados),
              humedad: e.humedad != null ? cel(num(e.humedad.toString()), Number(e.humedad)) : cel("—", null),
              observaciones: cel(e.observaciones ?? "", e.observaciones),
            },
          };
        })}
      />
    </>
  );
}
