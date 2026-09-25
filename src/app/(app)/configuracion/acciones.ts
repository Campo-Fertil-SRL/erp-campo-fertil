"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { cargarDemo, borrarDemo } from "@/lib/demo";
import { auditar } from "@/lib/auditoria";

export async function accionDemo(_p: { mensaje?: string; error?: boolean } | undefined, f: FormData) {
  const u = await requerirPermiso("configuracion.configurar");
  const op = String(f.get("op"));
  try {
    const mensaje = op === "borrar" ? await borrarDemo() : await cargarDemo();
    await auditar({ usuarioId: u.id, operacion: op === "borrar" ? "DEMO_BORRAR" : "DEMO_CARGAR", modulo: "configuracion", despues: { mensaje } });
    revalidatePath("/", "layout");
    return { mensaje };
  } catch (e) {
    return { mensaje: (e as Error).message, error: true };
  }
}
