"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { moverLotes } from "@/lib/agro/lotesCampos";

export type EstadoMover = { ok?: boolean; mensaje?: string } | undefined;

/** FB-162: pasa los lotes elegidos al campo de destino. */
export async function moverLotesAccion(_p: EstadoMover, f: FormData): Promise<EstadoMover> {
  try {
    const u = await requerirPermiso("lotes.editar");
    const ids = f.getAll("lotes").map(Number).filter((x) => Number.isInteger(x) && x > 0);
    const r = await moverLotes(ids, Number(f.get("campoId")), u.id);
    if (!r.ok) return { mensaje: r.mensaje };
    revalidatePath("/campos/lotes"); revalidatePath("/lotes"); revalidatePath("/campos");
    return { ok: true, mensaje: `${r.movidos} lote(s) pasados al campo elegido.` };
  } catch (e) { return { mensaje: (e as Error).message }; }
}
