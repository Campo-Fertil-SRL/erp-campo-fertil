import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { PestanasSueldos } from "../Pestanas";
import { ImportadorSueldos } from "./ImportadorSueldos";

export const metadata = { title: "Importar sueldos" };

export default async function ImportarSueldos() {
  await requerirPermisoPagina("sueldos.importar");
  const empresas = await prisma.razonSocial.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } });
  return (
    <>
      <Encabezado titulo="Importar sueldos del mes" subtitulo="Los recibos en PDF (ej. «Recibos_CF_11-2026.pdf») o el resumen en Excel (ej. «Resumen_CF_11-2026.xlsx»): un archivo por empresa y mes. La empresa y el mes se reconocen solos" volver="/sueldos" />
      <PestanasSueldos activa="meses" />
      <ImportadorSueldos empresas={empresas.map((e) => ({ valor: String(e.id), etiqueta: e.nombre }))} />
    </>
  );
}
