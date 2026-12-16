// FB-435: clave de un nombre de la planilla (sin tildes, espacios, signos ni letras dobles: «CARGIL» = «cargill»).
// Sin dependencias del servidor: la usa también la pantalla de importación.
export const normTexto = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const claveNombre = (t: string) => normTexto(t).replace(/\s+/g, "").replace(/(.)\1+/g, "$1");
