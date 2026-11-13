"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { corregirSuperficieRepetida } from "@/lib/agro/superficies";
import { requerirPermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { crear } from "@/lib/entidades/servicio";
import type { EstadoRapido } from "@/components/FormRapido";
import { auditar } from "@/lib/auditoria";
import { cambiarFechasSiembra, registrarUsoGanadero, terminarUsoGanadero } from "@/lib/agro/ocupacion";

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
  revalidatePath(`/campos/${campoId}`); revalidatePath(`/campos/cultivos/${campoId}`);
  return { ok: true, mensaje: ok };
}

const t = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function agregarLoteAccion(campoId: number, _p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  return alta("lotes", campoId, { campoId: String(campoId), nombre: t(f, "nombre"), superficie: t(f, "superficie"), superficieProductiva: t(f, "superficieProductiva") }, "Lote agregado.");
}

export async function agregarCultivoAccion(campoId: number, _p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  // En una campaña por producto el cultivo es el de la campaña.
  const campania = /^\d+$/.test(t(f, "campaniaId")) ? await prisma.campania.findUnique({ where: { id: Number(t(f, "campaniaId")) } }) : null;
  const cultivoId = t(f, "cultivoId") || (campania?.cultivoId ? String(campania.cultivoId) : "");
  return alta("siembras", campoId, {
    loteId: t(f, "loteId"), campaniaId: t(f, "campaniaId"), cultivoId, superficieSembrada: t(f, "superficieSembrada"),
    fechaSiembra: t(f, "fechaSiembra"), fechaFin: t(f, "fechaFin"),
    // Con fecha de siembra ya pasada queda sembrada; con fecha futura (o sin fecha), planificada
    estado: t(f, "fechaSiembra") && t(f, "fechaSiembra") <= new Date().toISOString().slice(0, 10) ? "SEMBRADA" : "PLANIFICADA",
  }, "Cultivo agregado al lote.");
}

export async function registrarCosechaAccion(campoId: number, _p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  const r = await alta("cosechas", campoId, { siembraId: t(f, "siembraId"), fecha: t(f, "fecha"), toneladas: t(f, "toneladas"), humedad: t(f, "humedad"), precioTn: t(f, "precioTn"), destino: t(f, "destino") }, "Cosecha registrada.");
  // "Terminó la cosecha": la siembra queda cosechada y libera el lote desde esa fecha (FB-019)
  if (r?.ok && t(f, "terminada") === "SI") {
    const u = await requerirPermiso("siembras.editar");
    const s = await prisma.siembra.findUniqueOrThrow({ where: { id: Number(t(f, "siembraId")) } });
    await prisma.siembra.update({ where: { id: s.id }, data: { estado: "COSECHADA", fechaFin: new Date(`${t(f, "fecha")}T00:00:00Z`) } });
    await auditar({ usuarioId: u.id, operacion: "EDITAR", modulo: "siembras", registroId: s.id, antes: { estado: s.estado, fechaFin: s.fechaFin }, despues: { estado: "COSECHADA", fechaFin: t(f, "fecha") } });
    revalidatePath(`/campos/${campoId}`); revalidatePath(`/campos/cultivos/${campoId}`);
    return { ok: true, mensaje: "Cosecha registrada. La siembra quedó cosechada y el lote libre desde esa fecha." };
  }
  return r;
}

/** Ganado en un lote por período (FB-019). */
export async function agregarGanadoAccion(campoId: number, _p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  let u;
  try { u = await requerirPermiso("ganaderia.editar"); } catch (e) { return { mensaje: (e as Error).message }; }
  const r = await registrarUsoGanadero({ loteId: Number(t(f, "loteId")), hectareas: t(f, "hectareas"), desde: t(f, "desde"), hasta: t(f, "hasta"), observaciones: t(f, "observaciones") }, u.id);
  if (!r.ok) return { mensaje: r.error };
  revalidatePath(`/campos/${campoId}`); revalidatePath(`/campos/cultivos/${campoId}`);
  return { ok: true, mensaje: "Ganado cargado en el lote." };
}

/** Terminar (con la fecha en que se libera el lote) o anular un período de ganado. */
export async function terminarGanadoAccion(campoId: number, usoId: number, _p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  let u;
  try { u = await requerirPermiso("ganaderia.editar"); } catch (e) { return { mensaje: (e as Error).message }; }
  try {
    await terminarUsoGanadero(usoId, t(f, "hasta") || null, u.id, t(f, "anular") === "SI");
  } catch (e) { return { mensaje: (e as Error).message }; }
  revalidatePath(`/campos/${campoId}`); revalidatePath(`/campos/cultivos/${campoId}`);
  return { ok: true, mensaje: t(f, "anular") === "SI" ? "Período de ganado anulado." : "Listo: el lote queda libre desde esa fecha." };
}

/** FB-043: corrige los campos tildados (total del campo repetido como superficie de cada lote). */
export async function corregirSuperficiesAccion(f: FormData) {
  const u = await requerirPermiso("campos.editar");
  const ids = f.getAll("campo").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const n = ids.length ? await corregirSuperficieRepetida(ids, u.id) : 0;
  revalidatePath("/campos");
  redirect(`/campos/superficies?ok=${encodeURIComponent(n ? `Se corrigieron ${n} campo(s): la superficie de cada lote quedó para completar en su ficha.` : "No se tildó ningún campo.")}`);
}

/** FB-182: fechas de un cultivo (siembra y cuándo libera el lote) desde la pantalla de lotes y cultivos. */
export async function cambiarFechasCultivoAccion(campoId: number, siembraId: number, _p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("siembras.editar");
    const r = await cambiarFechasSiembra(siembraId, t(f, "fechaSiembra"), t(f, "fechaFin"), u.id);
    if (!r.ok) return { mensaje: r.error };
    revalidatePath(`/campos/cultivos/${campoId}`);
    revalidatePath(`/campos/${campoId}`);
    return { ok: true, mensaje: "Fechas guardadas." };
  } catch (e) { return { mensaje: (e as Error).message }; }
}
