// Versión y etapa se fijan al compilar (package.json); el entorno se lee al ejecutar (variable APP_ENV).
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "0.0.0";
export const APP_ETAPA = process.env.NEXT_PUBLIC_APP_ETAPA ?? "?";
export function entorno(): string {
  return process.env.APP_ENV ?? process.env.NEXT_PUBLIC_APP_ENV ?? "Desarrollo";
}
export function etiquetaVersion(): string {
  return `ERP v${APP_VERSION} · Etapa ${APP_ETAPA} · ${entorno()}`;
}
export const esProduccion = () => /^producci[oó]n$/i.test(entorno());
