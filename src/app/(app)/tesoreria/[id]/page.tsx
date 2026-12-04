import { puedeVerCuenta, whereCuentas } from "@/lib/finanzas/accesoCuentas";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { fecha, pesos } from "@/lib/formato";
import { CATEGORIAS_GASTO_TESORERIA, CATEGORIAS_INGRESO_TESORERIA, TIPOS_MOVIMIENTO_TESORERIA, numeroOrdenPago, numeroRecibo } from "@/lib/finanzas/calculos";
import { adelantosSinCaja, movimientosCuenta } from "@/lib/finanzas/tesoreria";
import { fechaDe } from "@/lib/finanzas/comun";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { AnularConMotivo } from "@/components/finanzas/Acciones";
import { anularMovimientoAccion, asociarAdelantosAccion, egresoCajaAccion, movimientoDirectoAccion, transferenciaTesoreriaAccion } from "../../finanzas-acciones";
import { FormAsociarAdelantos, FormEntradaCaja, FormSalidaCaja } from "@/components/finanzas/FormsCaja";
import { categoriasGastoFlota } from "@/lib/flota/categoriasGasto";
import { centrosCosto } from "@/lib/costos/centros";

export const metadata = { title: "Movimientos de la cuenta" };
const categoria = (c: string | null) => [...CATEGORIAS_GASTO_TESORERIA, ...CATEGORIAS_INGRESO_TESORERIA].find((x) => x.valor === c)?.etiqueta;

