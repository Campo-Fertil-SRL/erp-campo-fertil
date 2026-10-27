import Link from "next/link";
import { tienePermiso } from "@/lib/auth";
import type { UsuarioSesion } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { numeroLiquidacion } from "@/lib/liquidaciones";
import { numeroComprobante } from "@/lib/talonarios";
import { extractoChofer, pendientesDePago, pendienteDeLiquidar, MEDIOS_PAGO_CHOFER, IMPUTACIONES_AJUSTE } from "@/lib/choferes/cuentaCorriente";
import { opcionesCuentas } from "@/lib/finanzas/consultas";
import { Insignia, Vacio } from "@/components/ui";
import { FormPagar } from "./FormPagar";
import { anularAdelantoAccion } from "../liquidaciones/acciones";
import { adelantoAccion, ajusteAccion, anularAjusteAccion, imputacionAjusteAccion, liquidarAccion, pagarAccion } from "./acciones";
import { CampoMonto } from "@/components/CampoMonto";
import { SumaSeleccion } from "@/components/SumaSeleccion";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const aFecha = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
const TIPO: Record<string, { t: string; c: string }> = { LIQUIDACION: { t: "Liquidación", c: "green" }, AJUSTE_FAVOR: { t: "Ajuste a favor", c: "green" }, AJUSTE_CONTRA: { t: "Ajuste en contra", c: "orange" }, ADELANTO: { t: "Adelanto", c: "amber" }, PAGO: { t: "Pago", c: "blue" } };
export type AccionPanel = "liquidacion" | "adelanto" | "pago" | "ajuste";

