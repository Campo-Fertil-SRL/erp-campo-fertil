"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { obtenerUsuario, requerirPermiso, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { anularCarga, borrarCargasImportadas, crearCarga } from "@/lib/flota/combustible";
import { borrarCargasDefinitivo } from "@/lib/flota/acopio";
import { anularMantenimiento, crearMantenimiento } from "@/lib/flota/mantenimiento";
import { altaCubiertas, cambiarEstadoCubierta, instalarCubierta, retirarCubierta } from "@/lib/flota/cubiertas";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { crear, cambiarActivo } from "@/lib/entidades/servicio";

export type EstadoFlota = { ok?: boolean; mensaje?: string; errores?: Record<string, string>; valores?: Record<string, string> } | undefined;

const t = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const fecha = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
const valoresDe = (f: FormData) => Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;

// ───────── Combustible ─────────

/** Carga de combustible: la hace quien tiene combustible.crear, o el chofer para el camión de un viaje suyo en curso. */
export async function crearCargaAccion(_p: EstadoFlota, f: FormData): Promise<EstadoFlota> {
  const valores = valoresDe(f);
  const u = await obtenerUsuario();
  if (!u) return { mensaje: "Sesión vencida", valores };
  let choferId = t(f, "choferId");
  if (!tienePermiso(u, "combustible.crear")) {
    if (!tienePermiso(u, "chofer_app.editar")) return { mensaje: "No tenés permiso para cargar combustible", valores };
    const chofer = await prisma.chofer.findFirst({ where: { usuarioId: u.id } });
    const viaje = chofer && (await prisma.viaje.findFirst({ where: { id: Number(t(f, "viajeId")) || 0, choferId: chofer.id, camionId: Number(t(f, "equipoId")) || 0 } }));
    if (!viaje) return { mensaje: "Solo podés cargar combustible del camión de un viaje tuyo", valores };
    choferId = String(chofer!.id);
  }
  const r = await crearCarga({
    fecha: t(f, "fecha"), equipoId: t(f, "equipoId"), choferId, proveedorId: t(f, "proveedorId"), viajeId: t(f, "viajeId"), laborId: t(f, "laborId"),
    litros: t(f, "litros"), precioLitro: t(f, "precioLitro"), odometro: t(f, "odometro"), horometro: t(f, "horometro"), tanqueLleno: f.get("tanqueLleno") === "on",
    comprobante: t(f, "comprobante"), observaciones: t(f, "observaciones"),
  }, u.id);
  if (!r.ok) return { errores: r.errores, mensaje: r.errores._ ?? "Revisá los datos", valores };
  revalidatePath("/flota/combustible");
  revalidatePath("/chofer");
  return { ok: true, mensaje: "Carga registrada." };
}

export async function anularCargaAccion(id: number) {
  const u = await requerirPermiso("combustible.anular");
  await anularCarga(id, u.id);
  revalidatePath("/flota/combustible");
}

// ───────── Mantenimiento ─────────

export async function crearMantenimientoAccion(_p: EstadoFlota, f: FormData): Promise<EstadoFlota> {
  const valores = valoresDe(f);
  let u;
  try {
    u = await requerirPermiso("mantenimiento.crear");
  } catch (e) {
    return { mensaje: (e as Error).message, valores };
  }
  const articulos = f.getAll("repArticulo").map(String), depositos = f.getAll("repDeposito").map(String), cantidades = f.getAll("repCantidad").map(String);
  const r = await crearMantenimiento({
    equipoId: t(f, "equipoId"), fecha: t(f, "fecha"), tipo: t(f, "tipo"), servicio: t(f, "servicio"), km: t(f, "km"), horas: t(f, "horas"), tallerId: t(f, "tallerId"),
    descripcion: t(f, "descripcion"), manoObra: t(f, "manoObra"), proximaFecha: t(f, "proximaFecha"), proximoKm: t(f, "proximoKm"), proximasHoras: t(f, "proximasHoras"),
    repuestos: articulos.map((a, i) => ({ articuloId: a, depositoId: depositos[i] ?? "", cantidad: cantidades[i] ?? "" })).filter((x) => x.articuloId),
  }, u.id);
  if (!r.ok) return { errores: r.errores, mensaje: r.errores._ ?? "Revisá los datos", valores };
  revalidatePath("/flota/mantenimiento");
  return { ok: true, mensaje: "Mantenimiento registrado." };
}

export async function anularMantenimientoAccion(id: number, f: FormData) {
  const u = await requerirPermiso("mantenimiento.anular");
  await anularMantenimiento(id, u.id, t(f, "motivo") || "sin motivo");
  revalidatePath("/flota/mantenimiento");
}

// ───────── Cubiertas ─────────

