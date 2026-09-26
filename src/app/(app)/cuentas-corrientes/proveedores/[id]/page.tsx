import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { nombreComprobante } from "@/lib/finanzas/calculos";
import { cuentaCorrienteProveedor } from "@/lib/finanzas/cuentaCorriente";
import { pendientesCompra } from "@/lib/finanzas/proveedores";
import { fechaDe } from "@/lib/finanzas/comun";
import { Encabezado } from "@/components/ui";
import { DetalleCC } from "@/components/finanzas/DetalleCC";

export const metadata = { title: "Cuenta corriente del proveedor" };

export default async function CCProveedor({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ desde?: string; hasta?: string }> }) {
  const u = await requerirPermisoPagina("cuentas_corrientes.ver");
  const id = Number((await params).id);
  const sp = await searchParams;
  const prov = Number.isInteger(id) ? await prisma.proveedor.findUnique({ where: { id } }) : null;
  if (!prov) notFound();
  const [r, pend] = await Promise.all([cuentaCorrienteProveedor(id, fechaDe(sp.desde), fechaDe(sp.hasta)), pendientesCompra({ proveedorId: id })]);
  return (
    <>
      <Encabezado titulo={`Cuenta corriente · ${prov.razonSocial}`} subtitulo={prov.condicionesPago ? `Condiciones: ${prov.condicionesPago}` : undefined} volver="/cuentas-corrientes?lado=proveedores">
        {tienePermiso(u, "comprobantes_proveedores.crear") && <Link href={`/facturas-proveedores/nueva?proveedor=${id}`} className="btn-secundario">+ Factura</Link>}
        {tienePermiso(u, "pagos.crear") && <Link href={`/pagos/nueva?proveedor=${id}`} className="btn-primario">+ Pago</Link>}
      </Encabezado>
      <DetalleCC r={r} desde={sp.desde} hasta={sp.hasta} ruta={`/cuentas-corrientes/proveedores/${id}`} etiquetaDebito="Débitos (facturas, ND)" etiquetaCredito="Créditos (pagos, NC)"
        pendientes={pend.filter((p) => p.pendiente.gt(0)).map((p) => ({ id: p.comprobante.id, nombre: nombreComprobante(p.comprobante), href: `/facturas-proveedores/${p.comprobante.id}`, fecha: p.comprobante.fecha, vencimiento: p.comprobante.vencimiento, total: p.comprobante.total.toString(), pendiente: p.pendiente.toString() }))} />
    </>
  );
}
