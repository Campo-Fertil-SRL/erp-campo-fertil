"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { crear } from "@/lib/entidades/servicio";
import type { EstadoRapido } from "@/components/FormRapido";

/** Altas rápidas desde la ficha del campo: lotes, cultivos del lote (siembras) y cosechas. */
async function alta(slug: string, campoId: number, valores: Record<string, string>, ok: string): Promise<EstadoRapido> {
  const def = obtenerEntidad(slug)!;
  let u;
  try {
    u = await requerirPermiso(permisoDe(def, "crear"));
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
  const r = await crear(def, valores, u.id);
  if (!r.ok) return { errores: r.errores, mensaje: r.errores._ ?? "Revisá los datos" };
  revalidatePath(`/campos/${campoId}`);
  return { ok: true, mensaje: ok };
}

const t = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function agregarLoteAccion(campoId: number, _p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  return alta("lotes", campoId, { campoId: String(campoId), nombre: t(f, "nombre"), superficie: t(f, "superficie"), superficieProductiva: t(f, "superficieProductiva"), haGanaderas: t(f, "haGanaderas") }, "Lote agregado.");
}

export async function agregarCultivoAccion(campoId: number, _p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  // En una campaña por producto el cultivo es el de la campaña.
  const campania = /^\d+$/.test(t(f, "campaniaId")) ? await prisma.campania.findUnique({ where: { id: Number(t(f, "campaniaId")) } }) : null;
  const cultivoId = t(f, "cultivoId") || (campania?.cultivoId ? String(campania.cultivoId) : "");
  return alta("siembras", campoId, {
    loteId: t(f, "loteId"), campaniaId: t(f, "campaniaId"), cultivoId, superficieSembrada: t(f, "superficieSembrada"),
    fechaSiembra: t(f, "fechaSiembra"), estado: t(f, "fechaSiembra") ? "SEMBRADA" : "PLANIFICADA",
  }, "Cultivo agregado al lote.");
}

export async function registrarCosechaAccion(campoId: number, _p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  return alta("cosechas", campoId, { siembraId: t(f, "siembraId"), fecha: t(f, "fecha"), toneladas: t(f, "toneladas"), humedad: t(f, "humedad"), precioTn: t(f, "precioTn"), destino: t(f, "destino") }, "Cosecha registrada.");
}
