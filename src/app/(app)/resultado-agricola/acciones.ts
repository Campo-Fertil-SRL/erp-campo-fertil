"use server";
import { revalidatePath } from "next/cache";
import { Decimal } from "decimal.js";
import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { requerirPermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { parsearNumero } from "@/lib/validaciones";
import { CRITERIOS_REPARTO, RUBROS_CICLO } from "@/lib/agro/estadoResultados";
import { campaniaCerrada, cerrarCampania, reabrirCampania } from "@/lib/agro/cierreAgricola";
import { redirect } from "next/navigation";
import type { EstadoRapido } from "@/components/FormRapido";

const t = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Gasto del ciclo (FB-084): mano de obra (todos los campos, por ha sembradas), luz o internet de un campo, etc. */
export async function guardarGastoCicloAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("gastos_agricolas.crear");
    const ciclo = t(f, "ciclo"), fecha = t(f, "fecha"), rubro = t(f, "rubro"), descripcion = t(f, "descripcion");
    const importe = parsearNumero(t(f, "importe"));
    if (!/^\d{4}\/\d{4}$/.test(ciclo)) return { mensaje: "Elegí la campaña" };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { mensaje: "Fecha inválida", errores: { fecha: "Obligatoria" } };
    if (!RUBROS_CICLO[rubro]) return { mensaje: "Elegí el rubro", errores: { rubro: "Obligatorio" } };
    if (!importe || importe === "NaN" || !new Decimal(importe).gt(0)) return { mensaje: "Importe inválido", errores: { importe: "Mayor a 0" } };
    const campoId = Number(t(f, "campoId")) || null;
    if (campoId && !(await prisma.campo.findUnique({ where: { id: campoId } }))) return { mensaje: "Campo inexistente" };
    // FB-262: criterio de reparto (sin campo) y campaña cerrada
    const criterio = campoId ? "HA_SEMBRADAS" : t(f, "criterio") || "HA_SEMBRADAS";
    if (!CRITERIOS_REPARTO[criterio]) return { mensaje: "Criterio de reparto inválido", errores: { criterio: "Elegí uno" } };
    if (await campaniaCerrada(ciclo)) return { mensaje: `La campaña ${ciclo} está cerrada: para cargar un ajuste, reabrila (queda registrado quién y por qué)` };
    const razonSocialId = Number(t(f, "razonSocialId")) || null;
    if (razonSocialId && !(await prisma.razonSocial.findFirst({ where: { id: razonSocialId, activo: true } }))) return { mensaje: "Razón social inválida" };
    const g = await prisma.gastoAgroCiclo.create({ data: { ciclo, fecha: new Date(`${fecha}T00:00:00Z`), rubro, campoId, razonSocialId, criterio, descripcion: (descripcion || RUBROS_CICLO[rubro]).slice(0, 300), importe, usuarioId: u.id } });
    await auditar({ usuarioId: u.id, operacion: "CREAR", modulo: "gastos_agricolas", registroId: g.id, despues: { gastoDelCiclo: g } });
    revalidatePath("/resultado-agricola"); revalidatePath("/labores/gastos");
    return { ok: true, mensaje: `${RUBROS_CICLO[rubro]} cargado${campoId ? "" : `: ${CRITERIOS_REPARTO[criterio].toLowerCase()}`}${criterio === "MANUAL" ? ". Cargá el % de cada campo con «Reparto»" : ""}.` };
  } catch (e) { return { mensaje: (e as Error).message }; }
}

export async function anularGastoCicloAccion(id: number) {
  const u = await requerirPermiso("gastos_agricolas.anular");
  const x = await prisma.gastoAgroCiclo.findUnique({ where: { id } });
  if (x && (await campaniaCerrada(x.ciclo))) throw new Error(`La campaña ${x.ciclo} está cerrada: reabrila para anular un gasto`);
  const g = await prisma.gastoAgroCiclo.update({ where: { id }, data: { anulado: true } });
  await auditar({ usuarioId: u.id, operacion: "ANULAR", modulo: "gastos_agricolas", registroId: id, antes: { gastoDelCiclo: g } });
  revalidatePath("/resultado-agricola"); revalidatePath("/labores/gastos");
}

