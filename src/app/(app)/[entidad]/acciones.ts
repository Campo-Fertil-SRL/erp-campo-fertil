"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { revalorizarCosechas } from "@/lib/planta/contratos";
import { requerirPermiso, ErrorPermiso } from "@/lib/auth";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { crear, actualizar, cambiarActivo } from "@/lib/entidades/servicio";
import { cambiarEstadoEquipo, estadosManualesPermitidos } from "@/lib/flota/estados";
import { prisma } from "@/lib/db";
import { ESTADOS_ACTIVOS } from "@/lib/viajes/calculos";
import type { Errores } from "@/lib/entidades/validacion";
import { eliminarLote } from "@/lib/agro/lotesCampos";

export type EstadoForm = { errores?: Errores; mensaje?: string; valores?: Record<string, string> } | undefined;

export async function guardarEntidad(slug: string, id: number | null, _prev: EstadoForm, form: FormData): Promise<EstadoForm> {
  const def = obtenerEntidad(slug);
  if (!def) return { mensaje: "Módulo inexistente" };
  if (!id && def.sinAlta) return { mensaje: `${def.titulo}: se generan solas, no se cargan a mano` }; // FB-201
  const valores: Record<string, string> = {};
  for (const c of def.campos) valores[c.nombre] = c.tipo === "booleano" ? (form.get(c.nombre) === "on" ? "true" : "false") : String(form.get(c.nombre) ?? "");
  let usuario;
  try {
    usuario = await requerirPermiso(permisoDe(def, id ? "editar" : "crear"));
  } catch (e) {
    return { mensaje: (e as Error).message, valores };
  }
  const r = id ? await actualizar(def, id, valores, usuario.id) : await crear(def, valores, usuario.id);
  if (!r.ok) return { errores: r.errores, mensaje: r.errores._ ?? "Revisá los campos marcados", valores };
  if (VALORIZAN.includes(slug)) await revalorizarCosechas(); // FB-232: el precio de la cosecha depende de esto
  revalidatePath(`/${slug}`);
  redirect(`/${slug}/${r.id}?ok=${id ? "editado" : "creado"}`);
}

const VALORIZAN = ["cosechas", "siembras", "cultivos", "productos-carga"];

export async function cambiarActivoEntidad(slug: string, id: number, activo: boolean) {
  const def = obtenerEntidad(slug);
  if (!def) throw new Error("Módulo inexistente");
  const u = await requerirPermiso(permisoDe(def, "anular"));
  await cambiarActivo(def, id, activo, u.id);
  if (VALORIZAN.includes(slug)) await revalorizarCosechas();
  revalidatePath(`/${slug}`);
  redirect(`/${slug}/${id}?ok=${activo ? "activado" : "desactivado"}`);
}

export async function cambiarEstado(slug: string, equipoId: number, _prev: EstadoForm, form: FormData): Promise<EstadoForm> {
  const def = obtenerEntidad(slug);
  if (!def || def.modelo !== "equipo") return { mensaje: "Módulo inválido" };
  try {
    const u = await requerirPermiso(permisoDe(def, "editar"));
    const estadoId = Number(form.get("estadoId"));
    const motivo = String(form.get("motivo") ?? "").trim() || null;
    const fechaTxt = String(form.get("fecha") ?? "");
    const fecha = fechaTxt ? new Date(fechaTxt) : undefined;
    if (!estadoId) return { errores: { estadoId: "Elegí un estado" } };
    // FB-145: tractores y acoplados solo pasan a mano a taller / fuera de servicio (o vuelven de ahí a Disponible)
    if (slug !== "equipos") {
      const [eq, estados] = await Promise.all([
        prisma.equipo.findUniqueOrThrow({ where: { id: equipoId }, include: { estado: true } }),
        prisma.estadoEquipo.findMany({ where: { activo: true } }),
      ]);
      if (!estadosManualesPermitidos(estados, eq.estado.nombre).some((e) => e.id === estadoId)) return { errores: { estadoId: "Ese estado lo cambian los viajes" } };
      const enViaje = await prisma.viaje.findFirst({ where: { estado: { in: ESTADOS_ACTIVOS }, OR: [{ camionId: equipoId }, { acopladoId: equipoId }] }, select: { numero: true } });
      if (enViaje) return { errores: { estadoId: `Está en el viaje V-${String(enViaje.numero).padStart(5, "0")} en curso: finalizalo o anulalo primero` } };
    }
    if (fecha && (Number.isNaN(fecha.getTime()) || fecha > new Date(Date.now() + 60000))) return { errores: { fecha: "Fecha inválida (no puede ser futura)" } };
    await cambiarEstadoEquipo({ equipoId, estadoId, motivo, usuarioId: u.id, fecha });
  } catch (e) {
    if (e instanceof ErrorPermiso) return { mensaje: e.message };
    return { mensaje: (e as Error).message };
  }
  revalidatePath(`/${slug}/${equipoId}`);
  redirect(`/${slug}/${equipoId}?ok=estado`);
}

/** FB-451: elimina un lote sin nada cargado (si tiene algo, solo se puede desactivar). */
export async function eliminarLoteAccion(id: number) {
  const def = obtenerEntidad("lotes");
  if (!def) throw new Error("Módulo inexistente");
  const u = await requerirPermiso(permisoDe(def, "anular"));
  const r = await eliminarLote(id, u.id);
  if (!r.ok) redirect(`/lotes/${id}?error=${encodeURIComponent(r.error)}`);
  revalidatePath("/lotes"); revalidatePath(`/campos/cultivos/${r.campoId}`);
  redirect(`/campos/cultivos/${r.campoId}?ok=${encodeURIComponent("Lote eliminado.")}`);
}
