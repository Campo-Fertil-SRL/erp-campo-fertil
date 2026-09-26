// Listado combinado de tractores y acoplados (FB-012): una sola solapa en Flota.
import type { EntidadDef } from "../entidades/tipos";
import { obtenerEntidad } from "../entidades/catalogo";

/** Definición de listado (no es un maestro propio: cada fila abre la ficha de su tractor o acoplado). */
export function defVehiculos(categorias: ("CAMION" | "ACOPLADO")[]): EntidadDef {
  const cam = obtenerEntidad("camiones")!;
  return {
    ...cam,
    slug: "vehiculos",
    titulo: "Tractores y acoplados",
    singular: "vehículo",
    filtroBase: { categoria: { in: categorias } },
    datosFijos: undefined,
    orden: { interno: "asc" },
    columnas: ["interno", "categoria", "patente", "marca", "modelo", "anio", "kilometros", "estadoId", "choferHabitualId"],
    campos: [{ nombre: "categoria", etiqueta: "Tipo de vehículo", tipo: "opcion", opciones: [{ valor: "CAMION", etiqueta: "Tractor" }, { valor: "ACOPLADO", etiqueta: "Acoplado" }] }, ...cam.campos],
    descripcion: "Tractores (camiones) y acoplados/semirremolques. Cada fila abre su ficha, con documentación, costos y estado.",
  };
}

export const hrefVehiculo = (f: Record<string, unknown>) => `/${f.categoria === "ACOPLADO" ? "acoplados" : "camiones"}/${f.id}`;
