"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { anularEgreso, datosViajePorCtg, guardarEgreso, type EntradaEgreso } from "@/lib/planta/egresos";
import { desaplicarEgresos, revalorizarCosechas } from "@/lib/planta/contratos";

export type EstadoEgreso = { errores?: Record<string, string>; mensaje?: string; valores?: Record<string, string> } | undefined;

/** FB-184: alta o edición de un egreso de planta (todo se vuelve a validar en el servidor). */
export async function guardarEgresoAccion(id: number | null, _p: EstadoEgreso, f: FormData): Promise<EstadoEgreso> {
  const valores = Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)])) as Record<string, string>;
  const silos = Object.fromEntries(Object.entries(valores).filter(([k]) => /^silo_\d+$/.test(k)).map(([k, v]) => [k.slice(5), v]));
  let nuevoId: number, aviso: string | null | undefined;
  try {
    const u = await requerirPermiso(id ? "planta.editar" : "planta.crear");
    // FB-424: servicios del comprador (srv_<i>_<campo>)
    const idx = [...new Set(Object.keys(valores).filter((k) => /^srv_\d+_concepto$/.test(k)).map((k) => k.split("_")[1]))];
    const servicios = idx.map((i) => ({ concepto: valores[`srv_${i}_concepto`], calculo: valores[`srv_${i}_calculo`], precio: valores[`srv_${i}_precio`], moneda: valores[`srv_${i}_moneda`], cantidad: valores[`srv_${i}_cantidad`], puntos: valores[`srv_${i}_puntos`], factura: valores[`srv_${i}_factura`] }));
    const r = await guardarEgreso({ ...(valores as unknown as EntradaEgreso), silos, servicios, serviciosEnviados: valores.serviciosEnviados === "1" }, id, u.id);
    if (!r.ok) return { errores: r.errores, mensaje: r.errores._ ?? "Revisá los campos marcados", valores };
    nuevoId = r.id; aviso = r.aviso;
  } catch (e) { return { mensaje: (e as Error).message, valores }; }
  await revalorizarCosechas(); // FB-280: lo entregado a contratos valoriza la cosecha
  revalidatePath("/planta/egresos");
  revalidatePath("/planta/stock");
  revalidatePath("/cosechas");
  redirect(`/planta/egresos/${nuevoId}?ok=${id ? "editado" : "creado"}${aviso ? `&aviso=${encodeURIComponent(aviso)}` : ""}`);
}

export async function anularEgresoAccion(id: number, f: FormData) {
  const u = await requerirPermiso("planta.anular");
  const r = await anularEgreso(id, String(f.get("motivo") ?? ""), u.id);
  if (!r.ok) redirect(`/planta/egresos/${id}?error=${encodeURIComponent(r.error)}`);
  await revalorizarCosechas(); // FB-280: lo entregado a contratos valoriza la cosecha
  revalidatePath("/planta/egresos");
  revalidatePath("/planta/stock");
  redirect(`/planta/egresos/${id}?ok=anulado`);
}

/** FB-236: busca el viaje con ese CTG / remito para completar el egreso. */
export async function buscarViajeCtgAccion(texto: string) {
  await requerirPermiso("planta.ver");
  return datosViajePorCtg(texto);
}

/** FB-395: desaplicar de sus contratos los egresos tildados. */
export async function desaplicarEgresosAccion(ids: string[]) {
  const u = await requerirPermiso("planta.editar");
  const r = await desaplicarEgresos(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0), u.id);
  await revalorizarCosechas();
  revalidatePath("/planta/contratos"); revalidatePath("/planta/egresos");
  return r.aplicaciones ? `Listo: se desaplicaron ${r.egresos} egresos (${r.aplicaciones} aplicaciones a contratos). Quedan pendientes de aplicar.` : "Los egresos tildados no estaban aplicados a ningún contrato.";
}
