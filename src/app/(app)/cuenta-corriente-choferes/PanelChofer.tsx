import Link from "next/link";
import { tienePermiso } from "@/lib/auth";
import type { UsuarioSesion } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { numeroLiquidacion } from "@/lib/liquidaciones";
import { numeroComprobante } from "@/lib/talonarios";
import { extractoChofer, soloPendiente, pendientesDePago, pendienteDeLiquidar, renglonALiquidar, MEDIOS_PAGO_CHOFER, IMPUTACIONES_AJUSTE } from "@/lib/choferes/cuentaCorriente";
import { opcionesCuentas } from "@/lib/finanzas/consultas";
import { Insignia, Vacio } from "@/components/ui";
import { FormPagar } from "./FormPagar";
import { anularAdelantoAccion } from "../liquidaciones/acciones";
import { adelantoAccion, ajusteAccion, anularAjusteAccion, imputacionAjusteAccion, liquidarAccion, pagarAccion } from "./acciones";
import { CampoMonto } from "@/components/CampoMonto";
import { SumaSeleccion } from "@/components/SumaSeleccion";
import { SelectAutoGuardar } from "@/components/SelectAutoGuardar";
import { RadioAutoEnviar } from "@/components/RadioAutoEnviar";
import { Decimal } from "decimal.js";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const aFecha = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
const TIPO: Record<string, { t: string; c: string }> = { A_LIQUIDAR: { t: "A liquidar", c: "gray" }, LIQUIDACION: { t: "Liquidación", c: "green" }, AJUSTE_FAVOR: { t: "Ajuste a favor", c: "green" }, AJUSTE_CONTRA: { t: "Ajuste en contra", c: "orange" }, ADELANTO: { t: "Adelanto", c: "amber" }, PAGO: { t: "Pago", c: "blue" } };
export type AccionPanel = "liquidacion" | "adelanto" | "pago" | "ajuste";

