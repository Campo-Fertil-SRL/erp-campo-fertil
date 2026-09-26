"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { crear } from "@/lib/entidades/servicio";
import { prisma } from "@/lib/db";

export type EstadoCampanias = { ok?: boolean; mensaje?: string } | undefined;

/** Crea una campaña por cada producto elegido para un ciclo (ej. “Soja 2026/2027”, “Maíz 2026/2027”). */
export async function crearCampaniasPorProductoAccion(_p: EstadoCampanias, f: FormData): Promise<EstadoCampanias> {
  let u;
  try {
    u = await requerirPermiso("campanias.crear");
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
  const ciclo = String(f.get("ciclo") ?? "").trim();
  const cultivos = f.getAll("cultivoId").map(String).filter((x) => /^\d+$/.test(x));
  if (!cultivos.length) return { mensaje: "Marcá al menos un producto" };
  const def = obtenerEntidad("campanias")!;
  const creadas: string[] = [];
  const errores: string[] = [];
  for (const cultivoId of cultivos) {
    const cultivo = await prisma.cultivo.findUnique({ where: { id: Number(cultivoId) } });
    const r = await crear(def, { cultivoId, ciclo, nombre: "", estado: String(f.get("estado") ?? "PLANIFICADA"), fechaInicio: String(f.get("fechaInicio") ?? ""), fechaFin: String(f.get("fechaFin") ?? "") }, u.id);
    if (r.ok) creadas.push(cultivo?.nombre ?? cultivoId);
    else errores.push(`${cultivo?.nombre ?? cultivoId}: ${Object.values(r.errores).filter((x, i, a) => a.indexOf(x) === i).join(" · ")}`);
  }
  revalidatePath("/campanias");
  const partes = [creadas.length ? `Se crearon ${creadas.length} campaña(s): ${creadas.join(", ")} ${ciclo}.` : "", errores.length ? `No se crearon: ${errores.join(" | ")}` : ""];
  return { ok: creadas.length > 0 && !errores.length, mensaje: partes.filter(Boolean).join(" ") };
}
