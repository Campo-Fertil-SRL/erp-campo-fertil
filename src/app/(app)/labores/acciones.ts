"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { crearLabor, crearLaborRepartida, editarLaborRepartida, anularLabor, type LineaInsumo } from "@/lib/agro/labores";

export type EstadoLabor = { errores?: Record<string, string>; mensaje?: string } | undefined;

function leerLabor(f: FormData) {
  const g = (k: string) => String(f.get(k) ?? "");
  const insumos: LineaInsumo[] = [];
  for (let i = 0; i < 12; i++) {
    if (!f.has(`ins_art_${i}`)) continue;
    insumos.push({ articuloId: g(`ins_art_${i}`), depositoId: g(`ins_dep_${i}`), cantidad: g(`ins_cant_${i}`), dosisHa: g(`ins_dosis_${i}`), lote: g(`ins_lote_${i}`) });
  }
  // FB-268: insumos cargados a mano (no descuentan stock)
  const insumosManuales = [];
  for (let i = 0; i < 20; i++) {
    if (!f.has(`man_desc_${i}`)) continue;
    insumosManuales.push({ descripcion: g(`man_desc_${i}`), categoria: g(`man_cat_${i}`), cantidad: g(`man_cant_${i}`), unidad: g(`man_uni_${i}`), valor: g(`man_val_${i}`), modo: f.has(`man_mon_${i}`) ? `${g(`man_mon_${i}`) === "USD" ? "USD" : "ARS"}_U` : g(`man_modo_${i}`), fechaCompra: g(`man_fecha_${i}`), nuevoArticulo: f.has(`man_nuevo_${i}`) });
  }
  // FB-342: labor repartida en varios campos / lotes
  const partes = [];
  for (let i = 0; i < 20; i++) if (f.has(`rep_campo_${i}`)) partes.push({ campoId: g(`rep_campo_${i}`), loteId: g(`rep_lote_${i}`), siembraId: g(`rep_siembra_${i}`), hectareas: g(`rep_ha_${i}`) });
  const entrada = {
    fecha: g("fecha"), campaniaId: g("campaniaId"), campoId: g("campoId"), loteId: g("loteId"), siembraId: g("siembraId"), tipoLaborId: g("tipoLaborId"), equipoId: g("equipoId"),
    operador: g("operador"), remitoTercero: g("remitoTercero"), contratistaId: g("contratistaId"), hectareas: g("hectareas"), horas: g("horas"), costoServicio: g("costoServicio"), precioHa: g("precioHa"), monedaPrecio: g("monedaPrecio"), fechaPrecio: g("fechaPrecio"), servicio: g("servicio"), cotizacion: g("cotizacion"),
    combustibleLitros: g("combustibleLitros"), observaciones: g("observaciones"), insumos, insumosManuales,
  };
  return { entrada, partes };
}

export async function crearLaborAccion(_p: EstadoLabor, f: FormData): Promise<EstadoLabor> {
  let u;
  try {
    u = await requerirPermiso("labores.crear");
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
  const { entrada, partes } = leerLabor(f);
  if (partes.length) {
    const rr = await crearLaborRepartida(entrada, partes, u.id);
    if (!rr.ok) return { errores: rr.errores, mensaje: rr.errores._ ?? "Revisá los campos marcados" };
    revalidatePath("/labores");
    redirect(`/labores/${rr.ids[0]}?ok=1`);
  }
  const r = await crearLabor(entrada, u.id);
  if (!r.ok) return { errores: r.errores, mensaje: r.errores._ ?? "Revisá los campos marcados" };
  revalidatePath("/labores");
  redirect(`/labores/${r.id}?ok=1`);
}

/** FB-343: corregir una labor sin anularla */
export async function editarLaborAccion(_p: EstadoLabor, f: FormData): Promise<EstadoLabor> {
  let u;
  try {
    u = await requerirPermiso("labores.editar");
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
  const id = Number(f.get("editarId"));
  if (!id) return { mensaje: "Falta la labor" };
  // FB-366: labor repartida: se modifican todas sus partes de una vez
  const grupo = String(f.get("editarGrupo") ?? "");
  if (grupo) {
    const { entrada, partes } = leerLabor(f);
    const rr = await editarLaborRepartida(grupo, entrada, partes, u.id);
    if (!rr.ok) return { errores: rr.errores, mensaje: rr.errores._ ?? "Revisá los campos marcados" };
    revalidatePath("/labores");
    redirect(`/labores/${rr.ids[0]}?ok=editada`);
  }
  const r = await crearLabor(leerLabor(f).entrada, u.id, undefined, id);
  if (!r.ok) return { errores: r.errores, mensaje: r.errores._ ?? "Revisá los campos marcados" };
  revalidatePath("/labores");
  revalidatePath(`/labores/${id}`);
  redirect(`/labores/${id}?ok=editada`);
}

export async function anularLaborAccion(id: number, f: FormData) {
  const u = await requerirPermiso("labores.anular");
  await anularLabor(id, u.id, String(f.get("motivo") ?? "").trim() || "sin motivo");
  revalidatePath(`/labores/${id}`);
  redirect(`/labores/${id}?ok=anulada`);
}
