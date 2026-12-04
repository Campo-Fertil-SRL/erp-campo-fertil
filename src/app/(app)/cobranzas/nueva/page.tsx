import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { opcionesCuentas } from "@/lib/finanzas/consultas";
import { Encabezado } from "@/components/ui";
import { FormCobroPago } from "@/components/finanzas/FormCobroPago";
import { datosClienteAccion, registrarCobranzaAccion } from "../../finanzas-acciones";

export const metadata = { title: "Nueva cobranza" };

export default async function NuevaCobranza({ searchParams }: { searchParams: Promise<{ cliente?: string }> }) {
  const u = await requerirPermisoPagina("cobranzas.crear");
  const sp = await searchParams;
  const [clientes, cuentas] = await Promise.all([prisma.cliente.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }), opcionesCuentas(u)]);
  return (
    <>
      <Encabezado titulo="Nueva cobranza" subtitulo="El importe es la suma de los medios; lo que no se imputa queda a cuenta del cliente" volver="/cobranzas" />
      <FormCobroPago modo="cobranza" accion={registrarCobranzaAccion} entidades={clientes.map((c) => ({ valor: String(c.id), etiqueta: c.razonSocial }))} cuentas={cuentas} cargar={datosClienteAccion} entidadInicial={sp.cliente} />
    </>
  );
}
