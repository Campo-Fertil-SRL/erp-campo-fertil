// FB-309: tipos de equipo de la orden de carga (sin base de datos: se usa también en pantalla).
/** Cliente provisorio de los viajes creados desde una orden de carga (se reemplaza al completar el viaje). */
export const CLIENTE_A_COMPLETAR = "A COMPLETAR (orden de carga)";
export const TIPOS_EQUIPO_ORDEN: Record<string, string> = { BATEA: "Batea", EQUIPO: "Equipo", VULCANO: "Vulcano" };
