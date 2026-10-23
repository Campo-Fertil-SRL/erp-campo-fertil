// Importación masiva de cargas de combustible (FB-090), solo para Administración (permiso combustible.importar).
// Planilla: Día | Proveedor | Dominio | Importe | Litros. El precio por litro sale de importe ÷ litros.
// Mismo criterio que las otras importaciones: vista previa con errores por fila y confirmación que vuelve a analizar
// todo y guarda en una sola transacción (todo o nada). No duplica: la misma carga ya cargada (mismo dominio, día,
// litros e importe) o repetida en el archivo da error. Un proveedor que no existe se da de alta (se avisa antes).
// Sin odómetro: las cargas importadas no entran en el consumo «tanque lleno a tanque lleno» pero sí en los costos
// y en los litros del mes (litros/km del resultado de camiones).
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { fechaIsoImport, numeroPlanilla } from "../viajes/importar";

export const MAX_FILAS_COMBUSTIBLE = 5000;
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const compacto = (s: string) => norm(s).replace(/ /g, "");
// "YPF S.A." = "YPF SA" = "ypf"; se ignoran las formas societarias al comparar proveedores
const claveProveedor = (s: string) => norm(s).replace(/\b(s ?a|s ?r ?l|s ?a ?s|s ?h|s ?c ?a|ltda|y cia)\b/g, "").replace(/ /g, "");

type Col = "fecha" | "proveedor" | "dominio" | "importe" | "litros";
const SIN: [Col, RegExp][] = [
  ["fecha", /^(dia|fecha)/],
  ["proveedor", /^(proveedor|estacion|razon social|empresa)/],
  ["dominio", /^(dominio|patente|camion|vehiculo|equipo|interno|unidad|entidad)/],
  ["importe", /^(importe|monto|total|\$)/],
  ["litros", /^(litro|lts|cantidad)/],
];
function detectar(enc: string[]) {
  const usados = new Set<Col>();
  return enc.map((h) => {
    const n = norm(String(h ?? "").replace(/\*/g, ""));
    const c = n ? SIN.find(([col, re]) => !usados.has(col) && re.test(n))?.[0] ?? null : null;
    if (c) usados.add(c);
    return c;
  });
}

export interface FilaCombustible {
  n: number; fechaTexto: string; fecha: string | null; proveedorTexto: string; proveedorId: number | null; proveedor?: string; proveedorNuevo?: boolean;
  dominioTexto: string; equipoId: number | null; equipo?: string; importeTexto: string; importe: string | null; litrosTexto: string; litros: string | null;
  precioLitro?: string; errores: string[]; avisos: string[];
}
export interface PreviaCombustible { columnas: { titulo: string; uso: string }[]; filas: FilaCombustible[]; litros: string; importe: string }
export interface ResultadoCombustible { cargas: number; litros: string; importe: string; proveedoresNuevos: number }

export async function prepararImportacionCombustible(matriz: string[][]): Promise<PreviaCombustible> {
  const utiles = matriz.map((f, i) => ({ f, n: i + 1 })).filter(({ f }) => f.some((c) => String(c ?? "").trim() !== ""));
  if (!utiles.length) throw new Error("El archivo está vacío");
  const iEnc = utiles.findIndex(({ f }) => { const c = detectar(f); return c.includes("fecha") && c.includes("dominio") && c.includes("litros") && c.includes("importe"); });
  if (iEnc < 0) throw new Error("No se encontró la fila de títulos (Día, Proveedor, Dominio, Importe, Litros)");
  const cols = detectar(utiles[iEnc].f);
  const resto = utiles.slice(iEnc + 1).filter(({ f }) => !f.some((c) => String(c ?? "").toLowerCase().includes("borrar esta fila")));
  if (resto.length > MAX_FILAS_COMBUSTIBLE) throw new Error(`El archivo tiene ${resto.length} filas: el máximo por importación es ${MAX_FILAS_COMBUSTIBLE}`);
  const val = (f: string[], c: Col) => { const j = cols.indexOf(c); return j < 0 ? "" : String(f[j] ?? "").trim(); };
  const filas: FilaCombustible[] = resto.filter(({ f }) => val(f, "fecha") || val(f, "dominio")).map(({ f, n }) => ({
    n, fechaTexto: val(f, "fecha"), fecha: fechaIsoImport(val(f, "fecha")), proveedorTexto: val(f, "proveedor"), proveedorId: null,
    dominioTexto: val(f, "dominio"), equipoId: null, importeTexto: val(f, "importe"), importe: numeroPlanilla(val(f, "importe")),
    litrosTexto: val(f, "litros"), litros: numeroPlanilla(val(f, "litros")), errores: [], avisos: [],
  }));
  await analizar(filas);
  const ok = filas.filter((x) => !x.errores.length);
  const usos: Record<Col, string> = { fecha: "Día", proveedor: "Proveedor", dominio: "Dominio", importe: "Importe", litros: "Litros" };
  return {
    columnas: utiles[iEnc].f.map((t, j) => ({ titulo: String(t ?? "").trim() || "(sin título)", uso: cols[j] ? usos[cols[j]!] : "no se usa" })), filas,
    litros: ok.reduce((a, x) => a.add(x.litros!), new Decimal(0)).toFixed(2), importe: ok.reduce((a, x) => a.add(x.importe!), new Decimal(0)).toFixed(2),
  };
}

