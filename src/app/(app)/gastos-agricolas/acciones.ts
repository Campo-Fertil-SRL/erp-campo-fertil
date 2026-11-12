"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { crearGasto, calcularDistribucion, basesDistribucion, anularGastoAgricola, type EntradaGasto } from "@/lib/agro/gastos";

function leer(f: FormData): EntradaGasto {
  const g = (k: string) => String(f.get(k) ?? "");
  const valores: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("valor_")) valores[k.slice(6)] = String(v);
  return { fecha: g("fecha"), campaniaId: g("campaniaId"), categoriaId: g("categoriaId"), descripcion: g("descripcion"), proveedorId: g("proveedorId"), importe: g("importe"), clase: g("clase"), metodo: g("metodo"), campoId: g("campoId"), siembraId: g("siembraId"), razonSocialId: g("razonSocialId"), valores };
}

export async function siembrasDeCampania(campaniaId: string, campoId: string) {
  await requerirPermiso("gastos_agricolas.crear");
  if (!campaniaId) return [];
  return basesDistribucion(Number(campaniaId), campoId ? Number(campoId) : null);
}

export async function vistaPrevia(f: FormData) {
  await requerirPermiso("gastos_agricolas.crear");
  try {
    const r = await calcularDistribucion(leer(f));
    return { reparto: r.reparto.map((x) => ({ nombre: x.nombre, porcentaje: x.porcentaje.toFixed(2), importe: x.importe.toFixed(2) })) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function guardarGasto(_p: { error?: string } | undefined, f: FormData) {
  const u = await requerirPermiso("gastos_agricolas.crear");
  const r = await crearGasto(leer(f), u.id);
  if (!r.ok) return { error: r.error };
  revalidatePath("/gastos-agricolas");
  redirect(`/gastos-agricolas/${r.id}?ok=1`);
}

export async function anularGastoAccion(id: number) {
  const u = await requerirPermiso("gastos_agricolas.anular");
  await anularGastoAgricola(id, u.id);
  revalidatePath(`/gastos-agricolas/${id}`);
  redirect(`/gastos-agricolas/${id}?ok=anulado`);
}
