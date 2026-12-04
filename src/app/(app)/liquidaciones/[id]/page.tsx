import { toneladasDescarga } from "@/lib/viajes/calculos";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, fechaHora, num, pesos } from "@/lib/formato";
import { infoLiquidacion, numeroLiquidacion, puedePasar } from "@/lib/liquidaciones";
import { numeroComprobante } from "@/lib/talonarios";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { HistorialAuditoria } from "@/components/HistorialAuditoria";
import { opcionesCuentas } from "@/lib/finanzas/consultas";
import { actualizarAccion, estadoAccion, quitarItemAccion } from "../acciones";

const BASE: Record<string, string> = { PORCENTAJE_TARIFA: "% s/tarifa", FACTURACION: "% fact.", TONELADA: "$/t", KM: "$/km", VIAJE: "$/viaje" };
const TIPO: Record<string, string> = { SUELDO: "Sueldo", VIATICO: "Viático", ADICIONAL: "Adicional", DESCUENTO: "Descuento", ADELANTO: "Adelanto" };
const BOTON: Record<string, { texto: string; permiso: string | string[]; clase: string }> = {
  REVISADA: { texto: "Marcar como revisada", permiso: "liquidaciones.revisar", clase: "btn-primario" },
  BORRADOR: { texto: "Volver a borrador", permiso: ["liquidaciones.revisar", "liquidaciones.aprobar"], clase: "btn-secundario" },
  APROBADA: { texto: "Aprobar", permiso: "liquidaciones.aprobar", clase: "btn-primario" },
  PAGADA: { texto: "Registrar pago", permiso: "liquidaciones.liquidar", clase: "btn-primario" },
  ANULADA: { texto: "Anular", permiso: "liquidaciones.anular", clase: "btn-peligro" },
};