async function analizar(filas: FilaCombustible[], db: Tx | typeof prisma = prisma) {
  const [equipos, proveedores] = await Promise.all([
    db.equipo.findMany({ select: { id: true, interno: true, patente: true, categoria: true, activo: true } }),
    db.proveedor.findMany({ select: { id: true, razonSocial: true, cuit: true } }),
  ]);
  const fechas = filas.map((f) => f.fecha).filter((x): x is string => !!x).sort();
  const existentes = fechas.length ? await db.cargaCombustible.findMany({ where: { activo: true, fecha: { gte: new Date(`${fechas[0]}T00:00:00Z`), lte: new Date(`${fechas.at(-1)}T00:00:00Z`) } }, select: { equipoId: true, fecha: true, litros: true, importe: true } }) : [];
  const hoy = new Date().toISOString().slice(0, 10);
  const vistos = new Map<string, number>();
  for (const f of filas) {
    f.errores = []; f.avisos = []; f.equipoId = null; f.equipo = undefined; f.proveedorId = null; f.proveedor = undefined; f.proveedorNuevo = false; f.precioLitro = undefined;
    if (!f.fechaTexto) f.errores.push("falta el día");
    else if (!f.fecha) f.errores.push(`día “${f.fechaTexto}” inválido (dd/mm/aaaa)`);
    else if (f.fecha > hoy) f.errores.push("la fecha es futura");
    if (!f.dominioTexto) f.errores.push("falta el dominio");
    else {
      const k = compacto(f.dominioTexto);
      const e = equipos.find((x) => (x.patente && compacto(x.patente) === k)) ?? equipos.find((x) => compacto(x.interno) === k);
      if (!e) f.errores.push(`no se encontró el dominio “${f.dominioTexto}” en Flota`);
      else if (e.categoria === "ACOPLADO") f.errores.push(`“${f.dominioTexto}” es un acoplado: el combustible se carga al tractor`);
      else { f.equipoId = e.id; f.equipo = `${e.interno}${e.patente ? ` (${e.patente})` : ""}`; if (!e.activo) f.avisos.push("el equipo está inactivo"); }
    }
    if (f.proveedorTexto) {
      const k = claveProveedor(f.proveedorTexto), c = f.proveedorTexto.replace(/\D/g, "");
      const p = proveedores.find((x) => claveProveedor(x.razonSocial) === k) ?? (c.length === 11 ? proveedores.find((x) => x.cuit?.replace(/\D/g, "") === c) : undefined);
      if (p) { f.proveedorId = p.id; f.proveedor = p.razonSocial; }
      else { f.proveedorNuevo = true; f.proveedor = f.proveedorTexto.trim(); f.avisos.push(`proveedor nuevo: se da de alta «${f.proveedor}»`); }
    }
    if (f.litros === null) f.errores.push("faltan los litros");
    else if (f.litros === "NaN" || Number(f.litros) <= 0 || Number(f.litros) > 2000) f.errores.push(`litros inválidos “${f.litrosTexto}” (más de 0 y hasta 2.000)`);
    if (f.importe === null) f.errores.push("falta el importe");
    else if (f.importe === "NaN" || Number(f.importe) <= 0) f.errores.push(`importe inválido “${f.importeTexto}”`);
    if (f.errores.length) continue;
    f.precioLitro = new Decimal(f.importe!).div(f.litros!).toDecimalPlaces(2).toString();
    const clave = `${f.equipoId}|${f.fecha}|${Number(f.litros).toFixed(2)}|${Number(f.importe).toFixed(2)}`;
    if (vistos.has(clave)) { f.errores.push(`repetida en la fila ${vistos.get(clave)} del archivo`); continue; }
    vistos.set(clave, f.n);
    if (existentes.some((x) => x.equipoId === f.equipoId && x.fecha.toISOString().slice(0, 10) === f.fecha && Number(x.litros) === Number(f.litros) && Number(x.importe) === Number(f.importe))) f.errores.push("ya está cargada (mismo dominio, día, litros e importe)");
  }
}

export async function confirmarImportacionCombustible(entrada: FilaCombustible[], usuarioId: number): Promise<{ ok: true; r: ResultadoCombustible } | { ok: false; errores: string[] }> {
  const filas = entrada.map((f) => ({ ...f, errores: [], avisos: [] }));
  return prisma.$transaction(async (tx) => {
    await analizar(filas, tx);
    const malas = filas.filter((f) => f.errores.length);
    if (malas.length) return { ok: false as const, errores: malas.map((f) => `Fila ${f.n}: ${f.errores.join("; ")}`) };
    // Proveedores nuevos: uno por nombre (aunque aparezca en varias filas)
    const nuevos = new Map<string, number>();
    for (const f of filas.filter((x) => x.proveedorNuevo)) {
      const k = claveProveedor(f.proveedor!);
      if (!nuevos.has(k)) {
        const p = await tx.proveedor.create({ data: { razonSocial: f.proveedor!.slice(0, 200), rubro: "Combustible" } });
        await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "proveedores", registroId: p.id, despues: p }, tx);
        nuevos.set(k, p.id);
      }
      f.proveedorId = nuevos.get(k)!;
    }
    let litros = new Decimal(0), importe = new Decimal(0);
    for (const f of filas) {
      const c = await tx.cargaCombustible.create({ data: {
        fecha: new Date(`${f.fecha}T00:00:00Z`), equipoId: f.equipoId!, proveedorId: f.proveedorId, litros: f.litros!, precioLitro: f.precioLitro!,
        importe: new Decimal(f.importe!).toDecimalPlaces(2).toString(), tanqueLleno: false, observaciones: "Importado de planilla", usuarioId,
      } });
      litros = litros.add(f.litros!); importe = importe.add(f.importe!);
      await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "combustible", registroId: c.id, despues: c }, tx);
    }
    return { ok: true as const, r: { cargas: filas.length, litros: litros.toFixed(2), importe: importe.toFixed(2), proveedoresNuevos: nuevos.size } };
  }, { timeout: 180000 });
}
