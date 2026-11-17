import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { numeroLiquidacion } from "@/lib/liquidaciones";
import { numeroComprobante } from "@/lib/talonarios";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { FormAdelanto } from "./FormAdelanto";
import { ImportadorAdelantos } from "../importar/adelantos/ImportadorAdelantos";
import { InstruccionesAdelantos } from "../importar/adelantos/Instrucciones";
import { anularAdelantoAccion } from "../liquidaciones/acciones";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Adelantos a choferes" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "numero", titulo: "N°", fija: true }, { clave: "fecha", titulo: "Fecha" }, { clave: "chofer", titulo: "Chofer" }, { clave: "concepto", titulo: "Concepto" },
  { clave: "medio", titulo: "Medio" }, { clave: "importe", titulo: "Importe", numerica: true }, { clave: "situacion", titulo: "Situación" }, { clave: "acciones", titulo: "Anular" },
];

export default async function Adelantos({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("adelantos.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const fl = await prepararFiltros(u.id, "adelantos", await searchParams, { chofer: ["chofer"], situacion: ["situacion"], desde: ["desde", "hasta"] });
  const sp = fl.sp;
  const vistas = await vistasPantalla(u, "adelantos", sp, "/adelantos");
  const importar = sp.importar === "1" && tienePermiso(u, "adelantos.crear");
  // Filtro por fechas (FB-106)
  const fechaDe = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
  const desde = fechaDe(sp.desde), hasta = fechaDe(sp.hasta);
  const rango = desde || hasta ? { ...(desde ? { gte: desde } : {}), ...(hasta ? { lte: hasta } : {}) } : null;
  // Filtros por situación y por chofer (FB-113)
  const SITUACIONES: Record<string, object> = {
    PENDIENTE: { anulado: false, liquidacionId: null, pagoId: null },
    DESCONTADO: { anulado: false, OR: [{ liquidacionId: { not: null } }, { pagoId: { not: null } }] },
    ANULADO: { anulado: true },
  };
  const situacion = sp.situacion && SITUACIONES[sp.situacion] ? sp.situacion : null;
  const choferId = Number(sp.chofer) || null;
  const filtrado = !!(rango || situacion || choferId);
  const where = { ...(rango ? { fecha: rango } : {}), ...(situacion ? SITUACIONES[situacion] : {}), ...(choferId ? { choferId } : {}) };
  const [adelantos, choferes, todosChoferes] = await Promise.all([
    prisma.adelantoChofer.findMany({ where, include: { chofer: true, liquidacion: true, pago: true }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: filtrado ? 2000 : 300 }),
    prisma.chofer.findMany({ where: { activo: true }, orderBy: { apellido: "asc" } }),
    prisma.chofer.findMany({ where: { adelantos: { some: {} } }, orderBy: [{ apellido: "asc" }, { nombre: "asc" }] }),
  ]);
  const pendiente = adelantos.filter((a) => !a.anulado && !a.liquidacionId && !a.pagoId).reduce((s, a) => s + Number(a.importe), 0);
  return (
    <>
      <Encabezado titulo="Adelantos a choferes" volver="/cuenta-corriente-choferes" subtitulo={`${filtrado ? `${adelantos.length} adelanto(s) con el filtro · ` : ""}Pendientes de descontar${filtrado ? " (del filtro)" : ""}: ${pesos(pendiente)} · se descuentan en la cuenta corriente del chofer al pagarle`}>
        {tienePermiso(u, "adelantos.crear") && <Link href={importar ? "/adelantos" : "/adelantos?importar=1"} className={importar ? "btn-primario" : "btn-secundario"}>{importar ? "Cerrar importación" : "Importar adelantos"}</Link>}
      </Encabezado>
      {sp.ok && <div className={`mb-4 rounded-md px-3 py-2 text-sm ${sp.ok.startsWith("Error") ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"}`}>{sp.ok}</div>}
      {/* Importación dentro de esta pantalla (FB-105) */}
      {importar && <section className="tarjeta mb-5 p-4"><h2 className="mb-2 font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">Importar adelantos</h2><InstruccionesAdelantos /><ImportadorAdelantos /></section>}
      {tienePermiso(u, "adelantos.crear") && !importar && <section className="tarjeta mb-5 p-4"><FormAdelanto choferes={choferes.map((c) => ({ valor: String(c.id), etiqueta: `${c.apellido}, ${c.nombre}` }))} /></section>}
      <BarraFiltros pantalla="adelantos" elegidos={fl.elegidos} porDefecto={fl.porDefecto} className="mb-3"
        ocultos={<>{sp.vista && <input type="hidden" name="vista" value={sp.vista} />}</>}
        extra={<>{filtrado && <Link href="/adelantos" className="btn-secundario">Ver todos</Link>}{filtrado && <span className="text-sm text-gray-600">Total del filtro: <b>{pesos(adelantos.filter((a) => !a.anulado).reduce((s, a) => s + Number(a.importe), 0))}</b> (sin anulados)</span>}</>}
        filtros={[
          { clave: "desde", etiqueta: "Fecha (desde / hasta)", nodo: <><span className="flex gap-1"><input type="date" name="desde" defaultValue={sp.desde} className="input w-auto"  title="Desde" /><input type="date" name="hasta" defaultValue={sp.hasta} className="input w-auto"  title="Hasta" /></span></> },
          { clave: "chofer", etiqueta: "Chofer", nodo: <><select name="chofer" defaultValue={choferId ? String(choferId) : ""} className="input w-auto"><option value="">Todos</option>{todosChoferes.map((c) => <option key={c.id} value={c.id}>{c.apellido}, {c.nombre}</option>)}</select></> },
          { clave: "situacion", etiqueta: "Situación", nodo: <><select name="situacion" defaultValue={situacion ?? ""} className="input w-auto"><option value="">Todas</option><option value="PENDIENTE">Pendiente</option><option value="DESCONTADO">Descontado</option><option value="ANULADO">Anulado</option></select></> },
        ]} />
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>No hay adelantos.</Vacio>}
        filas={adelantos.map((a) => {
          const sit = a.anulado ? "Anulado" : a.pago || a.liquidacion ? "Descontado" : "Pendiente";
          return {
            id: a.id, clase: a.anulado ? "opacity-50" : undefined,
            celdas: {
              numero: cel(<a className="whitespace-nowrap text-marca-700 hover:underline" href={`/api/adelantos/${a.id}/pdf`} target="_blank" title="PDF para firmar">{numeroComprobante("ADELANTO", a.numero)}</a>, a.numero),
              fecha: cel(fecha(a.fecha), a.fecha),
              chofer: cel(<Link className="text-marca-700 hover:underline" href={`/cuenta-corriente-choferes?chofer=${a.choferId}`}>{a.chofer.apellido}, {a.chofer.nombre}</Link>, `${a.chofer.apellido}, ${a.chofer.nombre}`),
              concepto: cel(a.concepto), medio: cel(a.medio ?? "—", a.medio), importe: cel(pesos(a.importe), a.importe),
              situacion: cel(a.anulado ? <Insignia color="red">Anulado</Insignia> : a.pago ? <Link className="text-marca-700 hover:underline" href={`/pagos-choferes/${a.pagoId}`}>Descontado en {numeroComprobante("PAGO_CHOFER", a.pago.numero)}</Link> : a.liquidacion ? <Link className="text-marca-700 hover:underline" href={`/liquidaciones/${a.liquidacionId}`}>Descontado en {numeroLiquidacion(a.liquidacion.numero)}</Link> : <Insignia color="amber">Pendiente</Insignia>, sit),
              acciones: cel(!a.anulado && !a.liquidacionId && !a.pagoId && tienePermiso(u, "adelantos.anular") ? <form action={anularAdelantoAccion.bind(null, a.id)} className="flex justify-end gap-1"><input name="motivo" placeholder="Motivo" className="input !py-1 w-32 text-xs" required /><button className="text-xs text-red-700 hover:underline">Anular</button></form> : a.anulado && a.motivoAnulacion ? <span className="text-xs text-gray-600">{a.motivoAnulacion}</span> : "", null),
            },
          };
        })}
      />
    </>
  );
}