/** Cuenta corriente del chofer elegido, al costado de la lista (FB-042), con los botones de liquidación, adelanto y pago. */
export async function PanelChofer({ u, choferId, accion, desde: sDesde, hasta: sHasta, ver, mostrar }: { u: UsuarioSesion; choferId: number; accion: AccionPanel | null; desde?: string; hasta?: string; ver?: string; mostrar?: string }) {
  const chofer = await prisma.chofer.findUnique({ where: { id: choferId } });
  if (!chofer) return <div className="tarjeta p-4"><Vacio>El chofer no existe.</Vacio></div>;
  const desde = aFecha(sDesde), hasta = aFecha(sHasta);
  const [cc, pend, porLiquidar, imputaciones] = await Promise.all([
    extractoChofer(choferId, desde, hasta), pendientesDePago(choferId), pendienteDeLiquidar(choferId),
    prisma.ajusteChofer.findMany({ where: { choferId, anulado: false }, select: { id: true, imputacion: true } }),
  ]);
  // FB-136: por defecto solo lo pendiente de pago (liquidaciones a pagar, ajustes y adelantos sin orden de pago), con
  // su propio saldo acumulado; «Todo» muestra la cuenta corriente completa
  const todo = mostrar === "todo";
  if (!todo) cc.movimientos = soloPendiente(cc.movimientos, pend);
  // FB-353: al final, con la fecha de hoy, lo que falta liquidar (informativo)
  const aLiquidar = await renglonALiquidar(choferId, cc.movimientos.at(-1)?.saldo ?? (todo ? cc.saldoAnterior : new Decimal(0)), hasta);
  // Ajustes sin clasificar del chofer: se avisa y se clasifican en la pantalla Ajustes (FB-119)
  const vaA = new Map(imputaciones.map((j) => [`j${j.id}`, j.imputacion ?? ""]));
  const sinClasificar = imputaciones.filter((j) => vaA.get(`j${j.id}`) === "").map((j) => j.id);
  // FB-112: los botones solo cargan uno nuevo; un adelanto o ajuste ya hecho se abre desde su renglón de la cuenta
  // corriente («ver»), para anularlo o (los ajustes) clasificarlo
  const verId = Number(ver?.slice(1));
  const adelanto = ver?.startsWith("a") && verId ? await prisma.adelantoChofer.findFirst({ where: { id: verId, choferId }, include: { pago: true, liquidacion: true } }) : null;
  const ajuste = ver?.startsWith("j") && verId ? await prisma.ajusteChofer.findFirst({ where: { id: verId, choferId }, include: { pago: true } }) : null;
  const cuentas = accion === "pago" && tienePermiso(u, "tesoreria.ver") ? await opcionesCuentas(u) : [];
  const base = (extra: Record<string, string | undefined>) => `/cuenta-corriente-choferes?${new URLSearchParams(Object.entries({ chofer: String(choferId), desde: sDesde, hasta: sHasta, mostrar: todo ? "todo" : undefined, ...extra }).filter((e): e is [string, string] => !!e[1])).toString()}`;
  const qsPdf = new URLSearchParams(Object.entries({ desde: sDesde ?? "", hasta: sHasta ?? "", mostrar: todo ? "todo" : "" }).filter(([, v]) => v)).toString();
  const items = [
    ...pend.liquidaciones.map((l) => ({ id: l.id, tipo: "liquidacion" as const, texto: `Liquidación ${numeroLiquidacion(l.numero)} (${fecha(l.desde)} al ${fecha(l.hasta)})`, importe: Number(l.total), fecha: iso(l.hasta) })),
    ...pend.ajustes.map((j) => ({ id: j.id, tipo: "ajuste" as const, texto: `Ajuste ${numeroComprobante("AJUSTE_CHOFER", j.numero)} ${j.tipo === "A_FAVOR" ? "a favor" : "en contra"}: ${j.concepto}`, importe: j.tipo === "A_FAVOR" ? Number(j.importe) : -Number(j.importe), fecha: iso(j.fecha) })),
    ...pend.adelantos.map((a) => ({ id: a.id, tipo: "adelanto" as const, texto: `Adelanto ${numeroComprobante("ADELANTO", a.numero)}: ${a.concepto}`, importe: -Number(a.importe), fecha: iso(a.fecha) })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const botones: { a: AccionPanel; texto: string; permiso: string }[] = [
    { a: "adelanto", texto: "Adelanto", permiso: "adelantos.crear" },
    { a: "pago", texto: "Pago", permiso: "pagos_choferes.crear" },
    { a: "ajuste", texto: "Ajuste", permiso: "cuenta_corriente_choferes.ver" },
  ];
  const listaLiq = (l: { id: number; numero: number; total: unknown }[]) => l.map((b, i) => <span key={b.id}>{i ? ", " : ""}<Link className="underline" href={`/liquidaciones/${b.id}`}>{numeroLiquidacion(b.numero)} ({pesos(b.total)})</Link></span>);

  return (
    <div className="min-w-0 space-y-4">
      <section className="tarjeta p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-marca-900">{chofer.apellido}, {chofer.nombre}</h2>
            <p className={`text-sm font-medium ${cc.saldo.isNegative() ? "text-red-700" : cc.saldo.gt(0) ? "text-green-700" : "text-gray-600"}`}>Saldo: {pesos(cc.saldo)} {cc.saldo.isNegative() ? "(en contra del chofer)" : cc.saldo.gt(0) ? "(a pagar al chofer)" : ""}</p>
          </div>
          <a className="btn-secundario !py-1.5 text-sm" href={`/api/cuenta-corriente-choferes/${choferId}/pdf${qsPdf ? `?${qsPdf}` : ""}`} target="_blank">Descargar PDF</a>
          <a className="btn-secundario !py-1.5 text-sm" href={`/api/cuenta-corriente-choferes/${choferId}/excel${qsPdf ? `?${qsPdf}` : ""}`}>Descargar Excel</a>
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
        {accion === "pago" && tienePermiso(u, "pagos_choferes.crear") && (
          <div className="mt-4 border-t border-gray-200 pt-4">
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
          </div>
        )}
      </section>

      {adelanto && (
        <section className="tarjeta p-4 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="font-semibold">Adelanto <a className="text-marca-700 hover:underline" href={`/api/adelantos/${adelanto.id}/pdf`} target="_blank">{numeroComprobante("ADELANTO", adelanto.numero)}</a> · {fecha(adelanto.fecha)} · {pesos(adelanto.importe)}</h3>
            <Link className="text-xs text-gray-500 hover:underline" href={base({})}>Cerrar ✕</Link>
          </div>
          <p className="mt-1">{adelanto.concepto}</p>
          <p className="mt-1">{adelanto.anulado ? <><Insignia color="red">Anulado</Insignia>{adelanto.motivoAnulacion ? <span className="ml-1 text-xs text-gray-600">{adelanto.motivoAnulacion}</span> : null}</> : adelanto.pago ? <Link className="text-marca-700 hover:underline" href={`/pagos-choferes/${adelanto.pago.id}`}>Descontado en {numeroComprobante("PAGO_CHOFER", adelanto.pago.numero)}</Link> : adelanto.liquidacion ? <Link className="text-marca-700 hover:underline" href={`/liquidaciones/${adelanto.liquidacion.id}`}>En {numeroLiquidacion(adelanto.liquidacion.numero)}</Link> : <Insignia color="amber">Pendiente</Insignia>}</p>
          {!adelanto.anulado && !adelanto.pagoId && !adelanto.liquidacionId && tienePermiso(u, "adelantos.anular") && (
            <form action={anularAdelantoAccion.bind(null, adelanto.id)} className="mt-3 flex flex-wrap gap-2">
              <input type="hidden" name="volver" value={base({ ver: `a${adelanto.id}` })} />
              <input name="motivo" placeholder="Motivo de la anulación" className="input w-72" required />
              <button className="btn-peligro">Anular adelanto</button>
            </form>
          )}
          {!adelanto.anulado && adelanto.pagoId && <p className="mt-2 text-xs text-gray-500">Para anularlo, anulá esa orden de pago.</p>}
        </section>
      )}

      {ajuste && (
        <section className="tarjeta p-4 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="font-semibold">Ajuste {ajuste.tipo === "A_FAVOR" ? "a favor" : "en contra"} <a className="text-marca-700 hover:underline" href={`/api/ajustes-chofer/${ajuste.id}/pdf`} target="_blank">{numeroComprobante("AJUSTE_CHOFER", ajuste.numero)}</a> · {fecha(ajuste.fecha)} · {ajuste.tipo === "A_FAVOR" ? "" : "− "}{pesos(ajuste.importe)}</h3>
            <Link className="text-xs text-gray-500 hover:underline" href={base({})}>Cerrar ✕</Link>
          </div>
          <p className="mt-1">{ajuste.concepto}</p>
          <p className="mt-1">{ajuste.anulado ? <><Insignia color="red">Anulado</Insignia>{ajuste.motivoAnulacion ? <span className="ml-1 text-xs text-gray-600">{ajuste.motivoAnulacion}</span> : null}</> : ajuste.pago ? <Link className="text-marca-700 hover:underline" href={`/pagos-choferes/${ajuste.pago.id}`}>En {numeroComprobante("PAGO_CHOFER", ajuste.pago.numero)}</Link> : <Insignia color="amber">Pendiente de pago</Insignia>}</p>
          {!ajuste.anulado && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span>Va a (resultado):</span>
              {tienePermiso(u, "cuenta_corriente_choferes.crear") ? (
                <form action={imputacionAjusteAccion.bind(null, choferId, ajuste.id)} className="flex gap-1">
                  <input type="hidden" name="ver" value={`j${ajuste.id}`} />
                  <SelectAutoGuardar key={ajuste.imputacion ?? ""} name="imputacion" defaultValue={ajuste.imputacion ?? ""} className={`input !py-1 w-56 ${ajuste.imputacion ? "" : "!border-amber-400"}`} aria-label="Va a"><option value="">Sin clasificar</option>{Object.entries(IMPUTACIONES_AJUSTE).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</SelectAutoGuardar>
                  <span className="self-center text-xs text-gray-500">se guarda al elegir</span>
                </form>
              ) : ajuste.imputacion ? IMPUTACIONES_AJUSTE[ajuste.imputacion] : <Insignia color="amber">Sin clasificar</Insignia>}
            </div>
          )}
          {!ajuste.anulado && !ajuste.pagoId && tienePermiso(u, "cuenta_corriente_choferes.anular") && (
            <form action={anularAjusteAccion.bind(null, choferId, ajuste.id)} className="mt-3 flex flex-wrap gap-2">
              <input type="hidden" name="ver" value={`j${ajuste.id}`} />
              <input name="motivo" placeholder="Motivo de la anulación" className="input w-72" required />
              <button className="btn-peligro">Anular ajuste</button>
            </form>
          )}
        </section>
      )}

      <section className="tarjeta p-4">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h3 className="text-sm font-semibold">Cuenta corriente{!todo && <span className="ml-1 font-normal text-gray-600">· solo lo pendiente de pago</span>}</h3>
          <form className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="chofer" value={choferId} />
            {accion && <input type="hidden" name="accion" value={accion} />}
            {ver && <input type="hidden" name="ver" value={ver} />}
            <fieldset className="flex items-center gap-3 self-center pb-1 text-sm">
              <label className="flex items-center gap-1"><RadioAutoEnviar name="mostrar" value="" defaultChecked={!todo} /> Solo pendiente</label>
              <label className="flex items-center gap-1"><RadioAutoEnviar name="mostrar" value="todo" defaultChecked={todo} /> Todo</label>
            </fieldset>
            <label><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={sDesde} className="input w-auto" /></label>
            <label><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={sHasta} className="input w-auto" /></label>
            <button className="btn-secundario">Filtrar</button>
          </form>
        </div>
        {sinClasificar.length > 0 && <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{sinClasificar.length} ajuste(s) de este chofer sin clasificar (no entran al resultado): aclará a qué van en <Link className="underline" href={`/ajustes-choferes?ver=sin&chofer=${choferId}`}>Ajustes</Link>.</p>}
        {cc.movimientos.length === 0 && !aLiquidar && !todo ? <Vacio>No tiene nada pendiente de pago{desde || hasta ? " en esas fechas" : ""}.</Vacio> : cc.movimientos.length === 0 && !aLiquidar && !desde ? <Vacio>Sin movimientos todavía.</Vacio> : (
          <SumaSeleccion>
          {/* Con su propia barra para subir y bajar y el encabezado fijo (FB-118) */}
          <div className="max-h-[70vh] overflow-auto rounded-md border border-gray-100">
          <table className="tabla [&_td]:px-2 [&_th]:px-2 [&_th]:sticky [&_th]:top-0 [&_th]:z-[1] [&_th]:bg-marca-50">
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Comprobante</th><th>Detalle</th><th className="text-right">Importe</th><th className="text-right">Saldo</th></tr></thead>
            <tbody>
              {desde && todo && <tr><td colSpan={5} className="text-gray-600">Saldo anterior al {fecha(desde)}</td><td className="text-right font-medium">{pesos(cc.saldoAnterior)}</td></tr>}
              {cc.movimientos.map((m) => (
                <tr key={m.clave} data-suma-clave={m.clave} data-suma-importe={m.importe.toString()} className="cursor-default">
                  <td className="whitespace-nowrap">{fecha(m.fecha)}</td>
                  <td><Insignia color={TIPO[m.tipo].c}>{TIPO[m.tipo].t}</Insignia></td>
                  <td className="whitespace-nowrap">{(() => {
                    // Adelantos y ajustes se abren acá mismo (FB-112): anular, clasificar, PDF
                    const href = m.href ?? (m.tipo === "ADELANTO" || m.tipo.startsWith("AJUSTE") ? base({ ver: m.clave }) : null);
                    return href ? <Link className={`text-marca-700 hover:underline ${ver === m.clave ? "font-semibold" : ""}`} href={href}>{m.comprobante}</Link> : m.comprobante;
                  })()}</td>
                  <td>{m.descripcion}</td>
                  <td className={`text-right ${m.importe.isNegative() ? "text-red-700" : ""}`}>{pesos(m.importe)}</td>
                  <td className="text-right font-medium">{pesos(m.saldo)}</td>
                </tr>
              ))}
              {aLiquidar && (
                <tr className="bg-gray-50 italic text-gray-700" data-suma-clave={aLiquidar.clave} data-suma-importe={aLiquidar.importe.toString()}>
                  <td className="whitespace-nowrap">{fecha(aLiquidar.fecha)}</td>
                  <td><Insignia color="gray">A liquidar</Insignia></td>
                  <td>—</td>
                  <td>{aLiquidar.descripcion}</td>
                  <td className="text-right">{pesos(aLiquidar.importe)}</td>
                  <td className="text-right font-medium">{pesos(aLiquidar.saldo)}</td>
                </tr>
              )}
            </tbody>
          </table>
          </div>
          </SumaSeleccion>
        )}
      </section>
    </div>
  );
}