export async function altaCubiertasAccion(_p: EstadoFlota, f: FormData): Promise<EstadoFlota> {
  try {
    const u = await requerirPermiso("cubiertas.crear");
    const codigos = await altaCubiertas({
      cantidad: Number(t(f, "cantidad")), marca: t(f, "marca"), modelo: t(f, "modelo"), medida: t(f, "medida"), proveedorId: Number(t(f, "proveedorId")) || null,
      fechaCompra: fecha(t(f, "fechaCompra")), costoUnitario: (t(f, "costoUnitario") || "0").replace(/\./g, "").replace(",", "."),
    }, u.id);
    revalidatePath("/flota/cubiertas");
    return { ok: true, mensaje: `Alta de ${codigos.length} cubierta(s): ${codigos[0]}${codigos.length > 1 ? ` a ${codigos[codigos.length - 1]}` : ""}.` };
  } catch (e) {
    return { mensaje: (e as Error).message, valores: valoresDe(f) };
  }
}

/** Instalar, retirar, reparar, recapar, volver a stock o dar de baja una cubierta. */
export async function moverCubiertaAccion(id: number, _p: EstadoFlota, f: FormData): Promise<EstadoFlota> {
  try {
    const u = await requerirPermiso("cubiertas.editar");
    const accion = t(f, "accion");
    const dia = fecha(t(f, "fecha")) ?? new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
    const km = Number(t(f, "km").replace(/\./g, ""));
    if (accion === "INSTALAR") {
      if (!Number.isInteger(km) || km < 0) throw new Error("Indicá los km del equipo al instalar");
      await instalarCubierta(id, { equipoId: Number(t(f, "equipoId")), posicion: t(f, "posicion"), km, fecha: dia }, u.id);
    } else if (accion === "RETIRAR") {
      if (!Number.isInteger(km) || km < 0) throw new Error("Indicá los km del equipo al retirar");
      await retirarCubierta(id, { km, fecha: dia, motivo: t(f, "detalle") }, u.id);
    } else if (["REPARACION", "RECAPADO", "STOCK", "BAJA"].includes(accion)) {
      if (accion === "BAJA" && !(await requerirPermiso("cubiertas.anular"))) throw new Error("Sin permiso");
      const costo = t(f, "costo").replace(/\./g, "").replace(",", ".");
      await cambiarEstadoCubierta(id, accion as "REPARACION" | "RECAPADO" | "STOCK" | "BAJA", { fecha: dia, detalle: t(f, "detalle"), costo: costo || null }, u.id);
    } else throw new Error("Acción inválida");
    revalidatePath("/flota/cubiertas");
    return { ok: true, mensaje: "Listo." };
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
}

// ───────── Documentación desde la ficha del equipo ─────────

export async function agregarDocumentoAccion(equipoId: number, _p: EstadoFlota, f: FormData): Promise<EstadoFlota> {
  let u;
  try {
    u = await requerirPermiso("documentacion.crear");
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
  const def = obtenerEntidad("documentos")!;
  const r = await crear(def, { tipoDocumentoId: t(f, "tipoDocumentoId"), equipoId: String(equipoId), numero: t(f, "numero"), emision: t(f, "emision"), vencimiento: t(f, "vencimiento"), observaciones: t(f, "observaciones") }, u.id);
  if (!r.ok) return { errores: r.errores, mensaje: r.errores._ ?? "Revisá los datos" };
  revalidatePath("/flota");
  return { ok: true, mensaje: "Documento agregado." };
}

export async function quitarDocumentoAccion(documentoId: number, ruta: string) {
  const u = await requerirPermiso("documentacion.anular");
  await cambiarActivo(obtenerEntidad("documentos")!, documentoId, false, u.id);
  revalidatePath(ruta);
}

/** FB-335: borrar definitivamente las cargas importadas (solo Administrador; se confirma escribiendo la cantidad). */
export async function borrarCargasImportadasAccion(f: FormData) {
  const u = await requerirPermiso("combustible.importar");
  const volver = (m: string) => redirect(`/flota/combustible?borrado=${encodeURIComponent(m)}#borrar-importadas`);
  if (u.rolCodigo !== "ADMINISTRADOR") return volver("Error: solo un administrador puede borrar cargas");
  const esperadas = Number(t(f, "esperadas"));
  if (!Number.isInteger(esperadas) || t(f, "confirmacion") !== String(esperadas)) return volver("Error: para confirmar, escribí la cantidad de cargas a borrar");
  const r = await borrarCargasImportadas({ desde: fecha(t(f, "bdesde")), hasta: fecha(t(f, "bhasta")) }, esperadas, u.id);
  revalidatePath("/flota/combustible");
  return volver(r.ok ? `Se borraron ${r.borradas} cargas importadas. Ya podés volver a importarlas.` : `Error: ${r.error}`);
}

/** FB-387: borrar definitivamente cargas elegidas (solo administradores). Las del acopio devuelven los litros. */
export async function borrarCargasElegidasAccion(ids: number[]) {
  const u = await requerirPermiso("combustible.anular");
  if (u.rolCodigo !== "ADMINISTRADOR") throw new Error("Solo un administrador puede borrar definitivamente");
  const r = await borrarCargasDefinitivo(ids.filter((i) => Number.isInteger(i)), u.id);
  revalidatePath("/flota/combustible");
  revalidatePath("/flota/acopios", "layout");
  return r;
}
