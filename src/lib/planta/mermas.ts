// FB-208: mermas de cada cereal en planta: humedad base, tabla de merma por humedad y % de volátil, manipuleo y zaranda.
import { prisma } from "../db";
import { Decimal } from "decimal.js";
import { auditar } from "../auditoria";
import { mermaPropuesta } from "./calculos";
import { reglasDe } from "./consultas";
import { sincronizarCosecha } from "./servicio";

const num = (s: string) => { const t = s.trim().replace(/%/g, ""); if (!t) return null; const x = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t); return Number.isFinite(x) ? x : NaN; };

/**
 * Lee la tabla pegada o escrita: una fila por línea, «humedad  merma %» separados por tabulación, punto y coma, «:»,
 * «→» o espacios (como sale al copiar dos columnas de Excel). Se ignoran encabezados y líneas vacías.
 */
export function leerTablaHumedad(texto: string): { filas: { humedad: number; pct: number }[]; errores: string[] } {
  const filas: { humedad: number; pct: number }[] = []; const errores: string[] = [];
  texto.split(/\r?\n/).forEach((linea, i) => {
    const l = linea.trim();
    if (!l || !/\d/.test(l)) return; // vacía o encabezado
    const partes = l.split(/\t|;|:|→|->|\s+/).map((x) => x.trim()).filter(Boolean);
    const [h, p] = [num(partes[0] ?? ""), num(partes[1] ?? "")];
    if (partes.length < 2 || h === null || p === null || Number.isNaN(h) || Number.isNaN(p)) { errores.push(`Línea ${i + 1}: «${l}» (poné humedad y % de merma)`); return; }
    if (h < 0 || h > 40 || p < 0 || p > 100) { errores.push(`Línea ${i + 1}: «${l}» fuera de rango`); return; }
    if (filas.some((f) => f.humedad === h)) { errores.push(`Línea ${i + 1}: la humedad ${h} está repetida`); return; }
    filas.push({ humedad: h, pct: p });
  });
  return { filas: filas.sort((a, b) => a.humedad - b.humedad), errores };
}

export async function guardarMermasCereal(productoId: number, x: { humedadBase?: string; volatil?: string; manipuleo?: string; zaranda?: string; tabla?: string }, usuarioId: number) {
  const e: Record<string, string> = {};
  const pct = (k: "volatil" | "manipuleo" | "zaranda" | "humedadBase") => { const v = num(x[k] ?? ""); if (v !== null && (Number.isNaN(v) || v < 0 || v > (k === "humedadBase" ? 40 : 100))) e[k] = "Valor inválido"; return v === null || Number.isNaN(v) ? null : v; };
  const datos = { humedadBase: pct("humedadBase"), mermaVolatil: pct("volatil"), mermaManipuleo: pct("manipuleo"), mermaZaranda: pct("zaranda") };
  const t = leerTablaHumedad(x.tabla ?? "");
  if (t.errores.length) e.tabla = t.errores.slice(0, 5).join(" · ");
  if (Object.keys(e).length) return { ok: false as const, errores: e };
  return prisma.$transaction(async (tx) => {
    const antes = await tx.productoCarga.findUnique({ where: { id: productoId }, include: { tablaMermaHumedad: { orderBy: { humedad: "asc" } } } });
    if (!antes) return { ok: false as const, errores: { _: "Cereal inexistente" } as Record<string, string> };
    await tx.productoCarga.update({ where: { id: productoId }, data: Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, v === null ? null : String(v)])) });
    await tx.mermaHumedad.deleteMany({ where: { productoId } });
    if (t.filas.length) await tx.mermaHumedad.createMany({ data: t.filas.map((f) => ({ productoId, humedad: String(f.humedad), porcentaje: String(f.pct) })) });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: productoId, antes: { cereal: antes.nombre, humedadBase: antes.humedadBase, volatil: antes.mermaVolatil, manipuleo: antes.mermaManipuleo, zaranda: antes.mermaZaranda, tabla: antes.tablaMermaHumedad.map((f) => [f.humedad, f.porcentaje]) }, despues: { ...datos, tabla: t.filas.map((f) => [f.humedad, f.pct]), motivo: "mermas del cereal (FB-208)" } }, tx);
    return { ok: true as const, filas: t.filas.length };
  });
}

/**
 * FB-209: vuelve a calcular la merma (y los kg con merma) de los ingresos ya cargados con las reglas actuales de su
 * cereal (tabla de humedad + volátil + manipuleo + zaranda). Solo los cereales que ya tienen sus mermas cargadas en
 * «Mermas por cereal»; no anulados. Los kg sin merma (balanza) no cambian. Sin `aplicar`, solo muestra qué cambiaría.
 * Al aplicar: una transacción, auditado, y la cosecha de cada ingreso propio se actualiza.
 */
export async function recalcularMermas(usuarioId: number, aplicar: boolean) {
  const ingresos = await prisma.ingresoPlanta.findMany({
    where: { anulado: false, cerrado: false, producto: { OR: [{ tablaMermaHumedad: { some: {} } }, { mermaVolatil: { gt: 0 } }, { mermaManipuleo: { gt: 0 } }, { mermaZaranda: { gt: 0 } }] } },
    select: { id: true, numero: true, kgSinMerma: true, mermaKg: true, kgConMerma: true, humedad: true, humedadFinal: true, puntos: true, producto: { select: { nombre: true, humedadBase: true, mermaVolatil: true, mermaManipuleo: true, mermaZaranda: true, tablaMermaHumedad: { select: { humedad: true, porcentaje: true } } } } },
  });
  const cambios = ingresos.map((i) => {
    const m = mermaPropuesta(i.kgSinMerma, i.humedad === null ? null : Number(i.humedad.toString()), i.humedadFinal === null ? null : Number(i.humedadFinal.toString()), i.puntos ? new Decimal(i.puntos.toString()) : null, reglasDe(i.producto)).kg;
    return { i, merma: Math.min(m, i.kgSinMerma) };
  }).filter((c) => c.merma !== c.i.mermaKg);
  const porCereal = new Map<string, { cantidad: number; antes: number; despues: number }>();
  for (const c of cambios) {
    const x = porCereal.get(c.i.producto.nombre) ?? { cantidad: 0, antes: 0, despues: 0 };
    x.cantidad++; x.antes += c.i.mermaKg; x.despues += c.merma; porCereal.set(c.i.producto.nombre, x);
  }
  const resumen = { revisados: ingresos.length, cantidad: cambios.length, porCereal: [...porCereal.entries()].map(([cereal, x]) => ({ cereal, ...x })).sort((a, b) => a.cereal.localeCompare(b.cereal)) };
  if (!aplicar || !cambios.length) return resumen;
  await prisma.$transaction(async (tx) => {
    for (const { i, merma } of cambios) {
      await tx.ingresoPlanta.update({ where: { id: i.id }, data: { mermaKg: merma, kgConMerma: i.kgSinMerma - merma } });
      await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: i.id, antes: { mermaKg: i.mermaKg, kgConMerma: i.kgConMerma }, despues: { mermaKg: merma, kgConMerma: i.kgSinMerma - merma, motivo: "recálculo de mermas por cereal (FB-209)" } }, tx);
      await sincronizarCosecha(tx, i.id); // las toneladas de su cosecha
    }
  }, { timeout: 300000 });
  return resumen;
}
