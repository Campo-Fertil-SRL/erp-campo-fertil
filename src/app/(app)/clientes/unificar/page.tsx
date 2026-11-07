import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { movimientosDeClientes } from "@/lib/clientes/unificar";
import { FormUnificar } from "./FormUnificar";

export const metadata = { title: "Unificar clientes" };

/** Unificar clientes repetidos (FB-159): ej. «Wagner Ruben» y «Wagner» pasan a ser uno solo. */
export default async function UnificarClientes() {
  await requerirPermisoPagina("clientes.editar");
  const clientes = await prisma.cliente.findMany({ where: { activo: true, unificadoEnId: null }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true, cuit: true, interno: true } });
  const mov = await movimientosDeClientes(clientes.map((c) => c.id));
  return (
    <>
      <Encabezado titulo="Unificar clientes" subtitulo="Para clientes cargados con nombres distintos que son el mismo (ej. «Wagner Ruben» y «Wagner»)" volver="/clientes" />
      <FormUnificar clientes={clientes.map((c) => ({ id: c.id, nombre: c.razonSocial, cuit: c.cuit, interno: c.interno, ...mov.get(c.id)! }))} />
    </>
  );
}