export default async function MovimientosCuenta({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ desde?: string; hasta?: string; asociarDesde?: string }> }) {
  const u = await requerirPermisoPagina("tesoreria.ver");
  const id = Number((await params).id);
  const sp = await searchParams;
  if (!Number.isInteger(id) || !puedeVerCuenta(u, id) || !(await prisma.cuentaTesoreria.findUnique({ where: { id } }))) notFound(); // FB-319
  // Por defecto, el mes en curso.
  const desdeTxt = sp.desde ?? new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString().slice(0, 10);
  const r = await movimientosCuenta(id, fechaDe(desdeTxt), fechaDe(sp.hasta));
  const puedeAnular = tienePermiso(u, "tesoreria.anular");
  // FB-282: cuenta corriente de la caja: sacar plata imputándola (adelanto / gasto de equipo / otro gasto) o ingresarla
  const puedeCargar = tienePermiso(u, "tesoreria.crear") && r.cuenta.activo;
  const [choferes, equipos, cats, proveedores, otras, centros] = puedeCargar ? await Promise.all([
    prisma.chofer.findMany({ where: { activo: true }, orderBy: [{ apellido: "asc" }, { nombre: "asc" }], select: { id: true, apellido: true, nombre: true } }),
    prisma.equipo.findMany({ where: { activo: true }, orderBy: [{ categoria: "asc" }, { interno: "asc" }], select: { id: true, interno: true, patente: true } }),
    categoriasGastoFlota(),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.cuentaTesoreria.findMany({ where: { activo: true, id: { not: id }, ...whereCuentas(u) }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    centrosCosto(),
  ]) : [[], [], [], [], [], []];
  const op = (valor: number, etiqueta: string) => ({ valor: String(valor), etiqueta });
  // FB-283: asociar adelantos ya cargados a esta caja (solo Administrador). Por defecto, los de los últimos 30 días.
  const puedeAsociar = tienePermiso(u, "tesoreria.configurar") && r.cuenta.activo;
  const asociarDesdeTxt = sp.asociarDesde ?? new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const sinCaja = puedeAsociar ? await adelantosSinCaja(fechaDe(asociarDesdeTxt) ?? new Date(Date.now() - 30 * 86400000)) : [];
  return (
    <>
      <Encabezado titulo={r.cuenta.nombre} subtitulo={[r.cuenta.banco, r.cuenta.numero, r.cuenta.cbu].filter(Boolean).join(" · ") || undefined} volver="/tesoreria" />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label className="block"><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={desdeTxt} className="input" /></label>
        <label className="block"><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={sp.hasta} className="input" /></label>
        <button className="btn-secundario">Ver período</button>
      </form>
      <section className="tarjeta mb-5 grid gap-3 p-4 text-center sm:grid-cols-4">
        <div><p className="text-xs uppercase text-gray-500">Saldo anterior</p><p className="text-lg font-semibold">{pesos(r.anterior.toString())}</p></div>
        <div><p className="text-xs uppercase text-gray-500">+ Ingresos</p><p className="text-lg font-semibold text-green-700">{pesos(r.ingresos.toString())}</p></div>
        <div><p className="text-xs uppercase text-gray-500">− Egresos</p><p className="text-lg font-semibold text-red-700">{pesos(r.egresos.toString())}</p></div>
        <div><p className="text-xs uppercase text-gray-500">= Saldo</p><p className="text-xl font-bold">{pesos(r.actual.toString())}</p></div>
      </section>
      {puedeCargar && (
        <div className="mb-5 grid gap-4">
          <section className="tarjeta p-4"><h2 className="mb-2 font-semibold text-red-800">Sacar plata</h2>
            <FormSalidaCaja cuentaId={id} imputar={egresoCajaAccion} gasto={movimientoDirectoAccion} choferes={choferes.map((c) => op(c.id, `${c.apellido}, ${c.nombre}`))} equipos={equipos.map((e) => op(e.id, `${e.interno}${e.patente ? ` · ${e.patente}` : ""}`))} categoriasEquipo={["PEAJE", "PLAYA", "OTRO"].map((k) => cats.find((c) => c.codigo === k)).filter((c) => !!c).map((c) => ({ valor: c!.codigo, etiqueta: c!.nombre }))} proveedores={proveedores.map((p) => op(p.id, p.razonSocial))} gastos={CATEGORIAS_GASTO_TESORERIA} centros={centros} />
          </section>
          <section className="tarjeta p-4"><h2 className="mb-2 font-semibold text-green-800">Ingresar plata</h2>
            <FormEntradaCaja cuentaId={id} transferir={transferenciaTesoreriaAccion} ingreso={movimientoDirectoAccion} otras={otras.map((c) => op(c.id, c.nombre))} />
          </section>
        </div>
      )}
      {puedeAsociar && (
        <details className="tarjeta mb-5 p-4" open={!!sp.asociarDesde}>
          <summary className="cursor-pointer font-semibold text-marca-900">Asociar adelantos ya cargados <span className="text-xs font-normal text-gray-500">(solo administrador · {sinCaja.length} sin caja)</span></summary>
          <div className="mt-3">
            <FormAsociarAdelantos cuentaId={id} accion={asociarAdelantosAccion} desde={asociarDesdeTxt} adelantos={sinCaja.map((a) => ({ id: a.id, numero: a.numero ? String(a.numero) : "—", fecha: fecha(a.fecha), chofer: `${a.chofer.apellido}, ${a.chofer.nombre}`, concepto: a.concepto, medio: a.medio === "EFECTIVO" ? "Efectivo" : a.medio === "TRANSFERENCIA" ? "Transferencia" : a.medio ?? "—", importe: Number(a.importe), importeTxt: pesos(a.importe.toString()) }))} />
          </div>
        </details>
      )}
      <section className="tarjeta overflow-x-auto">
        {r.filas.length === 0 ? <p className="p-4 text-sm text-gray-500">Sin movimientos en el período.</p> : (
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Detalle</th><th className="text-right">Importe</th><th className="text-right">Saldo</th><th></th></tr></thead>
            <tbody>
              {r.filas.map(({ m, saldo }) => (
                <tr key={m.id} className={`align-top ${m.anulado ? "text-gray-500" : ""}`}>
                  <td className="whitespace-nowrap">{fecha(m.fecha)}</td>
                  <td>{TIPOS_MOVIMIENTO_TESORERIA[m.tipo] ?? m.tipo}{m.categoria && <div className="text-xs text-gray-500">{categoria(m.categoria)}</div>}</td>
                  <td className={m.anulado ? "line-through" : ""}>{m.cobranza ? <Link className="text-marca-700 hover:underline" href={`/cobranzas/${m.cobranza.id}`}>{numeroRecibo(m.cobranza.numero)}</Link> : m.pago ? <Link className="text-marca-700 hover:underline" href={`/pagos/${m.pago.id}`}>{numeroOrdenPago(m.pago.numero)}</Link> : m.adelantoId ? <Link className="text-marca-700 hover:underline" href="/adelantos">Adelanto</Link> : m.gastoFlotaId ? <><Link className="text-marca-700 hover:underline" href="/gastos-flota">Gasto de equipo</Link>{m.gastoFlota?.viajeId && <> · <Link className="text-marca-700 hover:underline" href={`/viajes/${m.gastoFlota.viajeId}`}>Ver viaje</Link></>}</> : null} {m.descripcion}{m.referencia && <span className="text-gray-500"> · {m.referencia}</span>}{m.anulado && <div className="text-xs no-underline">Anulado: {m.motivoAnulacion}</div>}</td>
                  <td className={`text-right ${m.anulado ? "line-through" : Number(m.importe) < 0 ? "text-red-700" : "text-green-700"}`}>{pesos(m.importe)}</td>
                  <td className="text-right">{m.anulado ? "" : pesos(saldo.toString())}</td>
                  <td>{puedeAnular && !m.anulado && !m.cobranzaId && !m.pagoId && !m.liquidacionId && <AnularConMotivo accion={anularMovimientoAccion.bind(null, m.id)} etiqueta="Anular" />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
