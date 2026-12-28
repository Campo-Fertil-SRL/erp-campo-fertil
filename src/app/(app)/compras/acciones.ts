"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { crearOrden, actualizarOrden, cambiarEstadoOrden, recibirOrden, type EntradaOrden } from "@/lib/compras/ordenes";
import type { EstadoOC } from "@/lib/compras/calculos";

export type EstadoCompra = { errores?: Record<string, string>; mensaje?: string; ok?: boolean } | undefined;

const CAMPOS = ["fecha", "proveedorId", "depositoId", "centroCosto", "equipoId", "campoId", "fechaEntrega", "condicionPago", "observaciones"] as const;

function leerOrden(f: FormData): EntradaOrden {
  const g = (k: string) => String(f.get(k) ?? "").trim();
  const todos = (k: string) => f.getAll(k).map((v) => String(v).trim());
  const art = todos("linArticulo"), cant = todos("linCantidad"), precio = todos("linPrecio"), iva = todos("linIva"), det = todos("linDetalle"), mon = todos("linMoneda");
  return {
    ...(Object.fromEntries(CAMPOS.map((c) => [c, g(c)])) as Omit<EntradaOrden, "lineas">),
    lineas: art.map((a, i) => ({ articuloId: a, cantidad: cant[i] ?? "", precioUnitario: precio[i] ?? "", alicuotaIva: iva[i] ?? "21", detalle: det[i] ?? "", moneda: mon[i] ?? "" })), // FB-495: moneda por renglón
  };
}

export async function guardarOrdenAccion(id: number | null, _p: EstadoCompra, f: FormData): Promise<EstadoCompra> {
  let u;
  try {
    u = await requerirPermiso(id ? ["compras.crear", "compras.editar"] : "compras.crear");
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
  const entrada = leerOrden(f);
  const r = id ? await actualizarOrden(id, entrada, u.id) : await crearOrden(entrada, u.id);
  if (!r.ok) return { errores: r.errores, mensaje: r.errores.general ?? "Revisá los campos marcados" };
  revalidatePath("/compras");
  // Guardar y enviar a aprobación en un solo paso.
  if (String(f.get("enviar") ?? "") === "1") {
    const c = await cambiarEstadoOrden(r.id, "SOLICITADA", u.id, u.permisos);
    if (!c.ok) redirect(`/compras/${r.id}?error=${encodeURIComponent(c.error)}`);
  }
  redirect(`/compras/${r.id}?ok=${id ? "editada" : "creada"}`);
}

export async function cambiarEstadoOrdenAccion(id: number, _p: EstadoCompra, f: FormData): Promise<EstadoCompra> {
  let u;
  try {
    u = await requerirPermiso(["compras.crear", "compras.editar", "compras.aprobar", "compras.anular"]);
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
  const r = await cambiarEstadoOrden(id, String(f.get("estado")) as EstadoOC, u.id, u.permisos, String(f.get("observacion") ?? ""));
  if (!r.ok) return { mensaje: r.error };
  revalidatePath(`/compras/${id}`);
  revalidatePath("/compras");
  return { ok: true };
}

export async function recibirAccion(id: number, _p: EstadoCompra, f: FormData): Promise<EstadoCompra> {
  let u;
  try {
    u = await requerirPermiso("recepciones.crear");
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
  const g = (k: string) => String(f.get(k) ?? "").trim();
  const items = f.getAll("recItem").map(String);
  const cant = f.getAll("recCantidad").map(String), lote = f.getAll("recLote").map(String), venc = f.getAll("recVencimiento").map(String);
  const r = await recibirOrden(id, { fecha: g("fecha"), depositoId: g("depositoId"), remito: g("remito"), observaciones: g("observaciones"), lineas: items.map((itemId, i) => ({ itemId, cantidad: cant[i] ?? "", loteProveedor: lote[i] ?? "", vencimiento: venc[i] ?? "" })) }, u.id);
  if (!r.ok) return { errores: r.errores, mensaje: r.errores.general ?? "Revisá las cantidades marcadas" };
  revalidatePath(`/compras/${id}`);
  revalidatePath("/compras");
  revalidatePath("/stock");
  return { ok: true, mensaje: `Recepción registrada.${r.codigosCubiertas.length ? ` Cubiertas dadas de alta: ${r.codigosCubiertas[0]}${r.codigosCubiertas.length > 1 ? ` a ${r.codigosCubiertas.at(-1)}` : ""}.` : ""}` };
}
