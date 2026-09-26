import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parametroNumero } from "@/lib/viajes/consultas";
import { Encabezado } from "@/components/ui";
import { FormComprobanteCliente } from "@/components/finanzas/FormComprobanteCliente";
import { datosClienteAccion, emitirComprobanteAccion } from "../../finanzas-acciones";

export const metadata = { title: "Nuevo comprobante" };

export default async function NuevoComprobante({ searchParams }: { searchParams: Promise<{ cliente?: string; tipo?: string }> }) {
  await requerirPermisoPagina("facturacion.crear");
  const sp = await searchParams;
  const [clientes, pv, dias, iva] = await Promise.all([
    prisma.cliente.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    parametroNumero("PUNTO_VENTA", 1), parametroNumero("DIAS_VENCIMIENTO_FACTURA", 30), parametroNumero("IVA_FLETES", 21),
  ]);
  return (
    <>
      <Encabezado titulo={sp.tipo === "NOTA_CREDITO" ? "Nueva nota de crédito" : "Nuevo comprobante"} subtitulo="Tildá los viajes a facturar y agregá otros conceptos si hace falta" volver="/facturas" />
      <FormComprobanteCliente accion={emitirComprobanteAccion} clientes={clientes.map((c) => ({ valor: String(c.id), etiqueta: c.razonSocial }))} cargar={datosClienteAccion} puntoVenta={pv} diasVencimiento={dias} ivaFletes={iva} clienteInicial={sp.cliente} tipoInicial={sp.tipo} />
    </>
  );
}
