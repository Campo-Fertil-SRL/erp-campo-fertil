import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { MEDIOS, nombreComprobante, numeroOrdenPago, type Medio } from "@/lib/finanzas/calculos";
import { pendientesCompra } from "@/lib/finanzas/proveedores";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { AnularConMotivo, ImputarSaldo } from "@/components/finanzas/Acciones";
import { anularPagoAccion, imputarPagoAccion } from "../../finanzas-acciones";

export const metadata = { title: "Pago" };

export default async function DetallePago({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const u = await requerirPermisoPagina("pagos.ver");
  const id = Number((await params).id);
  const sp = await searchParams;
  const p = Number.isInteger(id) ? await prisma.pago.findUnique({ where: { id }, include: { proveedor: true, medios: { include: { cuenta: true } }, imputaciones: { include: { comprobante: true } } } }) : null;
  if (!p) notFound();
  const libre = Number(p.importe) - p.imputaciones.reduce((t, i) => t + Number(i.importe), 0);
  const pend = !p.anulado && libre > 0.004 && tienePermiso(u, "pagos.crear") ? (await pendientesCompra({ proveedorId: p.proveedorId })).filter((x) => x.pendiente.gt(0)) : [];
  const f = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : null);
  return (
    <>
      <Encabezado titulo={`Pago ${numeroOrdenPago(p.numero)}`} subtitulo={`${p.proveedor.razonSocial} · ${fecha(p.fecha)}`} volver="/pagos">
        {p.anulado && <span className="self-center"><Insignia color="red">Anulado</Insignia></span>}
      </Encabezado>
      {sp.ok && <Aviso>Pago registrado. Los importes ya salieron de sus cajas y bancos.</Aviso>}
      {p.anulado && <Aviso tipo="error">Anulado: {p.motivoAnulacion}</Aviso>}
      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        <section className="tarjeta p-4 text-sm">
          <h2 className="mb-2 font-semibold">Medios · total {pesos(p.importe)}</h2>
          <ul className="space-y-1">{p.medios.map((m) => <li key={m.id}>{MEDIOS[m.medio as Medio] ?? m.medio}: <b>{pesos(m.importe)}</b>{m.cuenta && <> ← <Link className="text-marca-700 hover:underline" href={`/tesoreria/${m.cuenta.id}`}>{m.cuenta.nombre}</Link></>}{m.referencia && <span className="text-gray-500"> · {m.referencia}</span>}{m.fechaDiferida && <span className="text-gray-500"> · vence {fecha(m.fechaDiferida)}</span>}</li>)}</ul>
          {p.observaciones && <p className="mt-2 text-gray-500">{p.observaciones}</p>}
        </section>
        <section className="tarjeta p-4 text-sm">
          <h2 className="mb-2 font-semibold">Imputado a</h2>
          {p.imputaciones.length === 0 ? <p className="text-gray-500">Nada: todo como anticipo.</p> : <ul className="space-y-1">{p.imputaciones.map((i) => <li key={i.id}><Link className="text-marca-700 hover:underline" href={`/facturas-proveedores/${i.comprobanteId}`}>{nombreComprobante(i.comprobante)}</Link>: {pesos(i.importe)}</li>)}</ul>}
          {libre > 0.004 && <p className="mt-2 font-medium text-amber-700">Anticipo sin imputar: {pesos(libre)}</p>}
        </section>
      </div>
      {pend.length > 0 && (
        <section className="tarjeta mb-5 overflow-x-auto p-4">
          <h2 className="mb-2 font-semibold">Imputar el anticipo</h2>
          <ImputarSaldo accion={imputarPagoAccion.bind(null, p.id)} libre={libre} pendientes={pend.map((x) => ({ id: x.comprobante.id, nombre: nombreComprobante(x.comprobante), fecha: f(x.comprobante.fecha)!, vencimiento: f(x.comprobante.vencimiento), total: x.comprobante.total.toString(), pendiente: x.pendiente.toString(), tipo: x.comprobante.tipo }))} />
        </section>
      )}
      {!p.anulado && tienePermiso(u, "pagos.anular") && <AnularConMotivo accion={anularPagoAccion.bind(null, p.id)} etiqueta="Anular pago" aclaracion="Las facturas imputadas vuelven a quedar pendientes y se anulan sus movimientos de caja y bancos." />}
    </>
  );
}
