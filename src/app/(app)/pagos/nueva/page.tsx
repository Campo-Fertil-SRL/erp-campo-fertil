import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { opcionesCuentas } from "@/lib/finanzas/consultas";
import { Encabezado } from "@/components/ui";
import { FormCobroPago } from "@/components/finanzas/FormCobroPago";
import { datosProveedorAccion, registrarPagoAccion } from "../../finanzas-acciones";

export const metadata = { title: "Nuevo pago" };

export default async function NuevoPago({ searchParams }: { searchParams: Promise<{ proveedor?: string }> }) {
  const u = await requerirPermisoPagina("pagos.crear");
  const sp = await searchParams;
  const [proveedores, cuentas] = await Promise.all([prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }), opcionesCuentas(u)]);
  return (
    <>
      <Encabezado titulo="Nuevo pago a proveedor" subtitulo="El importe es la suma de los medios (las retenciones practicadas no salen de ninguna cuenta); lo no imputado queda como anticipo" volver="/pagos" />
      <FormCobroPago modo="pago" accion={registrarPagoAccion} entidades={proveedores.map((p) => ({ valor: String(p.id), etiqueta: p.razonSocial }))} cuentas={cuentas} cargar={datosProveedorAccion} entidadInicial={sp.proveedor} />
    </>
  );
}
