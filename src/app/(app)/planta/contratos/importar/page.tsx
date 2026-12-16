import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { ImportarContratos } from "./ImportarContratos";

export const metadata = { title: "Importar contratos de venta" };

/** FB-435: importación masiva de contratos de venta desde la planilla de comercialización. */
export default async function ImportarContratosPagina() {
  await requerirPermisoPagina("planta.crear");
  return (
    <>
      <Encabezado titulo="Importar contratos de venta" subtitulo="Desde la planilla de comercialización (una hoja por cereal). Nada se guarda hasta que confirmes" volver="/planta/contratos" />
      <ImportarContratos />
    </>
  );
}
