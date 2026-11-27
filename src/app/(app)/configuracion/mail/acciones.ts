"use server";
// FB-297: cuenta de mail para los recordatorios del calendario (guardar y mandar un mail de prueba).
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { enviarMail, guardarConfigMail } from "@/lib/mail";

export type EstadoMail = { ok?: boolean; mensaje?: string } | undefined;
const v = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function accionMail(_p: EstadoMail, f: FormData): Promise<EstadoMail> {
  try {
    const u = await requerirPermiso("configuracion.configurar");
    if (v(f, "op") === "probar") {
      await enviarMail({ para: [u.email], asunto: "Prueba de mail del ERP", texto: "Si te llegó este mail, los recordatorios del calendario ya pueden enviarse." });
      return { ok: true, mensaje: `Mail de prueba enviado a ${u.email}. Fijate en la bandeja de entrada (o en spam).` };
    }
    const c = await guardarConfigMail({ host: v(f, "host"), puerto: v(f, "puerto"), seguro: v(f, "seguro"), usuario: v(f, "usuario"), clave: v(f, "clave"), remitente: v(f, "remitente") });
    await auditar({ usuarioId: u.id, operacion: "CONFIGURAR_MAIL", modulo: "configuracion", despues: { host: c.host, puerto: c.puerto, usuario: c.usuario } });
    revalidatePath("/configuracion/mail");
    return { ok: true, mensaje: "Cuenta guardada. Tocá «Mandar mail de prueba» para comprobarla." };
  } catch (e) {
    return { ok: false, mensaje: `No se pudo: ${(e as Error).message}` };
  }
}
