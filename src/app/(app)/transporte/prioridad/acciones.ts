"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requerirPermiso } from "@/lib/auth";
import { cambiarEstadoEquipoTx } from "@/lib/flota/estados";
import { guardarPrioridades } from "@/lib/flota/prioridad";
import { ESTADOS_MANUALES_UNIDAD } from "@/lib/flota/estadosUnidad";

/** FB-172: guarda el estado (a mano) y la prioridad de carga de cada unidad. El estado va al tractor y a su acoplado. */
export async function guardarEstadoPrioridadAccion(f: FormData) {
  const u = await requerirPermiso("viajes.editar");
  const unidades = await prisma.unidad.findMany({ where: { activo: true }, include: { camion: { include: { estado: true } }, acoplado: { include: { estado: true } } } });
  const errores: string[] = [];
  const prioridades: { unidadId: number; prioridad: number | null }[] = [];
  for (const un of unidades) {
    const p = String(f.get(`prioridad_${un.id}`) ?? "").trim();
    if (p && !/^\d{1,3}$/.test(p)) { errores.push(`${un.camion.patente ?? un.camion.interno}: prioridad inválida`); continue; }
    prioridades.push({ unidadId: un.id, prioridad: p ? Number(p) || null : null });
  }
  if (errores.length) redirect(`/transporte/prioridad?error=${encodeURIComponent(errores.join(" · "))}`);
  // Estados a mano primero (pueden mover la prioridad: al pasar a Disponible va al final), después las prioridades elegidas
  for (const un of unidades) {
    const e = String(f.get(`estado_${un.id}`) ?? "");
    if (!e || e === un.camion.estado.nombre) continue;
    if (!ESTADOS_MANUALES_UNIDAD.includes(e)) continue;
    const estado = await prisma.estadoEquipo.findFirst({ where: { nombre: e, activo: true } });
    if (!estado) continue;
    await prisma.$transaction(async (tx) => {
      for (const eq of [un.camion, un.acoplado]) if (eq && eq.estadoId !== estado.id) await cambiarEstadoEquipoTx(tx, { equipoId: eq.id, estadoId: estado.id, motivo: "Cambio de estado de la unidad (a mano)", usuarioId: u.id });
    });
  }
  await guardarPrioridades(prioridades, u.id);
  revalidatePath("/transporte"); revalidatePath("/transporte/prioridad");
  redirect("/transporte/prioridad?ok=1");
}
