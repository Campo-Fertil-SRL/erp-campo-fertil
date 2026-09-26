import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { TIPOS_COMPROBANTE, nombreComprobante, numeroOrdenPago, type TipoComprobante } from "@/lib/finanzas/calculos";
import { numeroOrden } from "@/lib/compras/calculos";
import { nombreCentro } from "@/lib/costos/centros";
import { pendientesCompra } from "@/lib/finanzas/proveedores";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { AnularConMotivo } from "@/components/finanzas/Acciones";
import { anularComprobanteProveedorAccion } from "../../finanzas-acciones";

export const metadata = { title: "Factura de proveedor" };

export default async function DetalleFacturaProveedor({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; aviso?: string }> }) {
  const u = await requerirPermisoPagina("comprobantes_proveedores.ver");
  const id = Number((await params).id);
  const sp = await searchParams;
  const c = Number.isInteger(id) ? await prisma.comprobanteProveedor.findUnique({ where: { id }, include: { proveedor: true, ordenCompra: true, comprobanteAsociado: true, asociados: true, imputaciones: { include: { pago: true } } } }) : null;
  if (!c) notFound();
  const [p] = c.tipo !== "NOTA_CREDITO" && c.estado === "REGISTRADO" ? await pendientesCompra({ ids: [c.id] }) : [];
  return (
    <>
      <Encabezado titulo={nombreComprobante(c)} subtitulo={`${TIPOS_COMPROBANTE[c.tipo as TipoComprobante]?.nombre} de ${c.proveedor.razonSocial}`} volver="/facturas-proveedores">
        {c.estado === "ANULADO" ? <span className="self-center"><Insignia color="red">Anulado</Insignia></span> : p && p.pendiente.lte(0) ? <span className="self-center"><Insignia color="green">Pagada</Insignia></span> : null}
        {c.estado === "REGISTRADO" && p?.pendiente.gt(0) && tienePermiso(u, "pagos.crear") && <Link href={`/pagos/nueva?proveedor=${c.proveedorId}`} className="btn-primario">Registrar pago</Link>}
      </Encabezado>
      {sp.ok && <Aviso>Comprobante registrado.</Aviso>}
      {sp.aviso && <Aviso tipo="info">⚠ {sp.aviso}</Aviso>}
      {c.estado === "ANULADO" && <Aviso tipo="error">Anulado: {c.motivoAnulacion}</Aviso>}
      <section className="tarjeta mb-5 grid gap-3 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div><span className="text-gray-500">Proveedor</span><br /><Link className="text-marca-700 hover:underline" href={`/cuentas-corrientes/proveedores/${c.proveedorId}`}>{c.proveedor.razonSocial}</Link></div>
        <div><span className="text-gray-500">Fecha · vencimiento</span><br />{fecha(c.fecha)} · {fecha(c.vencimiento)}</div>
        <div><span className="text-gray-500">Orden de compra</span><br />{c.ordenCompra ? <Link className="text-marca-700 hover:underline" href={`/compras/${c.ordenCompra.id}`}>{numeroOrden(c.ordenCompra.numero)}</Link> : "—"}</div>
        <div><span className="text-gray-500">Centro de costo</span><br />{await nombreCentro(c.centroCosto)}{c.esGasto && <div className="text-xs text-amber-700">Gasto de estructura (entra al estado de resultados)</div>}</div>
        <div className="sm:col-span-2"><span className="text-gray-500">Concepto</span><br />{c.concepto ?? "—"}</div>
        {c.comprobanteAsociado && <div><span className="text-gray-500">Se aplica a</span><br /><Link className="text-marca-700 hover:underline" href={`/facturas-proveedores/${c.comprobanteAsociado.id}`}>{nombreComprobante(c.comprobanteAsociado)}</Link></div>}
        <div className="sm:col-span-2 lg:col-span-4">
          <dl className="grid max-w-sm grid-cols-2 gap-1">
            <dt className="text-gray-500">Neto</dt><dd className="text-right">{pesos(c.neto)}</dd>
            <dt className="text-gray-500">IVA</dt><dd className="text-right">{pesos(c.iva)}</dd>
            <dt className="text-gray-500">Percepciones / otros</dt><dd className="text-right">{pesos(c.otrosImpuestos)}</dd>
            <dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{pesos(c.total)}</dd>
            {p && <><dt className="font-semibold text-amber-700">Pendiente</dt><dd className="text-right font-semibold text-amber-700">{pesos(p.pendiente.toString())}</dd></>}
          </dl>
        </div>
      </section>
      {c.tipo !== "NOTA_CREDITO" && (
        <section className="tarjeta mb-5 p-4 text-sm">
          <h2 className="mb-2 font-semibold">Pagos imputados</h2>
          {c.imputaciones.length === 0 ? <p className="text-gray-500">Sin pagos.</p> : <ul className="space-y-1">{c.imputaciones.map((i) => <li key={i.id} className={i.pago.anulado ? "text-gray-400 line-through" : ""}><Link className="text-marca-700 hover:underline" href={`/pagos/${i.pagoId}`}>{numeroOrdenPago(i.pago.numero)}</Link> · {fecha(i.pago.fecha)} · {pesos(i.importe)}</li>)}</ul>}
        </section>
      )}
      {c.estado === "REGISTRADO" && tienePermiso(u, "comprobantes_proveedores.anular") && <AnularConMotivo accion={anularComprobanteProveedorAccion.bind(null, c.id)} etiqueta="Anular comprobante" aclaracion="Solo si no tiene pagos ni notas asociadas (por ejemplo, si se cargó con un error)." />}
    </>
  );
}
