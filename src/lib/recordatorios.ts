// FB-297: recordatorios por mail de los eventos del calendario. El servidor revisa cada 15 minutos (desde las 7 de la
// mañana, hora argentina) qué eventos con aviso tienen una fecha dentro de sus «días antes» y manda un mail por cada
// fecha, una sola vez (queda registrado en ocurrencias_evento). Los pagos ya marcados como pagados no se avisan.
import { prisma } from "./db";
import { fechasEvento, REPETICIONES, type Repeticion } from "./calendario";
import { enviarMail, leerConfigMail, separarEmails } from "./mail";

const DIA = 86400000;
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const SEMANA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const fechaLarga = (f: Date) => `${SEMANA[f.getUTCDay()]} ${f.getUTCDate()} de ${MESES[f.getUTCMonth()]} de ${f.getUTCFullYear()}`;
const $ = (v: number, m: string) => `${m === "USD" ? "US$" : "$"} ${v.toLocaleString("es-AR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Hoy en Argentina (UTC-3), como fecha a las 00:00 UTC. */
export const hoyArgentina = (ahora: Date) => new Date(`${new Date(ahora.getTime() - 3 * 3600000).toISOString().slice(0, 10)}T00:00:00Z`);

export async function enviarRecordatorios(ahora = new Date()) {
  const r = { enviados: 0, errores: 0, sinConfig: false };
  if (!(await leerConfigMail())) { r.sinConfig = true; return r; }
  const hoy = hoyArgentina(ahora);
  const eventos = await prisma.eventoCalendario.findMany({
    where: { anulado: false, avisoDias: { not: null }, OR: [{ repetir: null, fecha: { gte: hoy } }, { repetir: { not: null }, OR: [{ repetirHasta: null }, { repetirHasta: { gte: hoy } }] }] },
    include: { ocurrencias: { where: { fecha: { gte: hoy } } } },
  });
  const base = process.env.ERP_DOMINIO ? `https://${process.env.ERP_DOMINIO.replace(/^https?:\/\//, "").replace(/\/+$/, "")}` : null;
  for (const e of eventos) {
    const dias = e.avisoDias!;
    for (const f of fechasEvento(e, hoy, new Date(hoy.getTime() + (dias + 1) * DIA))) {
      const oc = e.ocurrencias.find((o) => o.fecha.getTime() === f.getTime());
      if (oc?.avisoEnviadoEn) continue;
      if (e.importe && (e.repetir ? oc?.pagado : e.pagado)) continue; // ya pagado: no hace falta avisar
      const faltan = Math.round((f.getTime() - hoy.getTime()) / DIA);
      const cuando = faltan === 0 ? "Hoy" : faltan === 1 ? "Mañana" : `En ${faltan} días`;
      const mails = separarEmails(e.avisoEmails).validos;
      if (!mails.length && e.usuarioId) { const u = await prisma.usuario.findUnique({ where: { id: e.usuarioId }, select: { email: true } }); if (u) mails.push(u.email); }
      const imp = e.importe ? $(Number(e.importe), e.moneda) : null;
      const link = base ? `${base}/calendario?mes=${f.toISOString().slice(0, 7)}&dia=${f.toISOString().slice(0, 10)}` : null;
      const lineas = [`${cuando}, ${fechaLarga(f)}${e.hora ? ` a las ${e.hora}` : ""}:`, e.titulo, imp ? `Importe a pagar: ${imp}` : "", e.descripcion ?? "",
        e.repetir ? `(Se repite ${REPETICIONES[e.repetir as Repeticion] ?? ""})` : "", link ? `Ver en el calendario: ${link}` : ""].filter(Boolean);
      const html = `<p>${esc(lineas[0])}</p><p style="font-size:18px"><b>${esc(e.titulo)}</b></p>${imp ? `<p>Importe a pagar: <b>${esc(imp)}</b></p>` : ""}${e.descripcion ? `<p style="white-space:pre-line">${esc(e.descripcion)}</p>` : ""}${e.repetir ? `<p style="color:#666">Se repite ${esc(REPETICIONES[e.repetir as Repeticion] ?? "")}.</p>` : ""}${link ? `<p><a href="${esc(link)}">Ver en el calendario</a></p>` : ""}<p style="color:#888;font-size:12px">Recordatorio automático del ERP.</p>`;
      let error: string | null = null;
      try {
        await enviarMail({ para: mails, asunto: `Recordatorio: ${e.titulo}${imp ? ` (${imp})` : ""} · ${cuando.toLowerCase()}`, texto: lineas.join("\n"), html });
        r.enviados++;
      } catch (err) { error = String((err as Error)?.message ?? err).slice(0, 300); r.errores++; }
      await prisma.ocurrenciaEvento.upsert({ where: { eventoId_fecha: { eventoId: e.id, fecha: f } },
        update: error ? { avisoError: error } : { avisoEnviadoEn: ahora, avisoError: null },
        create: { eventoId: e.id, fecha: f, ...(error ? { avisoError: error } : { avisoEnviadoEn: ahora }) } });
    }
  }
  return r;
}

let iniciado = false;
/** Arranca la revisión periódica (la llama src/instrumentation.ts al iniciar el servidor). */
export function iniciarRecordatorios() {
  if (iniciado) return;
  iniciado = true;
  const revisar = async () => {
    const hora = new Date(Date.now() - 3 * 3600000).getUTCHours();
    if (hora < 7) return; // no mandar mails de madrugada
    try {
      const r = await enviarRecordatorios();
      if (r.enviados || r.errores) console.log(`[ERP] Recordatorios del calendario: ${r.enviados} enviado(s), ${r.errores} con error`);
    } catch (err) { console.error("[ERP] Recordatorios del calendario:", err); }
  };
  setTimeout(revisar, 60000).unref?.();
  setInterval(revisar, 15 * 60000).unref?.();
}
