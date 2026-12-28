"use server";
// FB-350: acciones de Sueldos.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import readXlsxFile from "read-excel-file/node";
import { leerArchivo } from "@/lib/importacion";
import { cargarPlusCbu } from "@/lib/sueldos/plusCbu";
import { etiquetaPeriodo } from "@/lib/sueldos/tipos";
import { errorCuentasFormulario } from "@/lib/finanzas/accesoCuentas";
import { confirmarImportacionSueldos, prepararImportacionRecibos, prepararImportacionSueldos, type FilaSueldo, type PreviaSueldos } from "@/lib/sueldos/importar";
import { anularAdelantoSueldo, anularPagoSueldo, borrarPeriodoSueldo, asignarConvenioPlus, actualizarSueldosFijos, asignarCentroCosto, cargarNetoLinea, asignarSector, cargarAjustePlus, cargarPlus, guardarSector, crearAdelantosSueldo, crearEmpleadoFijo, editarEmpleado, guardarConvenioPlus, guardarPorcentajes, pagarSueldos, recalcularPlus, rehacerCargasChoferes } from "@/lib/sueldos/sueldos";

const g = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const refrescar = () => { revalidatePath("/sueldos"); revalidatePath("/tesoreria"); };
const ir = (url: string, r: { ok: boolean; error?: string }, ok: string) => redirect(`${url}${url.includes("?") ? "&" : "?"}${r.ok ? `ok=${encodeURIComponent(ok)}` : `error=${encodeURIComponent(r.error ?? "Error")}`}`);

export type EstadoImportacion = { error?: string; previa?: PreviaSueldos } | undefined;

