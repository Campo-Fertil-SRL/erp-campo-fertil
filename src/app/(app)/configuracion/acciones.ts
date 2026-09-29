"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { cargarDemo, borrarDemo } from "@/lib/demo";
import { auditar } from "@/lib/auditoria";
import { cargarViajesEjemplo, borrarViajesEjemplo } from "@/lib/viajes/ejemplos";

export async function accionDemo(_p: { mensaje?: string; error?: boolean } | undefined, f: FormData) {
  const u = await requerirPermiso("configuracion.configurar");
  const op = String(f.get("op"));
  try {
    // Regenerar = borrar SOLO lo marcado como demo y volver a cargarlo (los datos reales no se tocan)
    const mensaje = op === "borrar" ? await borrarDemo() : op === "regenerar" ? `${await borrarDemo()} ${await cargarDemo()}` : await cargarDemo();
    await auditar({ usuarioId: u.id, operacion: op === "borrar" ? "DEMO_BORRAR" : op === "regenerar" ? "DEMO_REGENERAR" : "DEMO_CARGAR", modulo: "configuracion", despues: { mensaje } });
    revalidatePath("/", "layout");
    return { mensaje };
  } catch (e) {
    return { mensaje: (e as Error).message, error: true };
  }
}

/** Viajes de ejemplo para ver comisiones de choferes (FB-016): se generan con los datos cargados y se borran con un botón. */
export async function accionViajesEjemplo(_p: { mensaje?: string; error?: boolean } | undefined, f: FormData) {
  const u = await requerirPermiso("configuracion.configurar");
  const r = String(f.get("op")) === "borrar" ? await borrarViajesEjemplo(u.id) : await cargarViajesEjemplo(u.id);
  if (r.ok) revalidatePath("/", "layout");
  return { mensaje: r.mensaje, error: !r.ok };
}
