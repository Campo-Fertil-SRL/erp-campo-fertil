import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { MEDIOS, nombreComprobante, numeroRecibo, type Medio } from "@/lib/finanzas/calculos";
import { pendientesVenta } from "@/lib/finanzas/ventas";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { AnularConMotivo, ImputarSaldo } from "@/components/finanzas/Acciones";
import { anularCobranzaAccion, imputarCobranzaAccion } from "../../finanzas-acciones";

export const metadata = { title: "Cobranza" };

export default async function DetalleCobranza({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const u = await requerirPermisoPagina("cobranzas.ver");
  const id = Number((await params).id);
  const sp = await searchParams;
  const c = Number.isInteger(id) ? await prisma.cobranza.findUnique({ where: { id }, include: { cliente: true, medios: { include: { cuenta: true } }, imputaciones: { include: { comprobante: true } } } }) : null;
  if (!c) notFound();
  const libre = Number(c.importe) - c.imputaciones.reduce((t, i) => t + Number(i.importe), 0);
  const pend = !c.anulada && libre > 0.004 && tienePermiso(u, "cobranzas.crear") ? (await pendientesVenta({ clienteId: c.clienteId })).filter((p) => p.pendiente.gt(0)) : [];
  const f = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : null);
  return (
    <>
      <Encabezado titulo={`Cobranza ${numeroRecibo(c.numero)}`} subtitulo={`${c.cliente.razonSocial} · ${fecha(c.fecha)}`} volver="/cobranzas">
        {c.anulada && <span className="self-center"><Insignia color="red">Anulada</Insignia></span>}
      </Encabezado>
      {sp.ok && <Aviso>Cobranza registrada. Los importes ya entraron a sus cajas y bancos.</Aviso>}
      {c.anulada && <Aviso tipo="error">Anulada: {c.motivoAnulacion}</Aviso>}
      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        <section className="tarjeta p-4 text-sm">
          <h2 className="mb-2 font-semibold">Medios · total {pesos(c.importe)}</h2>
          <ul className="space-y-1">{c.medios.map((m) => <li key={m.id}>{MEDIOS[m.medio as Medio] ?? m.medio}: <b>{pesos(m.importe)}</b>{m.cuenta && <> → <Link className="text-marca-700 hover:underline" href={`/tesoreria/${m.cuenta.id}`}>{m.cuenta.nombre}</Link></>}{m.referencia && <span className="text-gray-500"> · {m.referencia}</span>}{m.fechaDiferida && <span className="text-gray-500"> · cobro {fecha(m.fechaDiferida)}</span>}</li>)}</ul>
          {c.observaciones && <p className="mt-2 text-gray-500">{c.observaciones}</p>}
        </section>
        <section className="tarjeta p-4 text-sm">
          <h2 className="mb-2 font-semibold">Imputado a</h2>
          {c.imputaciones.length === 0 ? <p className="text-gray-500">Nada: todo a cuenta.</p> : <ul className="space-y-1">{c.imputaciones.map((i) => <li key={i.id}><Link className="text-marca-700 hover:underline" href={`/facturas/${i.comprobanteId}`}>{nombreComprobante(i.comprobante)}</Link>: {pesos(i.importe)}</li>)}</ul>}
          {libre > 0.004 && <p className="mt-2 font-medium text-amber-700">A cuenta (sin imputar): {pesos(libre)}</p>}
        </section>
      </div>
      {pend.length > 0 && (
        <section className="tarjeta mb-5 overflow-x-auto p-4">
          <h2 className="mb-2 font-semibold">Imputar el saldo a cuenta</h2>
          <ImputarSaldo accion={imputarCobranzaAccion.bind(null, c.id)} libre={libre} pendientes={pend.map((p) => ({ id: p.comprobante.id, nombre: nombreComprobante(p.comprobante), fecha: f(p.comprobante.fecha)!, vencimiento: f(p.comprobante.vencimiento), total: p.comprobante.total.toString(), pendiente: p.pendiente.toString(), tipo: p.comprobante.tipo }))} />
        </section>
      )}
      {!c.anulada && tienePermiso(u, "cobranzas.anular") && <AnularConMotivo accion={anularCobranzaAccion.bind(null, c.id)} etiqueta="Anular cobranza" aclaracion="Las facturas imputadas vuelven a quedar pendientes y se anulan sus movimientos de caja y bancos (ej. cheque rechazado)." />}
    </>
  );
}
