import { notFound } from "next/navigation";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado } from "@/components/ui";
import { fechaInput } from "@/lib/formato";
import { opcionesContrato } from "@/lib/planta/contratos";
import { FormContrato } from "../../FormContrato";
import { guardarContratoAccion } from "../../acciones";

export default async function EditarContrato({ params }: { params: Promise<{ id: string }> }) {
  await requerirPermisoPagina("planta.editar");
  const id = Number((await params).id);
  const c = Number.isInteger(id) ? await prisma.contratoCereal.findUnique({ where: { id }, include: { fijaciones: true } }) : null;
  if (!c) notFound();
  const o = await opcionesContrato();
  const valores: Record<string, string> = {
    numero: c.numero, fecha: fechaInput(c.fecha), compradorId: String(c.compradorId), productoId: String(c.productoId), razonSocialId: c.razonSocialId ? String(c.razonSocialId) : "",
    toneladas: c.toneladas.toString().replace(".", ","), entregaDesde: c.entregaDesde ? fechaInput(c.entregaDesde) : "", entregaHasta: c.entregaHasta ? fechaInput(c.entregaHasta) : "",
    destino: c.destino ?? "", corredor: c.corredor ?? "", observaciones: c.observaciones ?? "",
    // FB-249: precio fijo (una fijación por todo) o a fijar
    aFijar: c.precioFijo ? "NO" : "SI", precio: c.precioFijo ? (c.fijaciones[0]?.precio.toString().replace(".", ",") ?? "") : "", moneda: c.precioFijo ? (c.fijaciones[0]?.moneda ?? "USD") : "USD",
  };
  return (
    <>
      <Encabezado titulo={`Editar contrato ${c.numero}`} volver={`/planta/contratos/${c.id}`} />
      {c.anulado ? <Aviso tipo="info">Un contrato anulado no se edita.</Aviso> : <FormContrato opciones={o} valores={valores} accion={guardarContratoAccion.bind(null, c.id)} cancelar={`/planta/contratos/${c.id}`} />}
    </>
  );
}
