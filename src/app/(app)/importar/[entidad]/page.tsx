import Link from "next/link";
import { hojaDe } from "@/lib/planillaCarga";
import { notFound } from "next/navigation";
import { requerirPermisoPagina } from "@/lib/auth";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { camposImportables, camposVehiculos, MAX_FILAS } from "@/lib/importacion";
import { SOLAPA_DE_MAESTRO } from "@/lib/nav";
import { Encabezado } from "@/components/ui";
import { Importador } from "./Importador";

export async function generateMetadata({ params }: { params: Promise<{ entidad: string }> }) {
  const slug = (await params).entidad;
  return { title: slug === "vehiculos" ? "Importar tractores y acoplados" : `Importar ${obtenerEntidad(slug)?.titulo ?? ""}` };
}

export default async function Importar({ params }: { params: Promise<{ entidad: string }> }) {
  const slug = (await params).entidad;
  if (slug === "vehiculos") {
    await requerirPermisoPagina(["camiones.crear", "acoplados.crear"]);
    return (
      <>
        <Encabezado titulo="Importar tractores y acoplados" subtitulo={`Un solo archivo de Excel (.xlsx) o CSV · hasta ${MAX_FILAS} filas`} volver="/flota?solapa=vehiculos" />
        <ol className="tarjeta mb-5 list-decimal space-y-1 p-4 pl-8 text-sm text-gray-700">
          <li>Descargá la <a className="font-medium text-marca-700 underline" href="/api/plantilla/vehiculos">plantilla</a> o usá tu planilla con los mismos títulos.</li>
          <li>¿La empresa completó la <a className="font-medium text-marca-700 underline" href="/api/planilla-carga">planilla de carga</a>? Subí ese mismo archivo: se lee la hoja «Tractores y acoplados».</li>
          <li>En la columna <b>Tipo de vehículo</b> escribí <b>Tractor</b> o <b>Acoplado</b> en cada fila. Obligatorios: patente, marca, modelo, año y estado (ej. Disponible). El interno y el tipo se completan solos si quedan vacíos.</li>
          <li>El chofer, los km y la documentación se pueden completar después: esas fichas quedan marcadas como incompletas.</li>
        </ol>
        <Importador slug="vehiculos" campos={camposVehiculos(obtenerEntidad("camiones")!, obtenerEntidad("acoplados")!)} volver="/flota?solapa=vehiculos" />
      </>
    );
  }
  const def = obtenerEntidad(slug);
  if (!def || def.sinAlta) notFound();
  await requerirPermisoPagina(permisoDe(def, "crear"));
  const volver = SOLAPA_DE_MAESTRO[def.slug] ? `/flota?solapa=${SOLAPA_DE_MAESTRO[def.slug]}` : `/${def.slug}`;
  const campos = camposImportables(def).map((c) => ({ nombre: c.nombre, etiqueta: c.etiqueta, requerido: !!c.requerido && !(def.slug === "campanias" && c.nombre === "nombre") }));
  return (
    <>
      <Encabezado titulo={`Importar ${def.titulo.toLowerCase()}`} subtitulo={`Desde un archivo de Excel (.xlsx) o CSV · hasta ${MAX_FILAS} filas`} volver={volver} />
      {/* FB-326: el inventario de insumos (stock por depósito y lote, precios) se sube en su propia importación */}
      {def.slug === "articulos" && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg border-2 border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="flex-1"><b>¿Vas a subir el inventario de insumos</b> (Artículo, Denominación, Ex. física, Lote, Depósito, Grupo, Costo, Venta)? Esta pantalla no carga stock: usá la importación de insumos, que toma el stock por depósito y lote y los precios.</p>
          <Link href="/importar/insumos" className="btn-primario">Ir a Importar insumos (con stock)</Link>
        </div>
      )}
      <ol className="tarjeta mb-5 list-decimal space-y-1 p-4 pl-8 text-sm text-gray-700">
        <li>Descargá la <a className="font-medium text-marca-700 underline" href={`/api/plantilla/${def.slug}`}>plantilla</a> (se abre con Excel) o usá tu propia planilla con los mismos títulos de columna.</li>
        <li>Completala: una fila por {def.singular}. Las opciones y los registros relacionados se escriben con el nombre que tienen en el sistema.</li>
        <li>Subí el archivo: vas a ver cada fila con sus errores antes de guardar. Las filas con error no se importan.</li>
        {hojaDe(def.slug) && <li>¿La empresa completó la <a className="font-medium text-marca-700 underline" href="/api/planilla-carga">planilla de carga</a>? Subí ese mismo archivo: se lee la hoja «{hojaDe(def.slug)}».</li>}
      </ol>
      <Importador slug={def.slug} campos={campos} volver={volver} />
    </>
  );
}
