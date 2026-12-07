"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { ingresarStock, ajustarStock, transferirStock, darDeBajaStock, entregarATercero, loteDeFormulario, normalizarLote } from "@/lib/agro/stock";
import { parsearNumero } from "@/lib/validaciones";

export type EstadoStock = { mensaje?: string; ok?: boolean } | undefined;
const fechaDe = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
const n = (s: string) => { const p = parsearNumero(s); return p && p !== "NaN" ? p : null; };

export async function ingresoAccion(_p: EstadoStock, f: FormData): Promise<EstadoStock> {
  try {
    const u = await requerirPermiso("stock.crear");
    const g = (k: string) => String(f.get(k) ?? "").trim();
    const cantidad = n(g("cantidad")), costo = n(g("costoUnitario")), fecha = fechaDe(g("fecha"));
    if (!g("articuloId") || !g("depositoId")) return { mensaje: "Elegí artículo y depósito" };
    if (!cantidad) return { mensaje: "Cantidad inválida" };
    if (costo === null) return { mensaje: "Costo unitario inválido" };
    if (!fecha) return { mensaje: "Fecha inválida" };
    await ingresarStock({
      articuloId: Number(g("articuloId")), depositoId: Number(g("depositoId")), cantidad, costoUnitario: costo, fecha,
      proveedorId: g("proveedorId") ? Number(g("proveedorId")) : null, loteProveedor: g("loteProveedor") || null,
      vencimiento: fechaDe(g("vencimiento")), comprobante: g("comprobante") || null, observaciones: g("observaciones") || null,
    }, u.id);
    revalidatePath("/stock");
    return { ok: true, mensaje: "Ingreso registrado." };
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
}

export async function ajusteAccion(_p: EstadoStock, f: FormData): Promise<EstadoStock> {
  try {
    const u = await requerirPermiso("stock.editar");
    const g = (k: string) => String(f.get(k) ?? "").trim();
    const contada = n(g("cantidadContada"));
    if (contada === null) return { mensaje: "Cantidad contada inválida" };
    const r = await ajustarStock({ articuloId: Number(g("articuloId")), depositoId: Number(g("depositoId")), cantidadContada: contada, motivo: g("motivo"), fecha: fechaDe(g("fecha")) ?? new Date(), lote: g("loteNuevo") ? normalizarLote(g("loteNuevo")) : loteDeFormulario(g("lote")), vencimiento: fechaDe(g("vencimiento")) }, u.id);
    revalidatePath("/stock");
    return { ok: true, mensaje: `Ajuste registrado (diferencia ${r.diferencia}).` };
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
}

export async function transferenciaAccion(_p: EstadoStock, f: FormData): Promise<EstadoStock> {
  try {
    const u = await requerirPermiso("stock.crear");
    const g = (k: string) => String(f.get(k) ?? "").trim();
    const cantidad = n(g("cantidad")), fecha = fechaDe(g("fecha"));
    if (!g("articuloId")) return { mensaje: "Elegí el artículo" };
    if (!cantidad) return { mensaje: "Cantidad inválida" };
    if (!fecha) return { mensaje: "Fecha inválida" };
    await transferirStock({ articuloId: Number(g("articuloId")), desdeId: Number(g("desdeId")), haciaId: Number(g("haciaId")), cantidad, fecha, observaciones: g("observaciones") || null, lote: loteDeFormulario(g("lote")) }, u.id);
    revalidatePath("/stock");
    return { ok: true, mensaje: "Transferencia registrada." };
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
}

export async function bajaAccion(_p: EstadoStock, f: FormData): Promise<EstadoStock> {
  try {
    const u = await requerirPermiso("stock.editar");
    const g = (k: string) => String(f.get(k) ?? "").trim();
    const cantidad = n(g("cantidad"));
    if (!g("articuloId")) return { mensaje: "Elegí el artículo" };
    if (!cantidad) return { mensaje: "Cantidad inválida" };
    await darDeBajaStock({ articuloId: Number(g("articuloId")), depositoId: Number(g("depositoId")), cantidad, motivo: g("motivo"), fecha: fechaDe(g("fecha")) ?? new Date(), lote: loteDeFormulario(g("lote")) }, u.id);
    revalidatePath("/stock");
    return { ok: true, mensaje: "Baja registrada." };
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
}

/** FB-334: entrega de mercadería a un tercero. */
export async function entregaAccion(_p: EstadoStock, f: FormData): Promise<EstadoStock> {
  try {
    const u = await requerirPermiso("stock.crear");
    const g = (k: string) => String(f.get(k) ?? "").trim();
    const cantidad = n(g("cantidad"));
    if (!g("articuloId")) return { mensaje: "Elegí el artículo" };
    if (!cantidad) return { mensaje: "Cantidad inválida" };
    await entregarATercero({ articuloId: Number(g("articuloId")), depositoId: Number(g("depositoId")), cantidad, destinatario: g("destinatario"), comprobante: g("comprobante") || null, observaciones: g("observaciones") || null, fecha: fechaDe(g("fecha")) ?? new Date(), lote: loteDeFormulario(g("lote")) }, u.id);
    revalidatePath("/stock");
    return { ok: true, mensaje: "Entrega registrada." };
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
}
