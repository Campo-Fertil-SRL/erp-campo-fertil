import { notFound } from "next/navigation";
import { requerirPermisoPagina } from "@/lib/auth";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { opcionesRelaciones } from "@/lib/entidades/servicio";
import { valoresIniciales } from "@/lib/entidades/presentacion";
import { FormularioEntidad } from "@/components/FormularioEntidad";
import { Encabezado } from "@/components/ui";
import { guardarEntidad } from "../acciones";

const DEFAULTS: Record<string, Record<string, string>> = {
  campos: { tenencia: "PROPIO" },
  campanias: { estado: "PLANIFICADA" },
  choferes: { estado: "ACTIVO" },
  "estados-equipo": { color: "gray", orden: "100" },
  tarifas: { modalidad: "POR_TONELADA", vigenciaDesde: new Date().toISOString().slice(0, 10) },
  zonas: { tipo: "REGIONAL" },
  "reglas-comision-chofer": { base: "FACTURACION", vigenciaDesde: new Date().toISOString().slice(0, 10) },
  siembras: { estado: "SEMBRADA" },
  cosechas: { fecha: new Date().toISOString().slice(0, 10) },
  insumos: { categoria: "HERBICIDA", unidad: "L" },
  "reglas-comision-agricola": { base: "INGRESO", vigenciaDesde: new Date().toISOString().slice(0, 10) },
};

export default async function NuevoRegistro({ params }: { params: Promise<{ entidad: string }> }) {
  const def = obtenerEntidad((await params).entidad);
  if (!def) notFound();
  await requerirPermisoPagina(permisoDe(def, "crear"));
  const opciones = await opcionesRelaciones(def);
  const valores = { ...valoresIniciales(def, null), ...(DEFAULTS[def.slug] ?? {}) };
  // Estado inicial por defecto de un equipo: "Disponible"
  if (def.modelo === "equipo") valores.estadoId = opciones.estadoId?.find((o) => o.etiqueta === "Disponible")?.valor ?? "";
  return (
    <>
      <Encabezado titulo={`${def.genero === "f" ? "Nueva" : "Nuevo"} ${def.singular}`} volver={`/${def.slug}`} />
      <FormularioEntidad def={def} valores={valores} opciones={opciones} accion={guardarEntidad.bind(null, def.slug, null)} modo="alta" cancelarHref={`/${def.slug}`} />
    </>
  );
}