export async function revisarResumenAccion(_p: EstadoImportacion, f: FormData): Promise<EstadoImportacion> {
  try {
    await requerirPermiso("sueldos.importar");
    const archivo = f.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) return { error: "Elegí los recibos (.pdf) o el resumen del contador (.xlsx)" };
    if (archivo.size > 15 * 1024 * 1024) return { error: "El archivo supera los 15 MB" };
    const o = { archivo: archivo.name, razonSocialId: Number(g(f, "razonSocialId")) || null, periodo: g(f, "periodo") || null, tipo: g(f, "tipo") || null };
    const datos = Buffer.from(await archivo.arrayBuffer());
    // FB-350: los recibos en PDF (traen el costo del empleador) o el resumen en Excel
    if (/\.pdf$/i.test(archivo.name)) return { previa: await prepararImportacionRecibos(new Uint8Array(datos), o) };
    return { previa: await prepararImportacionSueldos(await leerArchivo(archivo.name, datos), o) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** FB-486: las desvinculaciones marcadas al subir el mensual (JSON del formulario). */
function leerDesvinculados(t: string) {
  try {
    const v: unknown = JSON.parse(t || "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x === "object").map((x) => ({ cuil: typeof x.cuil === "string" ? x.cuil : undefined, empleadoId: Number(x.empleadoId) || undefined })) : [];
  } catch { return []; }
}

export async function confirmarResumenAccion(_p: EstadoImportacion, f: FormData): Promise<EstadoImportacion> {
  const u = await requerirPermiso("sueldos.importar");
  let filas: FilaSueldo[];
  try { filas = JSON.parse(g(f, "filas")); } catch { return { error: "Datos inválidos" }; }
  if (!Array.isArray(filas) || filas.length > 2000) return { error: "Datos inválidos" };
  const desv = leerDesvinculados(g(f, "desvinculados")); // FB-486
  const r = await confirmarImportacionSueldos({ razonSocialId: Number(g(f, "razonSocialId")), periodo: g(f, "periodo"), tipo: g(f, "tipo") || "MENSUAL", archivo: g(f, "archivo"), cuitEmpresa: g(f, "cuitEmpresa") || null, filas, desvinculados: desv, sinVariacion: f.has("sinVariacion") ? leerDesvinculados(g(f, "sinVariacion")) : undefined }, u.id); // FB-493
  if (!r.ok) return { error: r.error };
  refrescar();
  revalidatePath("/rentabilidad");
  redirect(`/sueldos/${r.periodoId}?ok=${encodeURIComponent(`Importado: ${r.importados ?? filas.length} empleados (${r.nuevos} nuevos)${r.desvinculados ? `. ${r.desvinculados} desvinculado(s): quedan en la liquidación final (LF) del mes, pendiente del archivo del contador` : ""}${r.avisosCargas.length ? `. ${r.avisosCargas.length} chofer(es) sin camión para sus cargas: ver abajo` : ""}`)}`);
}

export async function cargarPlusAccion(lineaId: number, periodoId: number, f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const r = await cargarPlus(lineaId, g(f, "plus"), u.id);
  refrescar();
  ir(`/sueldos/${periodoId}`, r, "Plus guardado");
}

/** FB-375: ajuste del Plus del mes */
export async function cargarAjustePlusAccion(lineaId: number, periodoId: number, f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const r = await cargarAjustePlus(lineaId, g(f, "ajuste"), u.id);
  refrescar();
  ir(`/sueldos/${periodoId}`, r, "Ajuste del Plus guardado");
}

export async function recalcularPlusAccion(periodoId: number, f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const r = await recalcularPlus(periodoId, f.get("todos") === "1", u.id);
  refrescar();
  ir(`/sueldos/${periodoId}`, r, "Plus recalculado");
}

export async function pagarAccion(periodoId: number, f: FormData) {
  const u = await requerirPermiso("sueldos.liquidar");
  const ec = await errorCuentasFormulario(u, f);
  if (ec) ir(`/sueldos/${periodoId}`, { ok: false, error: ec }, "");
  const items = [...f.entries()].filter(([k]) => k.startsWith("pagar_")).map(([k, v]) => ({ lineaId: Number(k.slice(6)), importe: String(v).trim() })).filter((i) => i.lineaId && i.importe && f.get(`sel_${i.lineaId}`) === "1");
  const r = await pagarSueldos({ fecha: g(f, "fecha"), cuentaId: g(f, "cuentaId"), descripcion: g(f, "descripcion"), sobre: g(f, "sobre"), items }, u.id);
  refrescar();
  // FB-461: con el pago registrado, la pantalla ofrece bajar el archivo del banco de ese pago
  ir(r.ok ? `/sueldos/${periodoId}?pago=${r.id}` : `/sueldos/${periodoId}`, r, `Pago registrado (${items.length} empleado${items.length === 1 ? "" : "s"})`);
}

/** FB-421: el archivo de lo que falta del recibo / del Plus: registra el pago de los elegidos y baja su archivo. */
export async function pagoArchivoAccion(periodoId: number, tipo: "recibo" | "plus", f: FormData) {
  const u = await requerirPermiso("sueldos.liquidar");
  const ec = await errorCuentasFormulario(u, f);
  if (ec) ir(`/sueldos/${periodoId}`, { ok: false, error: ec }, "");
  const elegidos = [...f.entries()].filter(([k, v]) => k.startsWith("pagar_") && String(v).trim() && f.get(`sel_${k.slice(6)}`) === "1").map(([k, v]) => ({ lineaId: Number(k.slice(6)), importe: String(v).trim() })).filter((i) => i.lineaId);
  const items = elegidos; // FB-481: los choferes también quedan registrados en el pago
  if (!elegidos.length) ir(`/sueldos/${periodoId}`, { ok: false, error: "Elegí al menos un empleado" }, "");
  let url = `/api/sueldos-banco/${periodoId}?tipo=${tipo}`;
  if (items.length) {
    const r = await pagarSueldos({ fecha: g(f, "fecha"), cuentaId: g(f, "cuentaId"), descripcion: g(f, "descripcion"), sobre: tipo === "plus" ? "PLUS" : "RECIBO", items }, u.id);
    if (!r.ok) ir(`/sueldos/${periodoId}`, r, "");
    else url += `&pago=${r.id}`;
  }
  refrescar();
  redirect(`/sueldos/${periodoId}?ok=${encodeURIComponent(items.length ? `Pago ${tipo === "plus" ? "del Plus" : "del recibo"} registrado (${items.length} empleado${items.length === 1 ? "" : "s"}); se está bajando el archivo` : "Se está bajando el archivo")}&bajar=${encodeURIComponent(url)}`);
}

export async function anularPagoAccion(pagoId: number, volver: string, f: FormData) {
  const u = await requerirPermiso("sueldos.anular");
  const r = await anularPagoSueldo(pagoId, g(f, "motivo"), u.id);
  refrescar();
  ir(volver, r, "Pago anulado: el importe volvió a quedar pendiente");
}

export async function crearAdelantoAccion(f: FormData) {
  const u = await requerirPermiso("sueldos.crear");
  const ec = await errorCuentasFormulario(u, f);
  if (ec) ir("/sueldos/adelantos", { ok: false, error: ec }, "");
  // FB-360: un importe por empleado (imp_<id>); los vacíos no se registran
  const items = [...f.entries()].filter(([k, v]) => k.startsWith("imp_") && String(v).trim()).map(([k, v]) => ({ empleadoId: k.slice(4), importe: String(v).trim() }));
  const r = await crearAdelantosSueldo({ fecha: g(f, "fecha"), periodo: g(f, "periodo"), concepto: g(f, "concepto"), cuentaId: g(f, "cuentaId"), sobre: g(f, "sobre") }, items, u.id);
  refrescar();
  ir("/sueldos/adelantos", r, r.ok && r.ids.length > 1 ? `${r.ids.length} adelantos registrados` : "Adelanto registrado");
}

export async function anularAdelantoAccion(id: number, f: FormData) {
  const u = await requerirPermiso("sueldos.anular");
  const r = await anularAdelantoSueldo(id, g(f, "motivo"), u.id);
  refrescar();
  ir("/sueldos/adelantos", r, "Adelanto anulado");
}

export async function guardarPorcentajesAccion(f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const periodo = g(f, "periodo");
  const valores = Object.fromEntries([...f.entries()].filter(([k]) => k.startsWith("pct_")).map(([k, v]) => [k.slice(4), String(v)]));
  // FB-449: si la actualización también se aplica a los vendedores (solo los convenios que tienen vendedores lo preguntan)
  const vendedores = Object.fromEntries([...f.keys()].filter((k) => k.startsWith("hayvend_")).map((k) => [k.slice(8), f.get(`vend_${k.slice(8)}`) === "1"]));
  const r = await guardarPorcentajes(periodo, valores, u.id, vendedores);
  refrescar();
  ir(`/sueldos/convenios?mes=${periodo}`, r, r.ok && r.recalculados ? `Porcentajes guardados. Se recalculó el Plus de ${r.recalculados === 1 ? "1 mes" : `${r.recalculados} meses`}${r.cerrados ? `; ${r.cerrados} mes(es) ya pagado(s) por completo no se tocaron` : ""}${r.manuales ? `; ${r.manuales} Plus cargado(s) a mano no se tocaron (para cambiarlos: entrá al mes y tocá «Recalcular el Plus» con «también los cargados a mano»)` : ""}.` : r.ok && r.cerrados ? "Porcentajes guardados. El mes ya está pagado por completo (cerrado): su Plus no se tocó." : "Porcentajes guardados.");
}

/** FB-450: el Plus de un mes de un empleado, a mano (sin planilla). */
export async function cargarPlusMesAccion(id: number, f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const { cargarPlusMes } = await import("@/lib/sueldos/plusCbu");
  const r = await cargarPlusMes(id, g(f, "periodo"), g(f, "plus"), u.id);
  refrescar();
  ir(`/sueldos/empleados/${id}`, r, r.ok ? `Plus de ${g(f, "periodo")} guardado${r.recalculados ? "; el mes siguiente se recalculó con el % del convenio" : ""}.` : "");
}

export async function editarEmpleadoAccion(id: number, f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const r = await editarEmpleado(id, { area: g(f, "area"), esChofer: f.get("esChofer") === "1", esVendedor: f.get("esVendedor") === "1", convenioPlusId: g(f, "convenioPlusId"), gremio: f.has("gremio") ? g(f, "gremio") : undefined, banco: g(f, "banco"), cbu: g(f, "cbu"), observaciones: f.has("observaciones") ? g(f, "observaciones") : undefined, activo: f.get("activo") === "1", sueldoFijo: g(f, "modalidad") === "FIJO" ? g(f, "sueldoFijo") : f.has("modalidad") ? "" : g(f, "sueldoFijo"), soloPlus: f.has("modalidad") ? g(f, "modalidad") === "SOLO_PLUS" || (g(f, "modalidad") === "EQUIVALENTE" && f.get("equivL2") === "1") : undefined, equivalenteAId: f.has("modalidad") ? (g(f, "modalidad") === "EQUIVALENTE" ? g(f, "equivalenteAId") : "") : undefined, cobraPlus: f.get("cobraPlus") === "1", sectorId: g(f, "sectorId"), centroCosto: g(f, "centroCosto") }, u.id);
  refrescar();
  ir(r.ok ? "/sueldos/empleados" : `/sueldos/empleados/${id}`, r, "Empleado guardado");
}

export async function guardarConvenioAccion(id: number | null, f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const r = await guardarConvenioPlus({ id: id ?? undefined, nombre: g(f, "nombre"), activo: id ? f.get("activo") === "1" : undefined, orden: f.has("orden") ? g(f, "orden") : undefined }, u.id);
  refrescar();
  ir("/sueldos/convenios", r, id ? "Convenio guardado" : "Convenio creado");
}

export async function asignarConvenioAccion(f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const ids = f.getAll("emp").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  const c = g(f, "convenioPlusId");
  const r = await asignarConvenioPlus(ids, c ? Number(c) : null, u.id);
  refrescar();
  ir(`/sueldos/empleados${g(f, "volver")}`, r, `Convenio del Plus asignado a ${ids.length} empleado(s)`);
}

export async function rehacerCargasAccion(periodoId: number) {
  const u = await requerirPermiso("sueldos.editar");
  const avisos = await rehacerCargasChoferes(periodoId, u.id);
  refrescar();
  revalidatePath("/rentabilidad");
  ir(`/sueldos/${periodoId}`, { ok: true }, avisos.length ? `Cargas rehechas. ${avisos.length} chofer(es) siguen sin camión` : "Cargas sociales de los choferes rehechas en sus camiones");
}

/** FB-361: subir la planilla con el Plus de un mes y los CBU. */
export async function cargarPlusCbuAccion(f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const mes = g(f, "mes");
  const volver = `/sueldos/empleados?mes=${encodeURIComponent(mes)}`;
  const archivo = f.get("archivo");
  if (!(archivo instanceof File) || !archivo.size) ir(volver, { ok: false, error: "Elegí la planilla (.xlsx o .csv)" }, "");
  const a = archivo as File;
  if (a.size > 5 * 1024 * 1024) ir(volver, { ok: false, error: "El archivo supera los 5 MB" }, "");
  let matriz: unknown[][];
  try {
    const datos = Buffer.from(await a.arrayBuffer());
    // En Excel se leen los valores con su tipo (para avisar si el CBU quedó como número)
    matriz = /\.xlsx$/i.test(a.name) ? (await readXlsxFile(datos))[0]?.data ?? [] : await leerArchivo(a.name, datos);
  } catch (e) {
    return ir(volver, { ok: false, error: `No se pudo leer el archivo: ${(e as Error).message}` }, "");
  }
  const r = await cargarPlusCbu(matriz, mes, u.id);
  refrescar();
  ir(volver, r, r.ok ? `Cargados: ${r.plus} Plus de ${etiquetaPeriodo(mes)}, ${r.cbu} CBU y ${r.convenios} convenios del Plus (según el gremio)${r.recalculados ? ". Se recalculó el Plus del mes siguiente" : ""}.${r.omitidas.length ? ` Salteados (${r.omitidas.length}): ${r.omitidas.slice(0, 25).join(" · ")}${r.omitidas.length > 25 ? " · …" : ""}` : ""}` : "");
}

/** FB-362: alta de un empleado sin recibo (sueldo fijo). */
export async function crearEmpleadoFijoAccion(f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const r = await crearEmpleadoFijo({ razonSocialId: g(f, "razonSocialId"), nombre: g(f, "nombre"), cuil: g(f, "cuil"), legajo: g(f, "legajo"), area: g(f, "area"), sueldoFijo: g(f, "sueldoFijo"), cobraPlus: f.get("cobraPlus") === "1", convenioPlusId: g(f, "convenioPlusId"), sectorId: g(f, "sectorId"), cbu: g(f, "cbu"), soloPlus: g(f, "modalidad") === "SOLO_PLUS" || (g(f, "modalidad") === "EQUIVALENTE" && f.get("equivL2") === "1"), equivalenteAId: g(f, "modalidad") === "EQUIVALENTE" ? g(f, "equivalenteAId") : "", centroCosto: g(f, "centroCosto"), conRecibo: g(f, "modalidad") === "RECIBO", fechaIngreso: g(f, "fechaIngreso"), esChofer: f.get("esChofer") === "1" }, u.id);
  refrescar();
  ir("/sueldos/empleados", r, g(f, "modalidad") === "RECIBO" ? "Empleado creado (con recibo, L1): su sueldo de cada mes se completa al importar el resumen del contador." : "Empleado creado. Se agrega solo a cada mes que importes de su empresa (en los ya importados: botón «Actualizar sueldos fijos» del mes).");
}

/** FB-362: agregar / actualizar los sueldos fijos de un mes ya importado. */
export async function actualizarSueldosFijosAccion(periodoId: number) {
  const u = await requerirPermiso("sueldos.editar");
  const r = await actualizarSueldosFijos(periodoId, u.id);
  refrescar();
  ir(`/sueldos/${periodoId}`, r, r.ok ? `Sueldos fijos del mes: ${r.cantidad}` : "");
}

/** FB-364: sectores (convenio del Plus y área para el costo). */
export async function guardarSectorAccion(id: number | null, f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const r = await guardarSector({ id: id ?? undefined, nombre: g(f, "nombre"), convenioPlusId: g(f, "convenioPlusId"), area: g(f, "area"), activo: id ? f.get("activo") === "1" : undefined }, u.id);
  refrescar();
  ir("/sueldos/convenios", r, id ? "Sector guardado. Si el mes ya está importado, entrá al mes y tocá «Recalcular el Plus»." : "Sector creado");
}

export async function asignarSectorAccion(f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const ids = f.getAll("emp").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  const sec = g(f, "sectorId");
  const r = await asignarSector(ids, sec ? Number(sec) : null, f.get("quitarPropio") === "1", u.id);
  refrescar();
  ir(`/sueldos/empleados${g(f, "volver")}`, r, `Sector asignado a ${ids.length} empleado(s)`);
}

/** FB-376: centro de costo a los empleados tildados */
export async function asignarCentroAccion(f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const ids = f.getAll("emp").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  const r = await asignarCentroCosto(ids, g(f, "centroCosto") || null, u.id);
  refrescar();
  ir(`/sueldos/empleados${g(f, "volver")}`, r, `Centro de costo asignado a ${ids.length} empleado(s)`);
}

/** FB-380: neto a mano de un empleado sin recibo (sueldo fijo o equivalente) en el mes */
export async function cargarNetoAccion(lineaId: number, periodoId: number, f: FormData) {
  const u = await requerirPermiso("sueldos.editar");
  const r = await cargarNetoLinea(lineaId, g(f, "neto"), u.id);
  refrescar();
  ir(`/sueldos/${periodoId}`, r, "Neto guardado");
}

/** FB-477: borrar un mes de sueldos (sin pagos hechos). */
export async function borrarPeriodoAccion(id: number) {
  const u = await requerirPermiso("sueldos.anular");
  const r = await borrarPeriodoSueldo(id, u.id);
  revalidatePath("/sueldos");
  ir("/sueldos", r, r.ok ? `Se borró ${r.etiqueta}. Si hace falta, volvé a importar los recibos de ese mes.` : "");
}
