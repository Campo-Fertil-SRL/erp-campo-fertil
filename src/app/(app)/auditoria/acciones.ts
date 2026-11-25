"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { cancelarAviso, programarAviso } from "@/lib/conectados";

export type EstadoAviso = { ok?: boolean; mensaje?: string } | undefined;

/** FB-286: avisar a todos que se va a actualizar el sistema (o cancelar el aviso). */
export async function avisoActualizacionAccion(_p: EstadoAviso, f: FormData): Promise<EstadoAviso> {
  try {
    const u = await requerirPermiso("configuracion.configurar");
    if (String(f.get("op")) === "cancelar") {
      const n = await cancelarAviso(u.id);
      revalidatePath("/auditoria");
      return { ok: true, mensaje: n ? "Aviso cancelado." : "No había un aviso pendiente." };
    }
    const minutos = Number(f.get("minutos"));
    if (!(minutos >= 1)) throw new Error("Elegí en cuántos minutos");
    const a = await programarAviso({ minutos, mensaje: String(f.get("mensaje") ?? ""), cerrarSesiones: f.get("cerrar") === "1" }, u.id);
    revalidatePath("/auditoria");
    return { ok: true, mensaje: `Aviso enviado: a todos les aparece el cartel con la cuenta regresiva hasta las ${a.hora.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Buenos_Aires" })}.` };
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
}
