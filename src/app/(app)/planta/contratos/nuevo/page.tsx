import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { opcionesContrato } from "@/lib/planta/contratos";
import { FormContrato } from "../FormContrato";
import { guardarContratoAccion } from "../acciones";

export const metadata = { title: "Planta · Nuevo contrato de venta" };

export default async function NuevoContrato() {
  await requerirPermisoPagina("planta.crear");
  const o = await opcionesContrato();
  const valores = { fecha: new Date().toISOString().slice(0, 10), razonSocialId: o.razones.find((r) => r.predeterminada)?.valor ?? "" };
  return (
    <>
      <Encabezado titulo="Planta · Nuevo contrato de venta" subtitulo="Cereal vendido a un comprador: los egresos que tienen cargado su N° van a este contrato; los demás se aplican solos, primero a lo fijado" volver="/planta/contratos" />
      <FormContrato opciones={o} valores={valores} accion={guardarContratoAccion.bind(null, null)} cancelar="/planta/contratos" />
    </>
  );
}
