import Link from "next/link";
import { redirect } from "next/navigation";
import { requerirUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { num, pesosEnteros as pesos } from "@/lib/formato";
import { NIVELES, obtenerAlertas } from "@/lib/alertas";
import { indicadoresAgro, indicadoresFinanzas, indicadoresTransporte, serieMensual, variacion } from "@/lib/tablero";
import { reposicion } from "@/lib/compras/ordenes";
import { Encabezado, Insignia, Kpi } from "@/components/ui";
import { FranjaCotizaciones } from "@/components/FranjaCotizaciones";
import { COLOR_COSTOS, COLOR_INGRESOS, GraficoLineas, GraficoResultado } from "@/components/Graficos";

export const metadata = { title: "Dashboard" };

/** Variación contra el mes anterior: flecha + texto (nunca solo color). */
function Delta({ actual, anterior, subeEsBueno = true, texto = "vs. mes anterior" }: { actual: number; anterior: number; subeEsBueno?: boolean; texto?: string }) {
  const v = variacion(actual, anterior);
  if (v === null) return <span>{texto}: sin datos</span>;
  const bueno = v === 0 ? null : (v > 0) === subeEsBueno;
  return <span className={bueno === null ? "" : bueno ? "text-green-700" : "text-red-700"}>{v > 0 ? "▲" : v < 0 ? "▼" : "="} {num(Math.abs(v))} % {texto}</span>;
}
const Seccion = ({ titulo, children, href }: { titulo: string; children: React.ReactNode; href?: string }) => (
  <>
    <h2 className="mb-2 flex items-baseline justify-between text-sm font-semibold uppercase tracking-wide text-gray-500">{titulo}{href && <Link href={href} className="text-xs font-normal normal-case text-marca-700 hover:underline">ver más</Link>}</h2>
    <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3">{children}</div>
  </>
);

export default async function Dashboard() {
  const u = await requerirUsuario();
  if (!tienePermiso(u, "dashboard.ver")) redirect(tienePermiso(u, "chofer_app.ver") ? "/chofer" : tienePermiso(u, "partes_hacienda.crear") ? "/parte" : "/sin-acceso");
  const puede = (p: string | string[]) => tienePermiso(u, p);
  const verRent = puede("rentabilidad.ver"), verFin = puede(["cuentas_corrientes.ver", "tesoreria.ver"]), verTr = puede(["viajes.ver", "unidades.ver", "camiones.ver"]), verAgro = puede("rendimientos.ver");
  const [serie, tr, fin, agro, alertas, ocs, aComprar] = await Promise.all([
    verRent ? serieMensual(12) : null,
    verTr ? indicadoresTransporte() : null,
    verFin ? indicadoresFinanzas(u) : null,
    verAgro ? indicadoresAgro() : null,
    obtenerAlertas(u),
    puede("compras.ver") ? prisma.ordenCompra.groupBy({ by: ["estado"], _count: true }) : null,
    puede(["stock.ver", "compras.ver"]) ? reposicion() : null,
  ]);
  const mes = serie?.at(-1), mesAnt = serie?.at(-2);
  const oc = (e: string) => ocs?.find((x) => x.estado === e)?._count ?? 0;
  const criticas = alertas.filter((a) => a.nivel === "critica" || a.nivel === "alta").length;
  return (
    <>
      <Encabezado titulo={`Hola, ${u.nombre.split(" ")[0]}`} subtitulo={`Resumen al ${new Date().toLocaleDateString("es-AR", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" })}`}>
        <Link href="/alertas" className="btn-secundario">Alertas ({alertas.length}{criticas ? ` · ${criticas} importantes` : ""})</Link>
        {puede("reportes.ver") && <Link href="/reportes" className="btn-secundario">Reportes</Link>}
      </Encabezado>
      <FranjaCotizaciones />

      {mes && mesAnt && serie && (
        <>
          <section className="mb-5 grid gap-3 lg:grid-cols-[1.3fr_1fr_1fr]">
            <Link href="/rentabilidad" className="tarjeta block p-5 hover:border-marca-500">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Resultado del mes (todas las áreas)</p>
              <p className={`mt-1 break-words text-4xl font-semibold sm:text-5xl ${mes.resultado < 0 ? "text-red-700" : "text-gray-900"}`}>{pesos(mes.resultado)}</p>
              <p className="mt-1 text-xs text-gray-500">Mes anterior completo: {pesos(mesAnt.resultado)} · el mes en curso va hasta hoy</p>
            </Link>
            <Kpi titulo="Ingresos del mes" valor={pesos(mes.ingresos)} href="/rentabilidad" detalle={<Delta actual={mes.ingresos} anterior={mesAnt.ingresos} texto="vs. mes anterior completo" />} />
            <Kpi titulo="Costos del mes" valor={pesos(mes.costos)} href="/rentabilidad" detalle={<Delta actual={mes.costos} anterior={mesAnt.costos} subeEsBueno={false} texto="vs. mes anterior completo" />} />
          </section>
          <section className="mb-2 grid gap-5 xl:grid-cols-2">
            <GraficoLineas titulo="Ingresos y costos por mes (últimos 12 meses)" meses={serie.map((m) => m.etiqueta)} series={[{ nombre: "Ingresos", color: COLOR_INGRESOS, valores: serie.map((m) => m.ingresos) }, { nombre: "Costos", color: COLOR_COSTOS, valores: serie.map((m) => m.costos) }]} />
            <GraficoResultado titulo="Resultado por mes" meses={serie.map((m) => m.etiqueta)} valores={serie.map((m) => m.resultado)} />
          </section>
          <details className="mb-6 text-sm">
            <summary className="cursor-pointer text-marca-700">Ver los datos de los gráficos en una tabla</summary>
            <div className="tarjeta mt-2 overflow-x-auto">
              <table className="tabla"><thead><tr><th>Mes</th><th className="text-right">Ingresos</th><th className="text-right">Costos</th><th className="text-right">Resultado</th><th className="text-right">Resultado transporte</th></tr></thead>
                <tbody>{serie.map((m) => <tr key={m.etiqueta}><td>{m.etiqueta}</td><td className="text-right">{pesos(m.ingresos)}</td><td className="text-right">{pesos(m.costos)}</td><td className={`text-right ${m.resultado < 0 ? "text-red-700" : ""}`}>{pesos(m.resultado)}</td><td className="text-right">{pesos(m.transporte)}</td></tr>)}</tbody></table>
            </div>
          </details>
        </>
      )}

      {tr && (
        <Seccion titulo="Transporte" href="/viajes">
          <Kpi titulo="Viajes del mes" valor={tr.viajes} href="/viajes" detalle={<Delta actual={tr.viajes} anterior={tr.viajesAnt} texto="vs. mismo día del mes anterior" />} />
          <Kpi titulo="Facturado en el mes (por fecha de factura, neto)" valor={pesos(tr.facturacion)} detalle={<Delta actual={tr.facturacion} anterior={tr.facturacionAnt} texto="vs. mismo día del mes anterior" />} />
          <Kpi titulo="Toneladas del mes" valor={`${num(Math.round(tr.toneladas))} t`} detalle={`${tr.enCurso} viaje(s) en curso ahora`} />
          <Kpi titulo="Camiones" valor={`${tr.camiones.viajando} viajando`} href="/flota?solapa=vehiculos" detalle={`${tr.camiones.disponibles} disponibles · ${tr.camiones.parados} parados · ${tr.camiones.mantenimiento} en mantenimiento (de ${tr.camiones.total})`} />
          <Kpi titulo="Retornos pendientes" valor={tr.retornosPendientes} href="/alertas?categoria=RETORNOS" />
          <Kpi titulo="Km del mes (odómetro)" valor={num(tr.kmMes)} href="/rentabilidad?vista=camiones" detalle={mes ? `margen transporte ${pesos(mes.transporte)}` : "km cargados/vacíos: los viajes no registran km"} />
        </Seccion>
      )}

      {agro && (
        <Seccion titulo={`Agricultura · campaña ${agro.campania.nombre}`} href="/resultado-agricola">
          <Kpi titulo="Hectáreas sembradas" valor={num(agro.ha)} href="/campos" />
          <Kpi titulo="Producción" valor={`${num(Math.round(agro.toneladas))} t`} href="/rendimientos" />
          <Kpi titulo="Rendimiento" valor={agro.kgHa ? `${num(agro.kgHa)} kg/ha` : "—"} />
          <Kpi titulo="Costos" valor={pesos(agro.costo)} detalle={agro.ha ? `${pesos(agro.costo / agro.ha)} por ha` : undefined} />
          <Kpi titulo="Ingreso" valor={pesos(agro.ingreso)} />
          <Kpi titulo="Margen" valor={<span className={agro.margen < 0 ? "text-red-700" : ""}>{pesos(agro.margen)}</span>} detalle={agro.ha ? `${pesos(agro.margen / agro.ha)} por ha` : undefined} />
        </Seccion>
      )}

      {fin && (
        <Seccion titulo="Finanzas" href="/cuentas-corrientes">
          <Kpi titulo="Cuentas por cobrar" valor={pesos(fin.porCobrar)} href="/cuentas-corrientes" detalle={fin.vencidoCobrar ? `${pesos(fin.vencidoCobrar)} vencido` : "sin vencidos"} />
          <Kpi titulo="Cuentas por pagar" valor={pesos(fin.porPagar)} href="/cuentas-corrientes?lado=proveedores" detalle={fin.pagarSemana ? `${pesos(fin.pagarSemana)} vence en 7 días o antes` : undefined} />
          <Kpi titulo="Caja" valor={pesos(fin.caja)} href="/tesoreria" />
          <Kpi titulo="Bancos" valor={pesos(fin.bancos)} href="/tesoreria" />
          <Kpi titulo="Cobranzas del mes" valor={pesos(fin.cobranzas)} href="/cobranzas" detalle={<Delta actual={fin.cobranzas} anterior={fin.cobranzasAnt} texto="vs. mes anterior completo" />} />
          <Kpi titulo="Pagos del mes" valor={pesos(fin.pagos)} href="/pagos" detalle={`mes anterior: ${pesos(fin.pagosAnt)}`} />
        </Seccion>
      )}

      {(ocs || aComprar) && (
        <Seccion titulo="Compras y stock" href="/compras">
          <Kpi titulo="Compras para aprobar" valor={oc("SOLICITADA")} href="/compras?estado=SOLICITADA" />
          <Kpi titulo="Compras por recibir" valor={oc("EMITIDA") + oc("PARCIAL")} href="/compras?estado=PENDIENTES" />
          <Kpi titulo="Artículos para comprar" valor={aComprar?.length ?? 0} href="/compras" detalle="debajo del mínimo, contando lo pedido" />
        </Seccion>
      )}

      <h2 className="mb-2 flex items-baseline justify-between text-sm font-semibold uppercase tracking-wide text-gray-500">Alertas <Link href="/alertas" className="text-xs font-normal normal-case text-marca-700 hover:underline">ver todas ({alertas.length})</Link></h2>
      <div className="tarjeta divide-y divide-gray-100">
        {alertas.length === 0 ? <p className="p-4 text-sm text-gray-500">Sin alertas por ahora ✔</p> : alertas.slice(0, 10).map((a, i) => (
          <Link key={i} href={a.href} className="flex items-start gap-3 px-4 py-2.5 text-sm hover:bg-gray-50">
            <span className="w-20 shrink-0"><Insignia color={NIVELES[a.nivel].color}>{NIVELES[a.nivel].nombre}</Insignia></span>
            <span>{a.texto}</span>
          </Link>
        ))}
      </div>
    </>
  );
}
