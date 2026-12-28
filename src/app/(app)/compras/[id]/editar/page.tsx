import { notFound, redirect } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { opcionesOrden } from "@/lib/compras/consultas";
import { numeroOrden } from "@/lib/compras/calculos";
import { Encabezado } from "@/components/ui";
import { FormOrden } from "../../FormOrden";
import { guardarOrdenAccion } from "../../acciones";

export const metadata = { title: "Editar orden de compra" };

export default async function EditarOrden({ params }: { params: Promise<{ id: string }> }) {
  const u = await requerirPermisoPagina(["compras.crear", "compras.editar"]);
  const id = Number((await params).id);
  const oc = Number.isInteger(id) ? await prisma.ordenCompra.findUnique({ where: { id }, include: { items: { orderBy: { id: "asc" } } } }) : null;
  if (!oc) notFound();
  if (oc.estado !== "BORRADOR") redirect(`/compras/${id}?error=${encodeURIComponent("Solo se edita en borrador")}`);
  const opciones = await opcionesOrden();
  const f = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  const t = (v: { toString(): string }) => String(Number(v.toString())).replace(".", ",");
  const valores = {
    fecha: f(oc.fecha), proveedorId: oc.proveedorId ? String(oc.proveedorId) : "", depositoId: String(oc.depositoId), centroCosto: oc.centroCosto ?? "",
    equipoId: oc.equipoId ? String(oc.equipoId) : "", campoId: oc.campoId ? String(oc.campoId) : "", fechaEntrega: f(oc.fechaEntrega), condicionPago: oc.condicionPago ?? "", moneda: oc.moneda, observaciones: oc.observaciones ?? "",
  };
  const lineas = oc.items.map((i) => ({ articuloId: String(i.articuloId), cantidad: t(i.cantidad), precioUnitario: t(i.precioUnitario), alicuotaIva: String(Number(i.alicuotaIva.toString())), detalle: i.detalle ?? "", precioMoneda: oc.moneda }));
  return (
    <>
      <Encabezado titulo={`Editar ${numeroOrden(oc.numero)}`} volver={`/compras/${id}`} />
      <FormOrden accion={guardarOrdenAccion.bind(null, id)} opciones={opciones} valores={valores} lineas={lineas} cancelarHref={`/compras/${id}`} puedeEnviar={tienePermiso(u, "compras.crear")} />
    </>
  );
}
