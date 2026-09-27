// Mide el tiempo de las consultas pesadas (tablero, rentabilidad, reportes, alertas) sobre la base de DATABASE_URL.
// Uso: DATABASE_URL=... npx tsx scripts/medir-rendimiento.ts   (solo lee: no modifica datos)
import { serieMensual, indicadoresTransporte, indicadoresFinanzas, indicadoresAgro } from "../src/lib/tablero";
import { estadoResultados, analisisTransporte } from "../src/lib/costos/rentabilidad";
import { obtenerAlertas } from "../src/lib/alertas";
import { reportePorId } from "../src/lib/reportes/catalogo";
import { prisma } from "../src/lib/db";

const medir = async (nombre: string, f: () => Promise<unknown>) => {
  const t0 = performance.now();
  await f();
  console.log(`${nombre.padEnd(42)} ${Math.round(performance.now() - t0).toString().padStart(6)} ms`);
};
const hoy = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
const haceUnAnio = new Date(Date.UTC(hoy.getUTCFullYear() - 1, hoy.getUTCMonth(), hoy.getUTCDate()));
const mes = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 1));

async function main() {
  console.log("Viajes en la base:", await prisma.viaje.count(), "· cargas de combustible:", await prisma.cargaCombustible.count());
  const todos = (await prisma.permiso.findMany()).map((p) => p.codigo);
  await medir("Tablero: serie de 12 meses", () => serieMensual(12));
  await medir("Tablero: indicadores (transporte/finanzas/agro)", () => Promise.all([indicadoresTransporte(), indicadoresFinanzas(), indicadoresAgro()]));
  await medir("Alertas (todas)", () => obtenerAlertas({ permisos: todos }));
  await medir("Rentabilidad del mes", () => analisisTransporte(mes, hoy));
  await medir("Estado de resultados de 12 meses", () => estadoResultados(haceUnAnio, hoy));
  await medir("Reporte viajes de 12 meses", () => reportePorId("viajes")!.generar({ desde: haceUnAnio, hasta: hoy }));
  await medir("Reporte rentabilidad por viaje (12 meses)", () => reportePorId("rentabilidad-viajes")!.generar({ desde: haceUnAnio, hasta: hoy }));
  await medir("Reporte comparativo mensual (12 meses)", () => reportePorId("comparativo-mensual")!.generar({ desde: haceUnAnio, hasta: hoy }));
  await prisma.$disconnect();
}
main();
