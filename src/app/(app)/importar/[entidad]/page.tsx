import { notFound } from "next/navigation";
import { requerirPermisoPagina } from "@/lib/auth";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { camposImportables, MAX_FILAS } from "@/lib/importacion";
import { SOLAPAS_FLOTA } from "@/lib/nav";
import { Encabezado } from "@/components/ui";
import { Importador } from "./Importador";

export async function generateMetadata({ params }: { params: Promise<{ entidad: string }> }) {
  return { title: `Importar ${obtenerEntidad((await params).entidad)?.titulo ?? ""}` };
}

export default async function Importar({ params }: { params: Promise<{ entidad: string }> }) {
  const def = obtenerEntidad((await params).entidad);
  if (!def) notFound();
  await requerirPermisoPagina(permisoDe(def, "crear"));
  const volver = SOLAPAS_FLOTA.some((s) => s.slug === def.slug) ? `/flota?solapa=${def.slug}` : `/${def.slug}`;
  const campos = camposImportables(def).map((c) => ({ nombre: c.nombre, etiqueta: c.etiqueta, requerido: !!c.requerido && !(def.slug === "campanias" && c.nombre === "nombre") }));
  return (
    <>
      <Encabezado titulo={`Importar ${def.titulo.toLowerCase()}`} subtitulo={`Desde un archivo de Excel (.xlsx) o CSV · hasta ${MAX_FILAS} filas`} volver={volver} />
      <ol className="tarjeta mb-5 list-decimal space-y-1 p-4 pl-8 text-sm text-gray-700">
        <li>Descargá la <a className="font-medium text-marca-700 underline" href={`/api/plantilla/${def.slug}`}>plantilla</a> (se abre con Excel) o usá tu propia planilla con los mismos títulos de columna.</li>
        <li>Completala: una fila por {def.singular}. Las opciones y los registros relacionados se escriben con el nombre que tienen en el sistema.</li>
        <li>Subí el archivo: vas a ver cada fila con sus errores antes de guardar. Las filas con error no se importan.</li>
      </ol>
      <Importador slug={def.slug} campos={campos} volver={volver} />
    </>
  );
}
