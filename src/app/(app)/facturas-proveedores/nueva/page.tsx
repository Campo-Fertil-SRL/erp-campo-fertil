import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { centrosCosto } from "@/lib/costos/centros";
import { Encabezado } from "@/components/ui";
import { FormComprobanteProveedor } from "@/components/finanzas/FormComprobanteProveedor";
import { datosProveedorAccion, registrarComprobanteProveedorAccion } from "../../finanzas-acciones";

export const metadata = { title: "Cargar factura de proveedor" };

export default async function NuevaFacturaProveedor({ searchParams }: { searchParams: Promise<{ proveedor?: string; orden?: string }> }) {
  await requerirPermisoPagina("comprobantes_proveedores.crear");
  const sp = await searchParams;
  const proveedores = await prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } });
  return (
    <>
      <Encabezado titulo="Cargar factura de proveedor" volver="/facturas-proveedores" />
      <FormComprobanteProveedor accion={registrarComprobanteProveedorAccion} proveedores={proveedores.map((p) => ({ valor: String(p.id), etiqueta: p.razonSocial }))} cargar={datosProveedorAccion} centros={await centrosCosto()} proveedorInicial={sp.proveedor} ordenInicial={sp.orden} />
    </>
  );
}