/** Precio por ha de un tipo de labor desde una fecha (FB-084): rige hasta que se cargue otro. */
export async function guardarTarifaAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("gastos_agricolas.crear");
    const tipoLaborId = Number(t(f, "tipoLaborId")), desde = t(f, "desde");
    const precio = parsearNumero(t(f, "precioHa"));
    if (!tipoLaborId) return { mensaje: "Elegí el tipo de labor", errores: { tipoLaborId: "Obligatorio" } };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desde)) return { mensaje: "Fecha inválida", errores: { desde: "Obligatoria" } };
    if (!precio || precio === "NaN" || new Decimal(precio).isNegative()) return { mensaje: "Precio inválido", errores: { precioHa: "Número" } };
    const tipo = await prisma.tipoLabor.findUnique({ where: { id: tipoLaborId } });
    if (!tipo) return { mensaje: "Tipo de labor inexistente" };
    const clave = { tipoLaborId_desde: { tipoLaborId, desde: new Date(`${desde}T00:00:00Z`) } };
    const antes = await prisma.tarifaLaborHa.findUnique({ where: clave });
    const x = await prisma.tarifaLaborHa.upsert({ where: clave, create: { tipoLaborId, desde: new Date(`${desde}T00:00:00Z`), precioHa: precio, usuarioId: u.id }, update: { precioHa: precio, usuarioId: u.id } });
    await auditar({ usuarioId: u.id, operacion: antes ? "EDITAR" : "CREAR", modulo: "labores", registroId: x.id, antes, despues: { precioPorHa: x } });
    revalidatePath("/resultado-agricola"); revalidatePath("/labores/gastos");
    return { ok: true, mensaje: `Precio por ha de ${tipo.nombre} guardado desde el ${desde.split("-").reverse().join("/")}.` };
  } catch (e) { return { mensaje: (e as Error).message }; }
}

/** FB-262: cambia el criterio de reparto de un gasto de la campaña sin campo (y el % de cada campo si es manual). Se audita. */
export async function guardarRepartoAccion(id: number, f: FormData) {
  const u = await requerirPermiso("gastos_agricolas.editar");
  const antes = await prisma.gastoAgroCiclo.findUnique({ where: { id } });
  if (!antes || antes.anulado) throw new Error("Gasto inexistente o anulado");
  if (await campaniaCerrada(antes.ciclo)) redirect(`/resultado-agricola/gasto/${id}?error=${encodeURIComponent(`La campaña ${antes.ciclo} está cerrada: reabrila para cambiar el reparto`)}`);
  const criterio = t(f, "criterio");
  if (!CRITERIOS_REPARTO[criterio]) redirect(`/resultado-agricola/gasto/${id}?error=${encodeURIComponent("Elegí el criterio")}`);
  let repartoManual: Record<string, number> | null = null;
  if (criterio === "MANUAL") {
    repartoManual = {};
    for (const [k, v] of f.entries()) {
      const m = /^pct__(\d+)$/.exec(k);
      if (!m || !String(v).trim()) continue;
      const n = Number(parsearNumero(String(v)) ?? "NaN");
      if (!Number.isFinite(n) || n < 0) redirect(`/resultado-agricola/gasto/${id}?error=${encodeURIComponent("Revisá los porcentajes")}`);
      if (n > 0) repartoManual[m[1]] = n;
    }
    const suma = Object.values(repartoManual).reduce((a, x) => a + x, 0);
    if (suma > 100.0001) redirect(`/resultado-agricola/gasto/${id}?error=${encodeURIComponent(`Los porcentajes suman ${suma} %: no pueden pasar de 100`)}`);
  }
  const g = await prisma.gastoAgroCiclo.update({ where: { id }, data: { criterio, repartoManual: repartoManual ?? Prisma.DbNull } });
  await auditar({ usuarioId: u.id, operacion: "EDITAR", modulo: "gastos_agricolas", registroId: id, antes: { gastoDelCiclo: antes }, despues: { gastoDelCiclo: g, motivo: t(f, "motivo") || null } });
  revalidatePath("/resultado-agricola"); revalidatePath("/labores/gastos");
  redirect(`/resultado-agricola?vista=config&ciclo=${encodeURIComponent(antes.ciclo)}&ok=${encodeURIComponent("Reparto guardado")}`);
}

/** FB-262: cierra una campaña: guarda cómo está el resultado; lo que cambie después se ve como ajuste posterior. */
export async function cerrarCampaniaAccion(ciclo: string, f: FormData) {
  const u = await requerirPermiso("resultado_agricola.configurar");
  const r = await cerrarCampania(ciclo, t(f, "observaciones"), u.id);
  revalidatePath("/resultado-agricola"); revalidatePath("/labores/gastos");
  redirect(`/resultado-agricola?vista=config&ciclo=${encodeURIComponent(ciclo)}&${r.ok ? `ok=${encodeURIComponent(`Campaña ${ciclo} cerrada`)}` : `error=${encodeURIComponent(r.error)}`}`);
}

export async function reabrirCampaniaAccion(ciclo: string, f: FormData) {
  const u = await requerirPermiso("resultado_agricola.configurar");
  const r = await reabrirCampania(ciclo, t(f, "motivo"), u.id);
  revalidatePath("/resultado-agricola"); revalidatePath("/labores/gastos");
  redirect(`/resultado-agricola?vista=config&ciclo=${encodeURIComponent(ciclo)}&${r.ok ? `ok=${encodeURIComponent(`Campaña ${ciclo} reabierta`)}` : `error=${encodeURIComponent(r.error)}`}`);
}
