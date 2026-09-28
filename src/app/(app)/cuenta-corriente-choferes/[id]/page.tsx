import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { numeroLiquidacion } from "@/lib/liquidaciones";
import { numeroComprobante } from "@/lib/talonarios";
import { extractoChofer, pendientesDePago, pendienteDeLiquidar, MEDIOS_PAGO_CHOFER } from "@/lib/choferes/cuentaCorriente";
import { opcionesCuentas } from "@/lib/finanzas/consultas";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { FormPagar } from "./FormPagar";
import { adelantoAccion, ajusteAccion, anularAjusteAccion, liquidarAccion, pagarAccion } from "../acciones";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const aFecha = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
const TIPO: Record<string, { t: string; c: string }> = { LIQUIDACION: { t: "Liquidación", c: "green" }, AJUSTE_FAVOR: { t: "Ajuste a favor", c: "green" }, AJUSTE_CONTRA: { t: "Ajuste en contra", c: "orange" }, ADELANTO: { t: "Adelanto", c: "amber" }, PAGO: { t: "Pago", c: "blue" } };

export default async function CuentaCorrienteChofer({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; desde?: string; hasta?: string }> }) {
  const u = await requerirPermisoPagina("cuenta_corriente_choferes.ver");
  const id = Number((await params).id);
  const chofer = Number.isInteger(id) ? await prisma.chofer.findUnique({ where: { id } }) : null;
  if (!chofer) notFound();
  const sp = await searchParams;
  const desde = aFecha(sp.desde), hasta = aFecha(sp.hasta);
  const [cc, pend, porLiquidar, ajustes] = await Promise.all([extractoChofer(id, desde, hasta), pendientesDePago(id), pendienteDeLiquidar(id), prisma.ajusteChofer.findMany({ where: { choferId: id }, orderBy: { fecha: "desc" }, take: 50, include: { pago: true } })]);
  const cuentas = tienePermiso(u, "tesoreria.ver") ? await opcionesCuentas() : [];
  const qs = new URLSearchParams(Object.entries({ desde: sp.desde ?? "", hasta: sp.hasta ?? "" }).filter(([, v]) => v)).toString();
  const items = [
    ...pend.liquidaciones.map((l) => ({ id: l.id, tipo: "liquidacion" as const, texto: `Liquidación ${numeroLiquidacion(l.numero)} (${fecha(l.desde)} al ${fecha(l.hasta)})${l.estado === "REVISADA" ? " · revisada" : ""}`, importe: Number(l.total) })),
    ...pend.ajustes.map((j) => ({ id: j.id, tipo: "ajuste" as const, texto: `Ajuste ${numeroComprobante("AJUSTE_CHOFER", j.numero)} ${j.tipo === "A_FAVOR" ? "a favor" : "en contra"}: ${j.concepto}`, importe: j.tipo === "A_FAVOR" ? Number(j.importe) : -Number(j.importe) })),
    ...pend.adelantos.map((a) => ({ id: a.id, tipo: "adelanto" as const, texto: `Adelanto ${numeroComprobante("ADELANTO", a.numero)} del ${fecha(a.fecha)}: ${a.concepto}`, importe: -Number(a.importe) })),
  ];
  return (
    <>
      <Encabezado titulo={`Cuenta corriente · ${chofer.apellido}, ${chofer.nombre}`} subtitulo={`Saldo: ${pesos(cc.saldo)} ${cc.saldo.isNegative() ? "(en contra del chofer)" : cc.saldo.gt(0) ? "(a pagar al chofer)" : ""}`} volver="/cuenta-corriente-choferes">
        <a className="btn-secundario" href={`/api/cuenta-corriente-choferes/${id}/pdf${qs ? `?${qs}` : ""}`} target="_blank">Descargar PDF</a>
      </Encabezado>
      {sp.ok && <Aviso tipo={sp.ok.startsWith("Error") ? "error" : "ok"}>{sp.ok}</Aviso>}

      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        <section className="tarjeta p-4">
          <h2 className="mb-2 text-sm font-semibold">1. Liquidación</h2>
          {porLiquidar.viajes > 0 ? (
            <p className="text-sm">Hay <b>{porLiquidar.viajes} viaje(s) finalizado(s) sin liquidar</b> (desde el {fecha(porLiquidar.desde)}) · comisión estimada <b>{pesos(porLiquidar.comisionEstimada)}</b>.</p>
          ) : <p className="text-sm text-gray-600">No hay viajes finalizados pendientes de liquidar.</p>}
          {porLiquidar.borradores.length > 0 && <p className="mt-1 text-sm text-orange-700">En preparación (borrador): {porLiquidar.borradores.map((b, i) => <span key={b.id}>{i ? ", " : ""}<Link className="underline" href={`/liquidaciones/${b.id}`}>{numeroLiquidacion(b.numero)} ({pesos(b.total)})</Link></span>)}. Marcala como revisada para que pase a esta cuenta.</p>}
          {porLiquidar.viajes > 0 && tienePermiso(u, "liquidaciones.crear") && <form action={liquidarAccion.bind(null, id)} className="mt-3"><button className="btn-primario">Hacer la liquidación</button></form>}
          <p className="mt-2 text-xs text-gray-500">La liquidación aparece en esta cuenta cuando está <b>revisada</b> (o aprobada) y se paga desde acá abajo.</p>
        </section>
        {tienePermiso(u, "adelantos.crear") && (
          <section className="tarjeta p-4">
            <h2 className="mb-2 text-sm font-semibold">2. Adelanto</h2>
            <form action={adelantoAccion.bind(null, id)} className="grid gap-2 sm:grid-cols-2">
              <input type="date" name="fecha" defaultValue={iso(new Date())} className="input" aria-label="Fecha" required />
              <input name="importe" inputMode="decimal" placeholder="Importe $" className="input" required />
              <input name="concepto" placeholder="Concepto (ej. anticipo, combustible)" className="input sm:col-span-2" required maxLength={200} />
              <select name="medio" className="input" aria-label="Medio"><option>Efectivo</option><option>Transferencia</option><option>Otro</option></select>
              <button className="btn-secundario">Registrar adelanto</button>
            </form>
            <p className="mt-2 text-xs text-gray-500">Resta del saldo del chofer y se descuenta al pagarle.</p>
          </section>
        )}
      </div>

      {tienePermiso(u, "pagos_choferes.crear") && (
        <section className="tarjeta mb-5 overflow-x-auto p-4">
          <h2 className="mb-2 text-sm font-semibold">3. Pago: elegí qué liquidaciones y ajustes pagar y qué adelantos descontar</h2>
          {items.length === 0 ? <Vacio>No hay nada pendiente de pago. Las liquidaciones aparecen acá cuando están revisadas o aprobadas.</Vacio> : <FormPagar accion={pagarAccion.bind(null, id)} items={items} cuentas={cuentas} medios={MEDIOS_PAGO_CHOFER} hoy={iso(new Date())} />}
        </section>
      )}

      <section className="tarjeta mb-5 overflow-x-auto p-4">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-sm font-semibold">Movimientos</h2>
          <form className="flex flex-wrap items-end gap-2">
            <label><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={sp.desde} className="input w-auto" /></label>
            <label><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={sp.hasta} className="input w-auto" /></label>
            <button className="btn-secundario">Filtrar</button>
          </form>
        </div>
        {cc.movimientos.length === 0 && !desde ? <Vacio>Sin movimientos todavía.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Comprobante</th><th>Detalle</th><th className="text-right">Importe</th><th className="text-right">Saldo</th></tr></thead>
            <tbody>
              {desde && <tr><td colSpan={5} className="text-gray-600">Saldo anterior al {fecha(desde)}</td><td className="text-right font-medium">{pesos(cc.saldoAnterior)}</td></tr>}
              {cc.movimientos.map((m) => (
                <tr key={m.clave}>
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
        )}
      </section>

      <section className="tarjeta p-4">
        <h2 className="mb-2 text-sm font-semibold">Ajustes</h2>
        {tienePermiso(u, "cuenta_corriente_choferes.crear") && (
          <form action={ajusteAccion.bind(null, id)} className="mb-4 grid gap-2 sm:grid-cols-[auto_auto_2fr_1fr_auto]">
            <select name="tipo" className="input" aria-label="Tipo de ajuste"><option value="A_FAVOR">A favor del chofer (+)</option><option value="EN_CONTRA">En contra del chofer (−)</option></select>
            <input type="date" name="fecha" defaultValue={iso(new Date())} className="input" aria-label="Fecha" required />
            <input name="concepto" placeholder="Concepto (ej. premio, faltante de carga, multa)" className="input" required maxLength={300} />
            <input name="importe" inputMode="decimal" placeholder="Importe $" className="input" required />
            <button className="btn-secundario">Agregar ajuste</button>
          </form>
        )}
        {ajustes.length === 0 ? <p className="text-sm text-gray-500">Sin ajustes.</p> : (
          <table className="tabla">
            <thead><tr><th>N°</th><th>Fecha</th><th>Tipo</th><th>Concepto</th><th className="text-right">Importe</th><th>Situación</th><th></th></tr></thead>
            <tbody>
              {ajustes.map((j) => (
                <tr key={j.id} className={j.anulado ? "opacity-50" : ""}>
                  <td className="whitespace-nowrap"><a className="text-marca-700 hover:underline" href={`/api/ajustes-chofer/${j.id}/pdf`} target="_blank">{numeroComprobante("AJUSTE_CHOFER", j.numero)}</a></td>
                  <td>{fecha(j.fecha)}</td><td>{j.tipo === "A_FAVOR" ? "A favor" : "En contra"}</td><td>{j.concepto}</td>
                  <td className="text-right">{j.tipo === "A_FAVOR" ? "" : "− "}{pesos(j.importe)}</td>
                  <td>{j.anulado ? <Insignia color="red">Anulado</Insignia> : j.pago ? <Link className="text-marca-700 hover:underline" href={`/pagos-choferes/${j.pago.id}`}>En {numeroComprobante("PAGO_CHOFER", j.pago.numero)}</Link> : <Insignia color="amber">Pendiente</Insignia>}</td>
                  <td className="text-right">{!j.anulado && !j.pagoId && tienePermiso(u, "cuenta_corriente_choferes.anular") && (
                    <form action={anularAjusteAccion.bind(null, id, j.id)} className="flex justify-end gap-1"><input name="motivo" placeholder="Motivo" className="input !py-1 w-32 text-xs" required /><button className="text-xs text-red-700 hover:underline">Anular</button></form>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
