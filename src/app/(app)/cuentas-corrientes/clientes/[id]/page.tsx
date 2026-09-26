import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { nombreComprobante } from "@/lib/finanzas/calculos";
import { cuentaCorrienteCliente } from "@/lib/finanzas/cuentaCorriente";
import { pendientesVenta } from "@/lib/finanzas/ventas";
import { fechaDe } from "@/lib/finanzas/comun";
import { Encabezado } from "@/components/ui";
import { DetalleCC } from "@/components/finanzas/DetalleCC";

export const metadata = { title: "Cuenta corriente del cliente" };

export default async function CCCliente({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ desde?: string; hasta?: string }> }) {
  const u = await requerirPermisoPagina("cuentas_corrientes.ver");
  const id = Number((await params).id);
  const sp = await searchParams;
  const cliente = Number.isInteger(id) ? await prisma.cliente.findUnique({ where: { id } }) : null;
  if (!cliente) notFound();
  const [r, pend] = await Promise.all([cuentaCorrienteCliente(id, fechaDe(sp.desde), fechaDe(sp.hasta)), pendientesVenta({ clienteId: id })]);
  return (
    <>
      <Encabezado titulo={`Cuenta corriente · ${cliente.razonSocial}`} subtitulo={cliente.cuit ? `CUIT ${cliente.cuit}` : undefined} volver="/cuentas-corrientes">
        {tienePermiso(u, "facturacion.crear") && <Link href={`/facturas/nueva?cliente=${id}`} className="btn-secundario">+ Factura</Link>}
        {tienePermiso(u, "cobranzas.crear") && <Link href={`/cobranzas/nueva?cliente=${id}`} className="btn-primario">+ Cobranza</Link>}
      </Encabezado>
      <DetalleCC r={r} desde={sp.desde} hasta={sp.hasta} ruta={`/cuentas-corrientes/clientes/${id}`} etiquetaDebito="Débitos (facturas, ND)" etiquetaCredito="Créditos (cobranzas, NC)"
        pendientes={pend.filter((p) => p.pendiente.gt(0)).map((p) => ({ id: p.comprobante.id, nombre: nombreComprobante(p.comprobante), href: `/facturas/${p.comprobante.id}`, fecha: p.comprobante.fecha, vencimiento: p.comprobante.vencimiento, total: p.comprobante.total.toString(), pendiente: p.pendiente.toString() }))} />
    </>
  );
}
