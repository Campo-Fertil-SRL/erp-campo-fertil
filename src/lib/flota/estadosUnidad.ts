// FB-172: estados de una unidad que se ponen a mano (los demás los pone el viaje: En viaje, Cargado, Disponible al
// completar la descarga).
export const ESTADOS_MANUALES_UNIDAD = ["Disponible", "Descargando", "Taller", "Fuera de servicio", "Esperando carga", "Documentación"];
export const ESTADOS_AUTOMATICOS_UNIDAD = ["En viaje", "Cargado"];
export const COLOR_ESTADO_UNIDAD: Record<string, string> = { Disponible: "green", "En viaje": "blue", Cargado: "purple", Descargando: "purple", Taller: "orange", "Fuera de servicio": "red", "Esperando carga": "amber", "Documentación": "amber" };
