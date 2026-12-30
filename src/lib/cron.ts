// FB-453: tareas periódicas. En Docker/VPS las corre el propio servidor con temporizadores (instrumentation.ts); en
// Vercel no hay un servidor encendido todo el tiempo, así que las llama Vercel Cron (vercel.json → /api/cron/…)
// con el secreto CRON_SECRET. Es la misma lógica en los dos lados.
// FB-500: con el plan personal (Hobby) de Vercel las tareas corren una vez por día (la hora exacta puede variar dentro
// de esa hora): el dólar a las 18 h y los recordatorios a las 7 h de Argentina (vercel.json, en hora UTC).
import { timingSafeEqual } from "node:crypto";

/** Vercel manda «Authorization: Bearer <CRON_SECRET>». Sin secreto configurado no se acepta nada. */
export function autorizadoCron(req: Request) {
  const s = process.env.CRON_SECRET;
  if (!s || s.length < 16) return false;
  const a = Buffer.from(req.headers.get("authorization") ?? ""), b = Buffer.from(`Bearer ${s}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Dólar y pizarra (como mucho cada 6 horas) + dólar de los gastos agrícolas con fecha de pago (FB-437). */
export async function revisarCotizaciones() {
  const { actualizarCotizaciones } = await import("./cotizaciones");
  const { actualizarCotizacionGastos } = await import("./agro/gastos");
  await actualizarCotizaciones();
  const gastos = await actualizarCotizacionGastos();
  if (gastos) console.log(`[ERP] Dólar actualizado en ${gastos} gasto(s) agrícola(s) con fecha de pago`);
  return { gastos };
}

/** Recordatorios del calendario por mail (FB-297); de madrugada (antes de las 7 de Argentina) no se manda nada. */
export async function revisarRecordatorios() {
  const hora = new Date(Date.now() - 3 * 3600000).getUTCHours();
  if (hora < 7) return { enviados: 0, errores: 0, madrugada: true };
  const { enviarRecordatorios } = await import("./recordatorios");
  const r = await enviarRecordatorios();
  if (r.enviados || r.errores) console.log(`[ERP] Recordatorios del calendario: ${r.enviados} enviado(s), ${r.errores} con error`);
  return r;
}
