"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import type { EstadoRapido } from "@/components/FormRapido";
import { esLinea } from "@/lib/rentabilidadFlota/calculos";
import { itemsDeLinea } from "@/lib/rentabilidadFlota/agregados";
import { datosConsulta, leerConsulta } from "@/lib/rentabilidadFlota/consulta";
import { anularAjuste, anularGastoCompartido, cerrarMes, crearAjuste, guardarGastoCompartido, reabrirMes, registrarDiferencias } from "@/lib/rentabilidadFlota/servicio";

const t = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const ORIGEN: Record<string, string> = {
  viaje: "Viaje", gasto_viaje: "Gasto de viaje", combustible: "Combustible", mantenimiento: "Mantenimiento", cubierta: "Cubiertas", gasto_flota: "Gasto de flota",
  gasto_compartido: "Gasto compartido", sueldo: "Sueldo de chofer", ajuste_chofer: "Ajuste de chofer", depreciacion: "Depreciación", amortizacion: "Amortización manual",
  estimado_km: "Estimado por km", ingreso_flota: "Ingreso de flota", ajuste: "Ajuste posterior al cierre",
};
function enlace(i: { origen: string; origenId: number | null; viajeId: number | null; equipoId: number | null }, cat: Map<number, string>): string | null {
  if (i.origen === "viaje" && i.origenId) return `/viajes/${i.origenId}`;
  if (i.origen === "gasto_viaje" && i.viajeId) return `/viajes/${i.viajeId}`;
  if (i.origen === "gasto_flota" && i.origenId) return `/gastos-flota/${i.origenId}`;
  if (i.origen === "ingreso_flota" && i.origenId) return `/ingresos-flota/${i.origenId}`;
  if (i.origen === "gasto_compartido") return "/rentabilidad-flota/datos#compartidos";
  if ((i.origen === "depreciacion" || i.origen === "amortizacion") && i.equipoId) return i.origen === "amortizacion" ? "/gastos-flota/nuevo#amortizaciones" : `/${cat.get(i.equipoId) === "ACOPLADO" ? "acoplados" : "camiones"}/${i.equipoId}`;
  if (i.origen === "combustible") return "/flota/combustible";
  if (i.origen === "mantenimiento") return "/flota/mantenimiento";
  if (i.origen === "cubierta") return "/flota/cubiertas";
  if (i.origen === "ajuste") return "/rentabilidad-flota/datos#cierres";
  if (i.origen === "sueldo" || i.origen === "ajuste_chofer") return "/cuenta-corriente-choferes";
  return null;
}

/** Lo que compone un renglón (popup): cada importe con su origen y, si es una parte, de dónde sale. */
export async function detalleAccion(qs: string, linea: string, mes: string | null) {
  await requerirPermiso("rentabilidad_flota.ver");
  const c = await leerConsulta(Object.fromEntries(new URLSearchParams(qs)));
  const d = await datosConsulta(c);
  const generales = linea === "generales";
  if (!generales && !esLinea(linea)) return { items: [] };
  const clave = c.nivel === "flota" || !c.fila ? "flota" : c.fila;
  const nivel = clave === "flota" ? "flota" : c.nivel;
  const items = generales
    ? d.meses.flatMap((m) => m.items.filter((i) => i.equipoId === null && (!mes || i.mes === mes)))
    : itemsDeLinea(d.meses, nivel, clave === "flota" ? null : clave, linea as never, d.cat, c.f, mes);
  return {
    items: items.map((i) => ({
      mes: i.mes, fecha: i.fecha, equipo: i.equipoId === null ? "General de flota" : d.nombreEq.get(i.equipoId) ?? "", concepto: i.concepto, reparto: i.reparto ?? null, estimado: !!i.estimado,
      origen: ORIGEN[i.origen] ?? i.origen, href: enlace(i, d.cat), importe: Number(Number(i.importe).toFixed(2)),
    })),
  };
}

// ─── Cierres y ajustes ───

export async function cerrarMesAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("rentabilidad_flota.configurar");
    const r = await cerrarMes(t(f, "mes"), u.id, t(f, "observaciones"));
    if (!r.ok) return { mensaje: r.mensaje };
    revalidatePath("/rentabilidad-flota");
    return { ok: true, mensaje: `Mes ${t(f, "mes")} cerrado: el reporte usa la foto guardada.` };
  } catch (e) { return { mensaje: (e as Error).message }; }
}
export async function reabrirMesAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("rentabilidad_flota.configurar");
    const r = await reabrirMes(t(f, "mes"), t(f, "motivo"), u.id);
    if (!r.ok) return { mensaje: r.mensaje, errores: { motivo: r.mensaje } };
    revalidatePath("/rentabilidad-flota");
    return { ok: true, mensaje: "Mes reabierto: vuelve a calcularse con los movimientos actuales." };
  } catch (e) { return { mensaje: (e as Error).message }; }
}
export async function registrarDiferenciasAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("rentabilidad_flota.configurar");
    const r = await registrarDiferencias(t(f, "mes"), u.id);
    revalidatePath("/rentabilidad-flota");
    return { ok: true, mensaje: r.cantidad ? `${r.cantidad} ajuste(s) registrados.` : "No hay diferencias." };
  } catch (e) { return { mensaje: (e as Error).message }; }
}
export async function crearAjusteAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("rentabilidad_flota.configurar");
    const eq = t(f, "equipoId");
    const r = await crearAjuste({ mes: t(f, "mes"), equipoId: /^\d+$/.test(eq) ? Number(eq) : null, linea: t(f, "linea"), importe: t(f, "importe"), motivo: t(f, "motivo") }, u.id);
    if (!r.ok) return { mensaje: Object.values(r.errores)[0], errores: r.errores };
    revalidatePath("/rentabilidad-flota");
    return { ok: true, mensaje: "Ajuste registrado." };
  } catch (e) { return { mensaje: (e as Error).message }; }
}
export async function anularAjusteAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("rentabilidad_flota.configurar");
    await anularAjuste(Number(t(f, "id")), u.id);
    revalidatePath("/rentabilidad-flota");
    return { ok: true, mensaje: "Ajuste anulado." };
  } catch (e) { return { mensaje: (e as Error).message }; }
}

// ─── Gastos compartidos ───

export async function guardarGastoCompartidoAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("gastos_flota.crear");
    const equipos = f.getAll("equipos").map(String).filter((x) => /^\d+$/.test(x)).map((x) => ({ equipoId: Number(x), porcentaje: t(f, `pct_${x}`) }));
    const r = await guardarGastoCompartido({ fecha: t(f, "fecha"), categoriaId: t(f, "categoriaId"), descripcion: t(f, "descripcion"), importe: t(f, "importe"), alcance: t(f, "alcance"), criterio: t(f, "criterio"), equipos, numeroFactura: t(f, "numeroFactura"), observaciones: t(f, "observaciones") }, u.id);
    if (!r.ok) return { mensaje: "Revisá los datos marcados", errores: r.errores };
    revalidatePath("/rentabilidad-flota");
    return { ok: true, mensaje: `Gasto GC-${String(r.id).padStart(5, "0")} guardado.` };
  } catch (e) { return { mensaje: (e as Error).message }; }
}
export async function anularGastoCompartidoAccion(_p: EstadoRapido, f: FormData): Promise<EstadoRapido> {
  try {
    const u = await requerirPermiso("gastos_flota.anular");
    await anularGastoCompartido(Number(t(f, "id")), u.id);
    revalidatePath("/rentabilidad-flota");
    return { ok: true, mensaje: "Gasto anulado." };
  } catch (e) { return { mensaje: (e as Error).message }; }
}
