import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { opcionesEgreso } from "@/lib/planta/egresos";
import { parametroNumero } from "@/lib/viajes/consultas";
import { FormEgreso } from "../FormEgreso";
import { guardarEgresoAccion } from "../acciones";

export const metadata = { title: "Planta · Nuevo egreso" };

export default async function NuevoEgreso() {
  await requerirPermisoPagina("planta.crear");
  const [o, iva] = await Promise.all([opcionesEgreso(), parametroNumero("IVA_FLETES", 21)]);
  const hoy = new Date().toISOString().slice(0, 10);
  return (
    <>
      <Encabezado titulo="Planta · Nuevo egreso" subtitulo="Cereal que sale de la planta: de quién es, de qué silo sale y, después, lo de destino y el flete" volver="/planta/egresos" />
      <FormEgreso opciones={o} valores={{ fecha: hoy }} propios={{}} accion={guardarEgresoAccion.bind(null, null)} cancelar="/planta/egresos" iva={iva} />
    </>
  );
}
