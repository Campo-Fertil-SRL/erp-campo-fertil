// FB-262: cierre de campañas agrícolas. Al cerrar se guarda el resultado de ese momento (por línea); después, lo que
// cambie (una labor cargada tarde, un gasto corregido…) se muestra como «ajuste posterior al cierre», nunca se pisa en
// silencio. Mientras está cerrada no se cargan gastos de la campaña desde esta pantalla; reabrirla queda auditado.
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { agrupar, cargarResultadoAgricola, resumenCierre } from "./resultadoAgricola";

export async function campaniaCerrada(ciclo: string) {
  return !!(await prisma.cierreAgricola.findFirst({ where: { ciclo, reabiertoEn: null } }));
}

export async function cerrarCampania(ciclo: string, observaciones: string, usuarioId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^\d{4}\/\d{4}$/.test(ciclo)) return { ok: false, error: "Campaña inválida" };
  if (await campaniaCerrada(ciclo)) return { ok: false, error: `La campaña ${ciclo} ya está cerrada` };
  const r = await cargarResultadoAgricola({ ciclos: [ciclo], ingreso: "contratos" }); // FB-385: como se ve por defecto
  const g = agrupar(r.filas, r.produccion, "empresa")[0];
  if (!g) return { ok: false, error: `La campaña ${ciclo} no tiene movimientos para cerrar` };
  const resumen = resumenCierre(g);
  const antes = await prisma.cierreAgricola.findUnique({ where: { ciclo } });
  const datos = { fecha: new Date(), usuarioId, resumen, observaciones: observaciones.trim().slice(0, 500) || null, reabiertoEn: null, motivoReapertura: null };
  const x = antes ? await prisma.cierreAgricola.update({ where: { ciclo }, data: datos }) : await prisma.cierreAgricola.create({ data: { ciclo, ...datos } });
  await auditar({ usuarioId, operacion: "CERRAR", modulo: "resultado_agricola", registroId: x.id, antes, despues: { cierre: x } });
  return { ok: true };
}

export async function reabrirCampania(ciclo: string, motivo: string, usuarioId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!motivo.trim()) return { ok: false, error: "Escribí el motivo de la reapertura" };
  const antes = await prisma.cierreAgricola.findFirst({ where: { ciclo, reabiertoEn: null } });
  if (!antes) return { ok: false, error: `La campaña ${ciclo} no está cerrada` };
  const x = await prisma.cierreAgricola.update({ where: { id: antes.id }, data: { reabiertoEn: new Date(), motivoReapertura: motivo.trim().slice(0, 500) } });
  await auditar({ usuarioId, operacion: "REABRIR", modulo: "resultado_agricola", registroId: x.id, antes, despues: { cierre: x } });
  return { ok: true };
}
