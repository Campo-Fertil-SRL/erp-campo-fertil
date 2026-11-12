"use server";
import { revalidatePath } from "next/cache";
import { Decimal } from "decimal.js";
import { prisma } from "@/lib/db";
import { requerirPermiso } from "@/lib/auth";
import { auditar } from "@/lib/auditoria";
import { parsearNumero } from "@/lib/validaciones";
import { RUBROS_CICLO } from "@/lib/agro/estadoResultados";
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
    const razonSocialId = Number(t(f, "razonSocialId")) || null;
    if (razonSocialId && !(await prisma.razonSocial.findFirst({ where: { id: razonSocialId, activo: true } }))) return { mensaje: "Razón social inválida" };
    const g = await prisma.gastoAgroCiclo.create({ data: { ciclo, fecha: new Date(`${fecha}T00:00:00Z`), rubro, campoId, razonSocialId, descripcion: (descripcion || RUBROS_CICLO[rubro]).slice(0, 300), importe, usuarioId: u.id } });
    await auditar({ usuarioId: u.id, operacion: "CREAR", modulo: "gastos_agricolas", registroId: g.id, despues: { gastoDelCiclo: g } });
    revalidatePath("/resultado-agricola");
    return { ok: true, mensaje: `${RUBROS_CICLO[rubro]} cargado${campoId ? "" : ": se reparte entre todos los campos por ha sembradas"}.` };
  } catch (e) { return { mensaje: (e as Error).message }; }
}

export async function anularGastoCicloAccion(id: number) {
  const u = await requerirPermiso("gastos_agricolas.anular");
  const g = await prisma.gastoAgroCiclo.update({ where: { id }, data: { anulado: true } });
  await auditar({ usuarioId: u.id, operacion: "ANULAR", modulo: "gastos_agricolas", registroId: id, antes: { gastoDelCiclo: g } });
  revalidatePath("/resultado-agricola");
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
    revalidatePath("/resultado-agricola");
    return { ok: true, mensaje: `Precio por ha de ${tipo.nombre} guardado desde el ${desde.split("-").reverse().join("/")}.` };
  } catch (e) { return { mensaje: (e as Error).message }; }
}