export default async function DetalleLiquidacion({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const u = await requerirPermisoPagina("liquidaciones.ver");
  const id = Number((await params).id);
  const l = Number.isInteger(id) ? await prisma.liquidacion.findUnique({ where: { id }, include: { chofer: true, pago: true, items: { orderBy: [{ fecha: "asc" }, { id: "asc" }] }, historial: { include: {}, orderBy: { fecha: "asc" } } } }) : null;
  if (!l) notFound();
  const ok = (await searchParams).ok;
  const usuarios = await prisma.usuario.findMany({ where: { id: { in: l.historial.map((h) => h.usuarioId ?? 0) } }, select: { id: true, nombre: true } });
  const borrador = l.estado === "BORRADOR" && tienePermiso(u, "liquidaciones.editar");
  const viajes = l.items.filter((i) => i.tipo === "VIAJE");
  // FB-218: el Rto / CTG de cada viaje liquidado
  const ctg = new Map((await prisma.viaje.findMany({ where: { id: { in: viajes.map((i) => i.viajeId).filter((x): x is number => !!x) } }, select: { id: true, cartaPorte: true, aforo: true, toneladasAforo: true, toneladasDestino: true } })).map((v) => [v.id, v]));
  const descarga = (viajeId: number | null) => { const v = viajeId ? ctg.get(viajeId) : null; return v ? toneladasDescarga(v) : { t: null, aforo: false }; }; // FB-318
  const otros = l.items.filter((i) => i.tipo !== "VIAJE");
  const cuentas = tienePermiso(u, "tesoreria.ver") ? await opcionesCuentas(u) : [];
  const siguientes = (["REVISADA", "BORRADOR", "APROBADA", "ANULADA"] as const).filter((e) => puedePasar(l.estado, e) && tienePermiso(u, BOTON[e].permiso));
  return (
    <>
      <Encabezado titulo={`Liquidación ${numeroLiquidacion(l.numero)}`} subtitulo={`${l.chofer.apellido}, ${l.chofer.nombre} · ${fecha(l.desde)} al ${fecha(l.hasta)}`} volver="/liquidaciones">
        <Insignia color={infoLiquidacion(l.estado).color}>{infoLiquidacion(l.estado).nombre}</Insignia>
        <a href={`/api/liquidaciones/${id}/pdf`} className="btn-secundario" target="_blank">Descargar PDF</a>
      </Encabezado>
      {ok && <Aviso tipo={ok.startsWith("Error") ? "error" : "ok"}>{ok}</Aviso>}
      {l.estado === "BORRADOR" && !l.chofer.porcentajeComision && l.chofer.modalidadLiquidacion !== "SUELDO_FIJO" && <Aviso tipo="error">El chofer no tiene <b>% de comisión</b> en su ficha: la comisión de los viajes queda en $ 0. Cargalo en la ficha del chofer y tocá <b>Actualizar montos</b>.</Aviso>}
      {l.estado === "BORRADOR" && <Aviso tipo="info">Si cargaste o cambiaste el % de comisión o el sueldo fijo del chofer o viajes del período después de crear esta liquidación, tocá <b>Actualizar montos</b>. La comisión es el <b>% de la ficha del chofer</b> sobre la <b>tarifa del chofer</b> de cada viaje (neta, sin IVA).</Aviso>}
      {l.estado === "REVISADA" && <Aviso tipo="info">Revisada: <b>espera la aprobación</b> de un usuario con permiso para aprobar liquidaciones. Ya figura en la <Link className="font-medium underline" href={`/cuenta-corriente-choferes?chofer=${l.choferId}`}>cuenta corriente del chofer</Link>, pero se puede pagar recién cuando esté aprobada. Para actualizar montos con datos cargados después, volvé la liquidación a Borrador.</Aviso>}
      {l.estado === "APROBADA" && !l.pago && <Aviso tipo="info">Aprobada: queda en la <Link className="font-medium underline" href={`/cuenta-corriente-choferes?chofer=${l.choferId}`}>cuenta corriente del chofer</Link>, desde donde se paga (junto con ajustes y descontando adelantos) con una orden de pago.</Aviso>}
      {l.pago && <Aviso tipo="ok">Pagada con la orden de pago <Link className="font-medium underline" href={`/pagos-choferes/${l.pago.id}`}>{numeroComprobante("PAGO_CHOFER", l.pago.numero)}</Link> el {fecha(l.pago.fecha)}.</Aviso>}
      {["APROBADA", "PAGADA"].includes(l.estado) && <Aviso tipo="info">Liquidación {infoLiquidacion(l.estado).nombre.toLowerCase()}: sus valores quedan congelados.</Aviso>}

      <section className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[["Viajes", `${l.cantidadViajes} · ${num(l.toneladas)} t`], ["Base de comisión (tarifa chofer neta)", pesos(l.facturacion)], ["Comisión", pesos(l.comision)], ["TOTAL A PAGAR", pesos(l.total)]].map(([t, v]) => (
          <div key={t} className="tarjeta p-4"><p className="text-xs uppercase text-gray-500">{t}</p><p className="text-xl font-semibold">{v}</p></div>
        ))}
      </section>

      <section className="tarjeta mb-5 overflow-x-auto p-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Viajes liquidados</h2>
          {borrador && <form action={actualizarAccion.bind(null, id)} title="Suma los viajes y adelantos pendientes del período y recalcula cada viaje con el % de comisión que tiene hoy la ficha del chofer (y su sueldo fijo)"><button className="btn-secundario !py-1.5 text-sm">Actualizar montos</button></form>}
        </div>
        <table className="tabla">
          <thead><tr><th>Fecha</th><th>Viaje</th><th>Rto / CTG</th><th className="text-right">t carga</th><th className="text-right">t descarga / aforo</th><th className="text-right">Tarifa chofer neta (base)</th><th className="text-right">Base</th><th className="text-right">Comisión</th><th></th></tr></thead>
          <tbody>
            {viajes.map((i) => (
              <tr key={i.id}>
                <td>{fecha(i.fecha)}</td><td>{i.viajeId ? <Link className="text-marca-700 hover:underline" href={`/viajes/${i.viajeId}`}>{i.descripcion}</Link> : i.descripcion}</td>
                <td className="whitespace-nowrap">{(i.viajeId && ctg.get(i.viajeId)?.cartaPorte) || "—"}</td>
                <td className="text-right">{num(i.toneladas)}</td><td className="whitespace-nowrap text-right">{(() => { const d = descarga(i.viajeId); return d.t ? <>{num(d.t)}{d.aforo && <span className="ml-1 text-xs text-gray-500">(aforo)</span>}</> : "—"; })()}</td><td className="text-right">{pesos(i.facturacion)}</td>
                <td className="text-right">{i.base ? `${num(i.valor)} ${BASE[i.base]}` : "—"}</td><td className="text-right font-medium">{pesos(i.importe)}</td>
                <td className="text-right">{borrador && <form action={quitarItemAccion.bind(null, id, i.id)}><button className="text-xs text-red-700 hover:underline">Quitar</button></form>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="grid gap-5 lg:grid-cols-3">
        <section className="tarjeta p-4 text-sm lg:col-span-2">
          {/* FB-065: adelantos, adicionales y descuentos no van en la liquidación: se cargan en la cuenta corriente del
              chofer (adelantos y ajustes) y se ven en la orden de pago. Acá solo quedan sueldo fijo y viáticos de los viajes. */}
          {otros.length > 0 && (
            <>
              <h2 className="mb-2 font-semibold">Sueldo fijo y viáticos</h2>
              <table className="tabla mb-3"><tbody>{otros.map((i) => (
                <tr key={i.id}><td>{fecha(i.fecha)}</td><td>{TIPO[i.tipo]}: {i.descripcion}</td><td className={`text-right ${Number(i.importe) < 0 ? "text-red-700" : ""}`}>{pesos(i.importe)}</td>
                  <td className="text-right">{borrador && i.manual && <form action={quitarItemAccion.bind(null, id, i.id)}><button className="text-xs text-red-700 hover:underline">Quitar</button></form>}</td></tr>
              ))}</tbody></table>
            </>
          )}
          <p className="text-gray-600">Los <b>adelantos</b> y los <b>ajustes</b> (adicionales o descuentos) se cargan en la <Link className="font-medium text-marca-700 underline" href={`/cuenta-corriente-choferes?chofer=${l.choferId}`}>cuenta corriente del chofer</Link> y se descuentan o suman en la <b>orden de pago</b>, donde queda el detalle.</p>
        </section>
        <section className="tarjeta p-4 text-sm">
          <h2 className="mb-2 font-semibold">Total</h2>
          <table className="w-full"><tbody>
            {Number(l.sueldo) > 0 && <tr><td>Sueldo fijo</td><td className="text-right">{pesos(l.sueldo)}</td></tr>}
            <tr><td>{Number(l.sueldo) > 0 ? "+ " : ""}Comisión por viajes</td><td className="text-right">{pesos(l.comision)}</td></tr>
            {Number(l.viaticos) !== 0 && <tr><td>+ Viáticos</td><td className="text-right">{pesos(l.viaticos)}</td></tr>}
            {Number(l.adicionales) !== 0 && <tr><td>+ Adicionales</td><td className="text-right">{pesos(l.adicionales)}</td></tr>}
            {Number(l.descuentos) !== 0 && <tr><td>− Descuentos</td><td className="text-right">{pesos(l.descuentos)}</td></tr>}
            {Number(l.adelantos) !== 0 && <tr><td>− Adelantos</td><td className="text-right">{pesos(l.adelantos)}</td></tr>}
            <tr className="border-t text-base font-semibold"><td className="pt-1">Total de la liquidación</td><td className="pt-1 text-right">{pesos(l.total)}</td></tr>
          </tbody></table>
          {l.fechaPago && <p className="mt-2 text-green-700">Pagada el {fecha(l.fechaPago)}{l.medioPago ? ` (${l.medioPago})` : ""}</p>}
        </section>
      </div>

      {siguientes.length > 0 && (
        <section className="tarjeta mt-5 space-y-3 p-4">
          <h2 className="text-sm font-semibold">Estado</h2>
          <div className="flex flex-wrap gap-3">
            {siguientes.map((e) => (
              <form key={e} action={estadoAccion.bind(null, id)} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="estado" value={e} />
                {e === "ANULADA" && <input name="observacion" placeholder="Motivo de anulación" className="input w-56" required />}
                <button className={BOTON[e].clase}>{BOTON[e].texto}</button>
              </form>
            ))}
          </div>
          {l.estado !== "ANULADA" && <p className="text-xs text-gray-500">Anular libera los viajes y adelantos para que puedan liquidarse de nuevo.</p>}
        </section>
      )}

      <section className="tarjeta mt-5 p-4 text-sm">
        <h2 className="mb-2 font-semibold">Historial</h2>
        <ul className="space-y-1">{l.historial.map((h) => <li key={h.id}><span className="text-gray-500">{fechaHora(h.fecha)}</span> <Insignia color={infoLiquidacion(h.estado).color}>{infoLiquidacion(h.estado).nombre}</Insignia> {usuarios.find((x) => x.id === h.usuarioId)?.nombre ?? ""}{h.observacion ? ` — ${h.observacion}` : ""}</li>)}</ul>
      </section>
      {tienePermiso(u, "auditoria.ver") && <HistorialAuditoria modulos={["liquidaciones"]} registroId={id} />}
    </>
  );
}
