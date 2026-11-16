import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { numeroComprobante } from "@/lib/talonarios";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Órdenes de pago a choferes" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "numero", titulo: "N°", fija: true }, { clave: "fecha", titulo: "Fecha" }, { clave: "chofer", titulo: "Chofer" }, { clave: "medio", titulo: "Medio" },
  { clave: "incluye", titulo: "Incluye" }, { clave: "observaciones", titulo: "Observaciones", oculta: true }, { clave: "total", titulo: "Total", numerica: true }, { clave: "pdf", titulo: "PDF" },
];

export default async function PagosChoferes({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("pagos_choferes.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const fl = await prepararFiltros(u.id, "pagos-choferes", await searchParams, { chofer: ["chofer"], estado: ["estado"], desde: ["desde", "hasta"] });
  const sp = fl.sp;
  const vistas = await vistasPantalla(u, "pagos-choferes", sp, "/pagos-choferes");
  // Filtros por fechas, chofer y estado (FB-120)
  const fechaDe = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
  const desde = fechaDe(sp.desde), hasta = fechaDe(sp.hasta);
  const choferId = Number(sp.chofer) || null;
  const estado = sp.estado === "VIGENTE" || sp.estado === "ANULADA" ? sp.estado : null;
  const filtrado = !!(desde || hasta || choferId || estado);
  const [pagos, choferes] = await Promise.all([
    prisma.pagoChofer.findMany({
      where: { ...(desde || hasta ? { fecha: { ...(desde ? { gte: desde } : {}), ...(hasta ? { lte: hasta } : {}) } } : {}), ...(choferId ? { choferId } : {}), ...(estado ? { anulado: estado === "ANULADA" } : {}) },
      include: { chofer: true, items: true }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: filtrado ? 2000 : 300,
    }),
    prisma.chofer.findMany({ where: { pagos: { some: {} } }, orderBy: [{ apellido: "asc" }, { nombre: "asc" }] }),
  ]);
  return (
    <>
      <Encabezado titulo="Órdenes de pago a choferes" volver="/cuenta-corriente-choferes" subtitulo="Se generan desde la cuenta corriente de cada chofer">
        <Link className="btn-primario" href="/cuenta-corriente-choferes">Pagar a un chofer</Link>
      </Encabezado>
      <BarraFiltros pantalla="pagos-choferes" elegidos={fl.elegidos} porDefecto={fl.porDefecto} className="mb-3"
        ocultos={<>{sp.vista && <input type="hidden" name="vista" value={sp.vista} />}</>}
        extra={<>{filtrado && <Link href="/pagos-choferes" className="btn-secundario">Ver todas</Link>}{filtrado && <span className="text-sm text-gray-600">{pagos.length} orden(es) · total pagado <b>{pesos(pagos.filter((p) => !p.anulado).reduce((a, p) => a + Number(p.total), 0))}</b> (sin anuladas)</span>}</>}
        filtros={[
          { clave: "desde", etiqueta: "Fecha (desde / hasta)", nodo: <><span className="flex gap-1"><input type="date" name="desde" defaultValue={sp.desde} className="input w-auto"  title="Desde" /><input type="date" name="hasta" defaultValue={sp.hasta} className="input w-auto"  title="Hasta" /></span></> },
          { clave: "chofer", etiqueta: "Chofer", nodo: <><select name="chofer" defaultValue={choferId ? String(choferId) : ""} className="input w-auto"><option value="">Todos</option>{choferes.map((c) => <option key={c.id} value={c.id}>{c.apellido}, {c.nombre}</option>)}</select></> },
          { clave: "estado", etiqueta: "Estado", nodo: <><select name="estado" defaultValue={estado ?? ""} className="input w-auto"><option value="">Todas</option><option value="VIGENTE">Vigente</option><option value="ANULADA">Anulada</option></select></> },
        ]} />
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>No hay órdenes de pago a choferes.</Vacio>}
        filas={pagos.map((p) => {
          const incluye = ["LIQUIDACION", "AJUSTE", "ADELANTO", "A_CUENTA", "PENDIENTE"].map((t) => { const n = p.items.filter((i) => i.tipo === t).length; return n ? `${n} ${{ LIQUIDACION: "liquidación(es)", AJUSTE: "ajuste(s)", ADELANTO: "adelanto(s)", A_CUENTA: "pago de más", PENDIENTE: "pendiente para el próximo pago" }[t]}` : null; }).filter(Boolean).join(" · ");
          return {
            id: p.id, clase: p.anulado ? "opacity-50" : undefined,
            celdas: {
              numero: cel(<Link className="whitespace-nowrap font-medium text-marca-700 hover:underline" href={`/pagos-choferes/${p.id}`}>{numeroComprobante("PAGO_CHOFER", p.numero)}</Link>, p.numero),
              fecha: cel(fecha(p.fecha), p.fecha), chofer: cel(`${p.chofer.apellido}, ${p.chofer.nombre}`), medio: cel(p.medio),
              incluye: cel(<span className="text-xs">{incluye}</span>, incluye), observaciones: cel(p.observaciones ?? "—", p.observaciones),
              total: cel(<span className="font-medium">{pesos(p.total)}</span>, p.total),
              pdf: cel(p.anulado ? <Insignia color="red">Anulada</Insignia> : <a className="text-xs text-marca-700 hover:underline" href={`/api/pagos-choferes/${p.id}/pdf`} target="_blank">PDF</a>, p.anulado ? 0 : 1),
            },
          };
        })}
      />
    </>
  );
}
