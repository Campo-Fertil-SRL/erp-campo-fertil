"use server";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { confirmarImportacion, confirmarImportacionVehiculos, leerArchivo, prepararImportacion, prepararImportacionVehiculos, MAX_FILAS, type Previa, type ResultadoImportacion } from "@/lib/importacion";
import { tienePermiso } from "@/lib/auth";
import { hojaDe } from "@/lib/planillaCarga";
import { auditar } from "@/lib/auditoria";

export type EstadoImportacion = { error?: string; previa?: Previa; archivo?: string; resultado?: ResultadoImportacion } | undefined;

const MAX_BYTES = 5 * 1024 * 1024;

/** Tractores y acoplados en un mismo archivo (columna “Tipo de vehículo”). */
const VEHICULOS = "vehiculos";

export async function revisarArchivoAccion(slug: string, _p: EstadoImportacion, f: FormData): Promise<EstadoImportacion> {
  const def = slug === VEHICULOS ? obtenerEntidad("camiones") : obtenerEntidad(slug);
  if (!def) return { error: "Módulo inexistente" };
  try {
    await requerirPermiso(slug === VEHICULOS ? ["camiones.crear", "acoplados.crear"] : permisoDe(def, "crear"));
    const archivo = f.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) return { error: "Elegí un archivo de Excel (.xlsx) o CSV" };
    if (archivo.size > MAX_BYTES) return { error: "El archivo supera los 5 MB" };
    const matriz = await leerArchivo(archivo.name, Buffer.from(await archivo.arrayBuffer()), hojaDe(slug) ?? def.titulo);
    // FB-326: el inventario de insumos (con depósito y existencia) no va acá: va en Insumos agrícolas → Importar
    if (slug === "articulos") {
      const t = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
      const encabezado = matriz.slice(0, 10).find((fila) => fila.some((c) => /^(deposito|sucursal)$/.test(t(String(c ?? "")))));
      if (encabezado?.some((c) => /^(exfisica|existencia|existenciafisica|stock|cantidad)$/.test(t(String(c ?? "")))))
        return { error: "Este archivo es un inventario de insumos (trae depósito y existencia): subilo en Insumos agrícolas → Importar (botón «Ir a Importar insumos» de arriba), que carga el stock por depósito y lote." };
    }
    const previa = slug === VEHICULOS ? await prepararImportacionVehiculos(obtenerEntidad("camiones")!, obtenerEntidad("acoplados")!, matriz) : await prepararImportacion(def, matriz);
    return { previa, archivo: archivo.name };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function confirmarImportacionAccion(slug: string, _p: EstadoImportacion, f: FormData): Promise<EstadoImportacion> {
  const def = slug === VEHICULOS ? obtenerEntidad("camiones") : obtenerEntidad(slug);
  if (!def) return { error: "Módulo inexistente" };
  try {
    const u = await requerirPermiso(slug === VEHICULOS ? ["camiones.crear", "acoplados.crear"] : permisoDe(def, "crear"));
    const filas = JSON.parse(String(f.get("filas") ?? "[]")) as { n: number; valores: Record<string, string> }[];
    if (!Array.isArray(filas) || !filas.length) return { error: "No hay filas para importar" };
    if (filas.length > MAX_FILAS) return { error: `Máximo ${MAX_FILAS} filas por importación` };
    const resultado = slug === VEHICULOS
      ? await confirmarImportacionVehiculos({
          camiones: tienePermiso(u, "camiones.crear") ? obtenerEntidad("camiones") : undefined,
          acoplados: tienePermiso(u, "acoplados.crear") ? obtenerEntidad("acoplados") : undefined,
        }, filas, u.id, { camiones: tienePermiso(u, "camiones.editar"), acoplados: tienePermiso(u, "acoplados.editar") })
      : await confirmarImportacion(def, filas, u.id, tienePermiso(u, permisoDe(def, "editar")));
    await auditar({ usuarioId: u.id, operacion: "IMPORTAR", modulo: slug === VEHICULOS ? "camiones" : def.slug, despues: { archivo: String(f.get("archivo") ?? ""), filas: filas.length, creados: resultado.creados, completados: resultado.completados, sinCambios: resultado.sinCambios, conError: resultado.errores.length } });
    revalidatePath(slug === VEHICULOS ? "/flota" : `/${slug}`);
    return { resultado };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