/** Cuenta corriente del chofer elegido, al costado de la lista (FB-042), con los botones de liquidación, adelanto y pago. */
export async function PanelChofer({ u, choferId, accion, desde: sDesde, hasta: sHasta }: { u: UsuarioSesion; choferId: number; accion: AccionPanel | null; desde?: string; hasta?: string }) {
  const chofer = await prisma.chofer.findUnique({ where: { id: choferId } });
  if (!chofer) return <div className="tarjeta p-4"><Vacio>El chofer no existe.</Vacio></div>;
  const desde = aFecha(sDesde), hasta = aFecha(sHasta);
  const [cc, pend, porLiquidar, ajustes] = await Promise.all([
    extractoChofer(choferId, desde, hasta), pendientesDePago(choferId), pendienteDeLiquidar(choferId),
    accion === "ajuste" ? prisma.ajusteChofer.findMany({ where: { choferId }, orderBy: { fecha: "desc" }, take: 50, include: { pago: true } }) : Promise.resolve([]),
  ]);
  // Adelantos del chofer, para verlos y anularlos desde acá (FB-104)
  const adelantos = accion === "adelanto" ? await prisma.adelantoChofer.findMany({ where: { choferId }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: 50, include: { pago: true, liquidacion: true } }) : [];
  const cuentas = accion === "pago" && tienePermiso(u, "tesoreria.ver") ? await opcionesCuentas() : [];
  const base = (extra: Record<string, string | undefined>) => `/cuenta-corriente-choferes?${new URLSearchParams(Object.entries({ chofer: String(choferId), desde: sDesde, hasta: sHasta, ...extra }).filter((e): e is [string, string] => !!e[1])).toString()}`;
  const qsPdf = new URLSearchParams(Object.entries({ desde: sDesde ?? "", hasta: sHasta ?? "" }).filter(([, v]) => v)).toString();
  const items = [
    ...pend.liquidaciones.map((l) => ({ id: l.id, tipo: "liquidacion" as const, texto: `Liquidación ${numeroLiquidacion(l.numero)} (${fecha(l.desde)} al ${fecha(l.hasta)})`, importe: Number(l.total), fecha: iso(l.hasta) })),
    ...pend.ajustes.map((j) => ({ id: j.id, tipo: "ajuste" as const, texto: `Ajuste ${numeroComprobante("AJUSTE_CHOFER", j.numero)} ${j.tipo === "A_FAVOR" ? "a favor" : "en contra"}: ${j.concepto}`, importe: j.tipo === "A_FAVOR" ? Number(j.importe) : -Number(j.importe), fecha: iso(j.fecha) })),
    ...pend.adelantos.map((a) => ({ id: a.id, tipo: "adelanto" as const, texto: `Adelanto ${numeroComprobante("ADELANTO", a.numero)}: ${a.concepto}`, importe: -Number(a.importe), fecha: iso(a.fecha) })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const botones: { a: AccionPanel; texto: string; permiso: string }[] = [
    { a: "liquidacion", texto: "Liquidación", permiso: "liquidaciones.ver" },
    { a: "adelanto", texto: "Adelanto", permiso: "adelantos.crear" },
    { a: "pago", texto: "Pago", permiso: "pagos_choferes.crear" },
    { a: "ajuste", texto: "Ajuste", permiso: "cuenta_corriente_choferes.ver" },
  ];
  const listaLiq = (l: { id: number; numero: number; total: unknown }[]) => l.map((b, i) => <span key={b.id}>{i ? ", " : ""}<Link className="underline" href={`/liquidaciones/${b.id}`}>{numeroLiquidacion(b.numero)} ({pesos(b.total)})</Link></span>);

  return (
    <div className="space-y-4">
      <section className="tarjeta p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-marca-900">{chofer.apellido}, {chofer.nombre}</h2>
            <p className={`text-sm font-medium ${cc.saldo.isNegative() ? "text-red-700" : cc.saldo.gt(0) ? "text-green-700" : "text-gray-600"}`}>Saldo: {pesos(cc.saldo)} {cc.saldo.isNegative() ? "(en contra del chofer)" : cc.saldo.gt(0) ? "(a pagar al chofer)" : ""}</p>
          </div>
          <a className="btn-secundario !py-1.5 text-sm" href={`/api/cuenta-corriente-choferes/${choferId}/pdf${qsPdf ? `?${qsPdf}` : ""}`} target="_blank">Descargar PDF</a>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {botones.filter((b) => tienePermiso(u, b.permiso)).map((b) => (
            <Link key={b.a} href={base({ accion: accion === b.a ? undefined : b.a })} className={accion === b.a ? "btn-primario" : "btn-secundario"} aria-pressed={accion === b.a}>{b.texto}</Link>
          ))}
        </div>

        {accion === "liquidacion" && (
          <div className="mt-4 border-t border-gray-200 pt-4 text-sm">
            {porLiquidar.viajes > 0
              ? <p>Hay <b>{porLiquidar.viajes} viaje(s) finalizado(s) sin liquidar</b> (desde el {fecha(porLiquidar.desde)}) · comisión estimada <b>{pesos(porLiquidar.comisionEstimada)}</b>.</p>
              : <p className="text-gray-600">No hay viajes finalizados pendientes de liquidar.</p>}
            {porLiquidar.borradores.length > 0 && <p className="mt-1 text-orange-700">En borrador: {listaLiq(porLiquidar.borradores)}. Falta marcarla como revisada.</p>}
            {porLiquidar.revisadas.length > 0 && <p className="mt-1 text-blue-700">Revisada(s), esperando aprobación: {listaLiq(porLiquidar.revisadas)}.</p>}
            {porLiquidar.viajes > 0 && tienePermiso(u, "liquidaciones.crear") && <form action={liquidarAccion.bind(null, choferId)} className="mt-3"><button className="btn-primario">Hacer la liquidación</button></form>}
            <p className="mt-2 text-xs text-gray-500">La liquidación se crea en Borrador; se <b>revisa</b> y después la <b>aprueba</b> un usuario con ese permiso. Recién aprobada se puede pagar.</p>
          </div>
        )}

        {accion === "adelanto" && tienePermiso(u, "adelantos.crear") && (
          <div className="mt-4 border-t border-gray-200 pt-4">
            <form action={adelantoAccion.bind(null, choferId)} className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-[auto_1fr_2fr_auto]">
              <input type="date" name="fecha" defaultValue={iso(new Date())} className="input" aria-label="Fecha" required />
              <CampoMonto name="importe" placeholder="Importe $" className="input" required />
              <input name="concepto" placeholder="Concepto (ej. anticipo, combustible)" className="input" required maxLength={200} />
              <button className="btn-primario">Registrar adelanto</button>
            </form>
            <p className="mt-2 text-xs text-gray-500">Resta del saldo del chofer y se descuenta al pagarle (no cambia la liquidación).</p>
          </div>
        )}
        {accion === "adelanto" && (
          <div className="mt-4 overflow-x-auto">
            {adelantos.length === 0 ? <p className="text-sm text-gray-500">Sin adelantos.</p> : (
              <table className="tabla">
                <thead><tr><th>N°</th><th>Fecha</th><th>Concepto</th><th className="text-right">Importe</th><th>Situación</th><th></th></tr></thead>
                <tbody>
                  {adelantos.map((a) => (
                    <tr key={a.id} className={a.anulado ? "opacity-50" : ""}>
                      <td className="whitespace-nowrap"><a className="text-marca-700 hover:underline" href={`/api/adelantos/${a.id}/pdf`} target="_blank">{numeroComprobante("ADELANTO", a.numero)}</a></td>
                      <td>{fecha(a.fecha)}</td><td>{a.concepto}</td><td className="text-right">{pesos(a.importe)}</td>
                      <td>{a.anulado ? <><Insignia color="red">Anulado</Insignia>{a.motivoAnulacion ? <span className="ml-1 text-xs text-gray-600">{a.motivoAnulacion}</span> : null}</> : a.pago ? <Link className="text-marca-700 hover:underline" href={`/pagos-choferes/${a.pago.id}`}>Descontado en {numeroComprobante("PAGO_CHOFER", a.pago.numero)}</Link> : a.liquidacion ? <Link className="text-marca-700 hover:underline" href={`/liquidaciones/${a.liquidacion.id}`}>En {numeroLiquidacion(a.liquidacion.numero)}</Link> : <Insignia color="amber">Pendiente</Insignia>}</td>
                      <td className="text-right">{!a.anulado && !a.pagoId && !a.liquidacionId && tienePermiso(u, "adelantos.anular") && (
                        <form action={anularAdelantoAccion.bind(null, a.id)} className="flex justify-end gap-1">
                          <input type="hidden" name="volver" value={base({ accion: "adelanto" })} />
                          <input name="motivo" placeholder="Motivo" className="input !py-1 w-32 text-xs" required />
                          <button className="text-xs text-red-700 hover:underline">Anular</button>
                        </form>
                      )}{!a.anulado && a.pagoId && <span className="text-xs text-gray-500">Para anularlo, anulá esa orden de pago</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {accion === "pago" && tienePermiso(u, "pagos_choferes.crear") && (
          <div className="mt-4 overflow-x-auto border-t border-gray-200 pt-4">
            <p className="mb-2 text-sm">Elegí qué liquidaciones y ajustes pagar y qué adelantos descontar. Podés filtrar por fechas para tildar solo lo de un período.</p>
            {porLiquidar.revisadas.length > 0 && <p className="mb-2 text-sm text-blue-700">{porLiquidar.revisadas.length} liquidación(es) revisada(s) todavía esperan la aprobación: aparecen acá cuando se aprueban.</p>}
            {items.length === 0 ? <Vacio>No hay nada pendiente de pago. Las liquidaciones aparecen acá cuando están aprobadas.</Vacio> : <FormPagar accion={pagarAccion.bind(null, choferId)} items={items} cuentas={cuentas} medios={MEDIOS_PAGO_CHOFER} hoy={iso(new Date())} />}
          </div>
        )}

        {accion === "ajuste" && (
          <div className="mt-4 overflow-x-auto border-t border-gray-200 pt-4">
            {tienePermiso(u, "cuenta_corriente_choferes.crear") && (
              <form action={ajusteAccion.bind(null, choferId)} className="mb-4 grid gap-2 sm:grid-cols-2 2xl:grid-cols-[auto_auto_2fr_1fr_auto_auto]">
                <select name="tipo" className="input" aria-label="Tipo de ajuste"><option value="A_FAVOR">A favor del chofer (+)</option><option value="EN_CONTRA">En contra del chofer (−)</option></select>
                <input type="date" name="fecha" defaultValue={iso(new Date())} className="input" aria-label="Fecha" required />
                <input name="concepto" placeholder="Concepto (ej. premio, faltante, multa)" className="input" required maxLength={300} />
                <CampoMonto name="importe" placeholder="Importe $" className="input" required />
                <select name="imputacion" className="input" aria-label="Va al estado de resultados como" required defaultValue=""><option value="" disabled>Va a… (resultado)</option>{Object.entries(IMPUTACIONES_AJUSTE).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
                <button className="btn-primario">Agregar ajuste</button>
              </form>
            )}
            {ajustes.length === 0 ? <p className="text-sm text-gray-500">Sin ajustes.</p> : (
              <table className="tabla">
                <thead><tr><th>N°</th><th>Fecha</th><th>Tipo</th><th>Concepto</th><th className="text-right">Importe</th><th>Va a (resultado)</th><th>Situación</th><th></th></tr></thead>
                <tbody>
                  {ajustes.map((j) => (
                    <tr key={j.id} className={j.anulado ? "opacity-50" : ""}>
                      <td className="whitespace-nowrap"><a className="text-marca-700 hover:underline" href={`/api/ajustes-chofer/${j.id}/pdf`} target="_blank">{numeroComprobante("AJUSTE_CHOFER", j.numero)}</a></td>
                      <td>{fecha(j.fecha)}</td><td>{j.tipo === "A_FAVOR" ? "A favor" : "En contra"}</td><td>{j.concepto}</td>
                      <td className="text-right">{j.tipo === "A_FAVOR" ? "" : "− "}{pesos(j.importe)}</td>
                      <td>{j.anulado ? "—" : tienePermiso(u, "cuenta_corriente_choferes.crear") ? (
                        <form action={imputacionAjusteAccion.bind(null, choferId, j.id)} className="flex gap-1">
                          <select name="imputacion" defaultValue={j.imputacion ?? ""} className={`input !py-1 w-48 text-xs ${j.imputacion ? "" : "!border-amber-400"}`} aria-label="Va a"><option value="">Sin clasificar</option>{Object.entries(IMPUTACIONES_AJUSTE).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
                          <button className="text-xs text-marca-700 hover:underline">Guardar</button>
                        </form>
                      ) : j.imputacion ? IMPUTACIONES_AJUSTE[j.imputacion] : <Insignia color="amber">Sin clasificar</Insignia>}</td>
                      <td>{j.anulado ? <Insignia color="red">Anulado</Insignia> : j.pago ? <Link className="text-marca-700 hover:underline" href={`/pagos-choferes/${j.pago.id}`}>En {numeroComprobante("PAGO_CHOFER", j.pago.numero)}</Link> : <Insignia color="amber">Pendiente</Insignia>}</td>
                      <td className="text-right">{!j.anulado && !j.pagoId && tienePermiso(u, "cuenta_corriente_choferes.anular") && (
                        <form action={anularAjusteAccion.bind(null, choferId, j.id)} className="flex justify-end gap-1"><input name="motivo" placeholder="Motivo" className="input !py-1 w-32 text-xs" required /><button className="text-xs text-red-700 hover:underline">Anular</button></form>
                      )}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </section>

      <section className="tarjeta overflow-x-auto p-4">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h3 className="text-sm font-semibold">Cuenta corriente</h3>
          <form className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="chofer" value={choferId} />
            {accion && <input type="hidden" name="accion" value={accion} />}
            <label><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={sDesde} className="input w-auto" /></label>
            <label><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={sHasta} className="input w-auto" /></label>
            <button className="btn-secundario">Filtrar</button>
          </form>
        </div>
        {cc.movimientos.length === 0 && !desde ? <Vacio>Sin movimientos todavía.</Vacio> : (
          <SumaSeleccion>
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Comprobante</th><th>Detalle</th><th className="text-right">Importe</th><th className="text-right">Saldo</th></tr></thead>
            <tbody>
              {desde && <tr><td colSpan={5} className="text-gray-600">Saldo anterior al {fecha(desde)}</td><td className="text-right font-medium">{pesos(cc.saldoAnterior)}</td></tr>}
              {cc.movimientos.map((m) => (
                <tr key={m.clave} data-suma-clave={m.clave} data-suma-importe={m.importe.toString()} className="cursor-default">
                  <td className="whitespace-nowrap">{fecha(m.fecha)}</td>
                  <td><Insignia color={TIPO[m.tipo].c}>{TIPO[m.tipo].t}</Insignia></td>
                  <td className="whitespace-nowrap">{m.href ? <Link className="text-marca-700 hover:underline" href={m.href}>{m.comprobante}</Link> : m.comprobante}</td>
                  <td>{m.descripcion}</td>
                  <td className={`text-right ${m.importe.isNegative() ? "text-red-700" : ""}`}>{pesos(m.importe)}</td>
                  <td className="text-right font-medium">{pesos(m.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </SumaSeleccion>
        )}
      </section>
    </div>
  );
}
