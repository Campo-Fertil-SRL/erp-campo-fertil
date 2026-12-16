"use server";
// FB-430: asignar (o quitar) la factura y el dólar a los servicios de los compradores tildados.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { nombreConceptoGasto } from "@/lib/planta/serviciosCalculo";
import { agregarServiciosFaltantes, asignarFacturaServicios, completarServiciosComprador } from "@/lib/planta/serviciosComprador";

/** FB-434: calcula los servicios de los egresos que no tienen (de un comprador o de todos), con su lista de precios. */
export async function calcularFaltantesAccion(f: FormData) {
  const u = await requerirPermiso("planta.editar");
  const comprador = Number(f.get("comprador")) || null;
  const r = await completarServiciosComprador(comprador, u.id);
  revalidatePath("/planta/servicios-comprador"); revalidatePath("/planta/egresos");
  redirect(`/planta/servicios-comprador?${comprador ? `comprador=${comprador}&` : ""}ok=${encodeURIComponent(`Servicios calculados en ${r.hechos} egreso(s) de ${r.revisados} sin servicios`)}`);
}

/** FB-441: agrega a los egresos que ya tienen servicios los de la lista que les faltan (un servicio nuevo de la lista). */
export async function agregarFaltantesAccion(f: FormData) {
  const u = await requerirPermiso("planta.editar");
  const comprador = Number(f.get("comprador")) || null;
  const concepto = String(f.get("concepto") ?? "");
  if (!concepto) redirect(`/planta/servicios-comprador?${comprador ? `comprador=${comprador}&` : ""}error=${encodeURIComponent("Elegí el servicio que agregaste a la lista")}`);
  const r = await agregarServiciosFaltantes(comprador, u.id, concepto);
  revalidatePath("/planta/servicios-comprador"); revalidatePath("/planta/egresos");
  redirect(`/planta/servicios-comprador?${comprador ? `comprador=${comprador}&` : ""}ok=${encodeURIComponent(r.egresos ? `${nombreConceptoGasto(concepto)}: agregado en ${r.egresos} egreso(s) (de ${r.revisados} con servicios)` : `Ningún egreso para agregarle ${nombreConceptoGasto(concepto)}: ya lo tienen, o su comprador no lo tiene en la lista`)}`);
}

export async function facturaServiciosAccion(f: FormData) {
  const u = await requerirPermiso("planta.editar");
  const g = (k: string) => String(f.get(k) ?? "").trim();
  const ids = f.getAll("sel").map(Number).filter(Boolean);
  const quitar = g("quitar") === "1";
  const r = await asignarFacturaServicios(ids, quitar ? { factura: "" } : { factura: g("factura"), cotizacion: g("cotizacion"), fecha: g("fecha") }, u.id);
  revalidatePath("/planta/servicios-comprador");
  const volver = g("volver").startsWith("?") ? g("volver") : "?";
  redirect(`/planta/servicios-comprador${volver}${volver.length > 1 ? "&" : ""}${r.ok ? `ok=${encodeURIComponent(quitar ? `Factura quitada de ${r.cantidad} servicio(s)` : `Factura asignada a ${r.cantidad} servicio(s)`)}` : `error=${encodeURIComponent(r.error)}`}`);
}
