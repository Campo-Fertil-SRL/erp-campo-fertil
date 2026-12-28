"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { registrarMovimientoInterno } from "@/lib/agro/movimientoInterno";
import { ingresarStock, ajustarStock, transferirStock, darDeBajaStock, entregarATercero, loteDeFormulario, normalizarLote, movimientosEnLote, remitosPorDeposito } from "@/lib/agro/stock";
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

/**
 * FB-356: pantalla «Movimientos»: ajuste, transferencia, baja o entrega a terceros de varios productos a la vez.
 * Cada renglón trae artículo, depósito, lote y cantidad (art_N, dep_N, lote_N, cant_N); lo común va una vez.
 * Todo o nada.
 */
export async function movimientosAccion(tipo: "ajuste" | "transferencia" | "baja" | "entrega" | "interno", _p: EstadoStock, f: FormData): Promise<EstadoStock> {
  try {
    const u = await requerirPermiso(tipo === "ajuste" || tipo === "baja" ? "stock.editar" : "stock.crear");
    const g = (k: string) => String(f.get(k) ?? "").trim();
    const fecha = fechaDe(g("fecha")) ?? new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
    const idx = [...new Set([...f.keys()].filter((k) => /^art_\d+$/.test(k)).map((k) => k.slice(4)))].filter((i) => g(`art_${i}`));
    const renglones = idx.map((i) => ({ articuloId: Number(g(`art_${i}`)), depositoId: Number(g(`dep_${i}`) || g("desdeId") || g("depositoId")), cantidad: g(`cant_${i}`), lote: g(`lote_${i}Nuevo`) ? normalizarLote(g(`lote_${i}Nuevo`)) : loteDeFormulario(g(`lote_${i}`)), vencimiento: fechaDe(g(`venc_${i}`)) }));
    for (const [k, r] of renglones.entries()) {
      const c = n(r.cantidad);
      if (c === null || (tipo !== "ajuste" && Number(c) <= 0)) return { mensaje: `Renglón ${k + 1}: cantidad inválida` };
      r.cantidad = c;
      if (!r.depositoId) return { mensaje: `Renglón ${k + 1}: elegí el depósito` };
    }
    let r;
    // FB-471: un remito interno por depósito de donde sale (del talonario del depósito), en la misma transacción
    const remitos = remitosPorDeposito();
    const remito = remitos.tomar;
    if (tipo === "ajuste") {
      if (!g("motivo")) return { mensaje: "El motivo es obligatorio" };
      r = await movimientosEnLote(renglones, (x, tx) => ajustarStock({ articuloId: x.articuloId, depositoId: x.depositoId, cantidadContada: x.cantidad, motivo: g("motivo"), fecha, lote: x.lote, vencimiento: x.vencimiento }, u.id, tx));
    } else if (tipo === "transferencia") {
      r = await movimientosEnLote(renglones, async (x, tx) => transferirStock({ articuloId: x.articuloId, desdeId: Number(g("desdeId")), haciaId: Number(g("haciaId")), cantidad: x.cantidad, fecha, observaciones: g("observaciones") || null, lote: x.lote, remitoInterno: await remito(tx, Number(g("desdeId"))) }, u.id, tx));
    } else if (tipo === "baja") {
      if (!g("motivo")) return { mensaje: "El motivo es obligatorio" };
      r = await movimientosEnLote(renglones, (x, tx) => darDeBajaStock({ articuloId: x.articuloId, depositoId: x.depositoId, cantidad: x.cantidad, motivo: g("motivo"), fecha, lote: x.lote }, u.id, tx));
    } else if (tipo === "interno") {
      // FB-496: sale del stock y el costo entra a la campaña como gasto repartido por hectáreas
      r = await registrarMovimientoInterno({ ciclo: g("ciclo"), motivo: g("motivo"), fecha, renglones }, u.id);
    } else {
      if (!g("destinatario")) return { mensaje: "Indicá a quién se entregó" };
      if (!g("tipoEntrega")) return { mensaje: "Elegí si es venta, canje o pesificación" };
      r = await movimientosEnLote(renglones, async (x, tx) => entregarATercero({ articuloId: x.articuloId, depositoId: x.depositoId, cantidad: x.cantidad, destinatario: g("destinatario"), comprobante: g("comprobante") || null, observaciones: g("observaciones") || null, fecha, lote: x.lote, tipoEntrega: g("tipoEntrega"), remitoInterno: await remito(tx, x.depositoId) }, u.id, tx));
    }
    if (!r.ok) return { mensaje: `No se registró nada. ${r.error}` };
    revalidatePath("/stock");
    revalidatePath("/stock/movimientos");
    const nombre = { ajuste: "Ajuste", transferencia: "Transferencia", baja: "Baja", entrega: "Entrega", interno: "Movimiento interno" }[tipo];
    const nros = remitos.numeros();
    return { ok: true, mensaje: `${nombre} ${tipo === "interno" ? "registrado" : "registrada"}: ${r.cantidad} producto${r.cantidad === 1 ? "" : "s"}.${nros.length ? ` Remito interno N° ${nros.join(", ")}.` : ""}${tipo === "interno" ? " El costo se cargó como gasto de la campaña, repartido por hectáreas." : ""}` };
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
}
