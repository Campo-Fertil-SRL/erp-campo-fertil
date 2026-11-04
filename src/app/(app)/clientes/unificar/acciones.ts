"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { unificarClientes } from "@/lib/clientes/unificar";

/** Unifica clientes repetidos en uno (FB-159). */
export async function unificarAccion(destinoId: number, origenIds: number[]) {
  try {
    const u = await requerirPermiso("clientes.editar");
    const r = await unificarClientes(destinoId, origenIds, u.id);
    if (!r.ok) return { ok: false as const, mensaje: r.error };
    revalidatePath("/clientes");
    return { ok: true as const, mensaje: `Listo: ${r.nombres.join(", ")} → «${r.destino}». Se pasaron ${r.r.viajes} viaje(s), ${r.r.comprobantes} comprobante(s), ${r.r.cobranzas} cobranza(s), ${r.r.tarifas} tarifa(s)${r.r.reglas ? ` y ${r.r.reglas} regla(s) de comisión` : ""}.` };
  } catch (e) { return { ok: false as const, mensaje: (e as Error).message }; }
}
