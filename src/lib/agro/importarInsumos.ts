// FB-308: importación de insumos agrícolas con su stock por depósito (sucursal), precio de costo y de venta.
// Una fila por insumo: código, producto, grupo, unidad (si falta se deduce del nombre: «x20lt» → litros), precio de costo,
// precio de venta, moneda y una columna por depósito con la cantidad. Sirve para la primera carga (solo nombres) y para
// volver a subirla completa: el insumo se reconoce por el código (o por el nombre) y se actualiza; la cantidad de cada
// depósito queda como la del archivo (entra la diferencia al precio de costo, o sale como ajuste). Celda vacía = no se
// toca.
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { descontarLotesAutoTx, ingresarStockTx } from "./stock";
import { cargarTabla } from "../cotizaciones";
import { dec, norm, MAX_FILAS_CAMPOS_LOTES } from "./importarCamposLotes";

import { CATEGORIAS_INSUMO, UNIDADES_INSUMO, type FilaInsumo, type PreviaInsumos, type ResultadoInsumos } from "./insumosTipos";
export { CATEGORIAS_INSUMO, UNIDADES_INSUMO, type FilaInsumo, type PreviaInsumos, type ResultadoInsumos };

type Col = "codigo" | "nombre" | "categoria" | "unidad" | "costo" | "venta" | "moneda" | "minimo" | "observaciones" | "deposito" | "cantidad" | "ignorar";
const SINONIMOS: [Col, RegExp][] = [
  ["codigo", /^(codigo|cod|articulo|art|sku)( del articulo)?$/],
  ["nombre", /^(producto|denominacion|descripcion|nombre|insumo)/],
  ["categoria", /^(grupo|categoria|rubro|familia|tipo)/],
  ["unidad", /^(unidad|um|u m|unid)/],
  ["ignorar", /valorizad|^total/], // «Stock valorizado»: se calcula, no se importa
  ["costo", /^(precio (de )?costo|costo)/],
  ["venta", /^(precio (de )?venta|venta|precio)( (usd|u s d|ars|pesos|dolares))?$|^precio (de )?venta/],
  // FB-311: formato «un renglón por producto y depósito» (inventario): depósito y existencia
  ["deposito", /^(deposito|sucursal|almacen)$/],
  ["cantidad", /^(ex fisica|existencia( fisica)?|cantidad|stock|cant|stock fisico)$/],
  ["moneda", /^moneda/],
  ["minimo", /^(stock )?minimo/],
  ["observaciones", /^(observ|nota|coment)/],
];
const NOMBRES: Record<Col, string> = { codigo: "Código", nombre: "Producto", categoria: "Grupo / categoría", unidad: "Unidad", costo: "Precio de costo", venta: "Precio de venta", moneda: "Moneda", minimo: "Stock mínimo", observaciones: "Observaciones", deposito: "Depósito", cantidad: "Cantidad (existencia)", ignorar: "no se usa (se calcula)" };

/** Número de la celda tal como lo deja Excel («48.23», «57.875999999999998») → con coma decimal, redondeado. */
const comaDecimal = (t: string, decimales: number) => (/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(t.trim()) ? new Decimal(t.trim()).toDecimalPlaces(decimales).toString().replace(".", ",") : t);

/**
 * FB-311: el inventario viene con un renglón por producto y depósito (Artículo, Denominación, Ex. física, Depósito,
 * Grupo, Costo, Venta): se junta en un renglón por producto con una columna por depósito.
 */
function aAncho(enc: string[], cols: (Col | null)[], datos: { f: string[]; n: number }[]) {
  const j = (c: Col) => cols.indexOf(c);
  const v = (f: string[], c: Col) => (j(c) < 0 ? "" : f[j(c)] ?? "");
  const usd = [j("costo"), j("venta")].some((k) => k >= 0 && /usd|u\$s|us\$|dolar/i.test(enc[k]));
  const deps: string[] = [];
  const grupos = new Map<string, { filas: { f: string[]; n: number }[]; cant: Map<string, string> }>();
  const sueltas: { f: string[]; n: number; dep: string }[] = [];
  for (const d of datos) {
    const dep = v(d.f, "deposito").trim();
    if (dep && !deps.some((x) => norm(x) === norm(dep))) deps.push(dep);
    const k = v(d.f, "codigo").replace(/\s+/g, "").toUpperCase() || `n:${norm(limpiarNombre(v(d.f, "nombre")))}`;
    const g = grupos.get(k) ?? { filas: [] as { f: string[]; n: number }[], cant: new Map<string, string>() };
    if (dep && g.cant.has(norm(dep))) { sueltas.push({ ...d, dep }); continue; } // mismo producto y depósito dos veces: queda aparte (repetida)
    g.filas.push(d);
    if (dep) g.cant.set(norm(dep), comaDecimal(v(d.f, "cantidad"), 3));
    grupos.set(k, g);
  }
  const primero = (fs: { f: string[] }[], c: Col) => fs.map((x) => v(x.f, c).trim()).find((t) => t && !/^0+([.,]0+)?$/.test(t)) ?? "";
  const filas: number[] = [], juntadas: number[] = [];
  const matriz: string[][] = [["Código", "Producto", "Grupo", "Unidad", "Precio de costo", "Precio de venta", "Moneda", "Stock mínimo", "Observaciones", ...deps]];
  const fila = (fs: { f: string[]; n: number }[], cant: (d: string) => string) => {
    matriz.push([v(fs[0].f, "codigo"), primero(fs, "nombre"), primero(fs, "categoria"), primero(fs, "unidad"), comaDecimal(primero(fs, "costo"), 4), comaDecimal(primero(fs, "venta"), 4), v(fs[0].f, "moneda") || (usd ? "USD" : ""), comaDecimal(primero(fs, "minimo"), 3), primero(fs, "observaciones"), ...deps.map(cant)]);
    filas.push(fs[0].n); juntadas.push(fs.length);
  };
  for (const g of grupos.values()) fila(g.filas, (d) => g.cant.get(norm(d)) ?? "");
  for (const x of sueltas) fila([x], (d) => (norm(d) === norm(x.dep) ? comaDecimal(v(x.f, "cantidad"), 3) : ""));
  return { matriz, filas, juntadas };
}

/** Grupo de la planilla → categoría del sistema («HERBICIDAS» → HERBICIDA, «INOCULANTES/CURASEMI» → INOCULANTE). */
export function categoriaDe(t: string): string | null {
  const n = norm(t);
  if (!n) return null;
  const directa = Object.entries(CATEGORIAS_INSUMO).find(([k, e]) => norm(k) === n || norm(e) === n);
  if (directa) return directa[0];
  if (/coady/.test(n)) return "COADYUVANTE";
  if (/fertil/.test(n)) return "FERTILIZANTE";
  if (/herbic/.test(n)) return "HERBICIDA";
  if (/fung/.test(n)) return "FUNGICIDA";
  if (/insect/.test(n)) return "INSECTICIDA";
  if (/inocul|curasem/.test(n)) return "INOCULANTE";
  if (/semill/.test(n)) return "SEMILLA";
  if (/vari|otro/.test(n)) return "OTRO";
  return null;
}
/** Unidad escrita en la planilla. */
export function unidadDe(t: string): string | null {
  const n = norm(t);
  if (!n) return null;
  if (/^(kg|kgs|kilo|kilos|kilogramos?)$/.test(n)) return "KG";
  if (/^(l|lt|lts|litros?)$/.test(n)) return "L";
  if (/^(bolsas?)$/.test(n)) return "BOLSA";
  if (/^(u|un|unid|unidad|unidades)$/.test(n)) return "UNIDAD";
  if (/^(tn|t|toneladas?)$/.test(n)) return "TN";
  return null;
}
/** Qué trae el envase según el nombre: «x20lt», «x 5 lts», «x500cc» → litros; «x20kg», «x100g» → kg (solo como aviso). */
export function unidadDelNombre(nombre: string): string {
  const s = nombre.toLowerCase();
  if (/\d\s*(lt|lts|l|litros?|cc|ml)\b/.test(s) || /\bx\s*(lt|lts)\b/.test(s)) return "L";
  if (/\d\s*(kg|kgs|g|gr|grs)\b\.?/.test(s)) return "KG";
  return "UNIDAD";
}
const monedaDe = (t: string): "ARS" | "USD" | null => { const n = norm(t); return !n ? null : /^(usd|u s d|us\$|u\$s|dolar|dolares|us)$/.test(n.replace(/\s+/g, " ")) || /us|dol/.test(n) ? "USD" : /^(\$|ars|pesos?)$/.test(n) ? "ARS" : null; };

/** Nombre prolijo: sin comillas de CSV sobrantes («"ACEITE ""DEGSER"" x20lt"» → «ACEITE "DEGSER" x20lt») ni espacios dobles. */
export function limpiarNombre(t: string) {
  let s = t.trim();
  if (s.length > 1 && s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1);
  return s.replace(/""/g, '"').replace(/\s+/g, " ").trim();
}

/** Revisa el archivo: arma las filas con sus errores y avisos (no guarda nada). */
export async function prepararImportacionInsumos(matriz: string[][]): Promise<PreviaInsumos> {
  const utiles = matriz.map((f, i) => ({ f: f.map((c) => String(c ?? "").trim()), n: i + 1 })).filter(({ f }) => f.some((c) => c !== ""));
  if (!utiles.length) throw new Error("El archivo está vacío");
  const detectar = (enc: string[]) => {
    const usados = new Set<Col>();
    return enc.map((h) => {
      const n = norm(h.replace(/\*/g, ""));
      if (!n) return null;
      const c = SINONIMOS.find(([col, re]) => !usados.has(col) && re.test(n))?.[0] ?? null;
      if (c) usados.add(c);
      return c;
    });
  };
  const iEnc = utiles.findIndex(({ f }) => detectar(f).includes("nombre"));
  if (iEnc < 0) throw new Error("No se encontró la fila de títulos: falta la columna «Producto» (o «Denominación»)");
  const enc = utiles[iEnc].f;
  const cols = detectar(enc);
  const datos = utiles.slice(iEnc + 1).filter(({ f }) => !f.some((c) => c.toLowerCase().includes("borrar esta fila")));
  if (datos.length > MAX_FILAS_CAMPOS_LOTES) throw new Error(`El archivo tiene ${datos.length} filas: el máximo por importación es ${MAX_FILAS_CAMPOS_LOTES}`);
  // FB-311: un renglón por producto y depósito → un renglón por producto con una columna por depósito
  if (cols.includes("deposito") && cols.includes("cantidad")) {
    const a = aAncho(enc, cols, datos);
    const previa = await prepararImportacionInsumos(a.matriz);
    previa.filas.forEach((f, i) => { f.n = a.filas[i]; if (a.juntadas[i] > 1) f.avisos.unshift(`Junta ${a.juntadas[i]} renglones (uno por depósito)`); });
    previa.columnas = enc.map((t, k) => ({ titulo: t || "(sin título)", uso: cols[k] ? NOMBRES[cols[k]!] : "no se usa" }));
    previa.resumen[0] = `${datos.length} renglón(es) → ${previa.filas.length} producto(s)`;
    return previa;
  }
  // Las columnas que no son de un dato del insumo son depósitos (sucursales) con la cantidad
  const existentes = await prisma.deposito.findMany({ select: { id: true, nombre: true, activo: true } });
  const depCols: { j: number; nombre: string; nuevo: boolean }[] = [];
  enc.forEach((t, j) => {
    if (cols[j] || !t) return;
    if (/valorizad|^total/i.test(norm(t))) return;
    const limpio = t.replace(/^(stock|cantidad|cant\.?|existencia)\s*[-:·]?\s*/i, "").replace(/\s*\((cantidad|stock)\)\s*$/i, "").trim();
    if (!limpio) return;
    const dep = existentes.find((d) => norm(d.nombre) === norm(limpio));
    depCols.push({ j, nombre: dep?.nombre ?? limpio, nuevo: !dep });
  });
  const val = (f: string[], c: Col) => { const j = cols.indexOf(c); return j < 0 ? "" : f[j] ?? ""; };
  const articulos = await prisma.articulo.findMany({ select: { id: true, nombre: true, codigo: true, tipo: true } });
  const porCodigo = new Map(articulos.filter((a) => a.codigo).map((a) => [a.codigo!.toUpperCase(), a]));
  const porNombre = new Map(articulos.map((a) => [norm(a.nombre), a]));
  const vistos = new Map<string, number>(); // clave → fila
  const codigos = new Map<string, { n: number; nombre: string }>();
  const filas: FilaInsumo[] = datos.map(({ f, n }) => {
    const errores: string[] = [], avisos: string[] = [];
    const nombre = limpiarNombre(val(f, "nombre")).slice(0, 120);
    const codigo = val(f, "codigo").replace(/\s+/g, "").toUpperCase().slice(0, 30) || null;
    if (!nombre) errores.push("Falta el producto");
    const catTxt = val(f, "categoria");
    const categoria = catTxt ? categoriaDe(catTxt) : null;
    if (catTxt && !categoria) errores.push(`Grupo «${catTxt}» no reconocido (${Object.values(CATEGORIAS_INSUMO).join(", ")})`);
    const uniTxt = val(f, "unidad");
    let unidad = uniTxt ? unidadDe(uniTxt) : null;
    if (uniTxt && !unidad) errores.push(`Unidad «${uniTxt}» no reconocida (kg, litros, bolsa, unidad, toneladas)`);
    // Un precio en 0 es «sin precio» (no pisa el que ya tenía)
    const precio = (c: Col) => { const t = val(f, c); const p = dec(t); if (p === "NaN") errores.push(`${NOMBRES[c]} inválido: «${t}»`); return p && p !== "NaN" && Number(p) !== 0 ? p : null; };
    const precioCosto = precio("costo"), precioVenta = precio("venta"), stockMinimo = precio("minimo");
    if ((precioCosto && Number(precioCosto) < 0) || (precioVenta && Number(precioVenta) < 0)) errores.push("Los precios no pueden ser negativos");
    const monTxt = val(f, "moneda");
    const moneda = (monTxt ? monedaDe(monTxt) : null) ?? (/u\$s|us\$|usd/i.test(`${val(f, "costo")} ${val(f, "venta")}`) || [cols.indexOf("costo"), cols.indexOf("venta")].some((k) => k >= 0 && /usd|u\$s|us\$|dolar/i.test(enc[k])) ? "USD" : "ARS");
    if (monTxt && !monedaDe(monTxt)) errores.push(`Moneda «${monTxt}» no reconocida (pesos o USD)`);
    const cantidades: FilaInsumo["cantidades"] = [];
    for (const d of depCols) {
      const t = f[d.j] ?? "";
      if (!t) continue;
      const q = dec(t);
      if (q === "NaN" || q === null || Number(q) < 0) { errores.push(`Cantidad inválida en «${d.nombre}»: «${t}»`); continue; }
      cantidades.push({ deposito: d.nombre, cantidad: new Decimal(q).toDecimalPlaces(3).toString() });
    }
    // Repetidos dentro del archivo: igual código y nombre → se ignora; mismo código con otro nombre → error
    const clave = `${codigo ?? ""}|${norm(nombre)}`;
    if (vistos.has(clave)) errores.push(`Repetida (igual a la fila ${vistos.get(clave)}): no se importa de nuevo`);
    else vistos.set(clave, n);
    if (codigo) {
      const otro = codigos.get(codigo);
      if (otro && norm(otro.nombre) !== norm(nombre)) errores.push(`El código ${codigo} ya está en la fila ${otro.n} con otro producto («${otro.nombre}»)`);
      else if (!otro) codigos.set(codigo, { n, nombre });
    }
    // ¿Ya existe? Primero por código; si no, por nombre
    const ex = (codigo && porCodigo.get(codigo)) || porNombre.get(norm(nombre)) || null;
    if (ex && ex.tipo !== "INSUMO_AGRO") errores.push(`«${ex.nombre}» ya existe como otro tipo de artículo (no insumo agrícola)`);
    if (ex && codigo && ex.codigo && ex.codigo.toUpperCase() !== codigo) errores.push(`«${ex.nombre}» ya tiene el código ${ex.codigo}`);
    if (ex && norm(ex.nombre) !== norm(nombre) && porNombre.has(norm(nombre))) errores.push(`Ya hay otro artículo llamado «${nombre}»`);
    if (!ex) {
      if (!categoria && !errores.length) errores.push("Falta el grupo / categoría");
      // La cantidad cuenta envases (bidones, bolsas, cajas): sin columna «Unidad» queda en unidad (envase)
      if (!unidad) { unidad = "UNIDAD"; const cont = unidadDelNombre(nombre); avisos.push(`Unidad: envase${cont !== "UNIDAD" ? ` (cada uno trae ${UNIDADES_INSUMO[cont]}, según el nombre)` : ""}`); }
    } else avisos.push(norm(ex.nombre) === norm(nombre) ? "Ya existe: se actualiza" : `Ya existe como «${ex.nombre}» (mismo código): se actualiza el nombre`);
    if (cantidades.some((c) => Number(c.cantidad) > 0) && !precioCosto) avisos.push("Sin precio de costo: el stock entra a costo 0 (o al promedio que ya tenía)");
    return { n, codigo, nombre, categoria, unidad, unidadDeducida: !uniTxt && !ex, precioCosto, precioVenta, moneda, stockMinimo, observaciones: val(f, "observaciones").slice(0, 500) || null, cantidades, existente: ex ? { id: ex.id, nombre: ex.nombre } : null, errores, avisos };
  });
  const ok = filas.filter((x) => !x.errores.length);
  return {
    columnas: enc.map((t, j) => ({ titulo: t || "(sin título)", uso: cols[j] ? NOMBRES[cols[j]!] : depCols.find((d) => d.j === j) ? `Cantidad en ${depCols.find((d) => d.j === j)!.nombre}` : "no se usa" })),
    depositos: depCols.map(({ nombre, nuevo }) => ({ nombre, nuevo })),
    filas,
    resumen: [`${filas.length} fila(s)`, `${ok.filter((x) => !x.existente).length} nuevo(s)`, `${ok.filter((x) => x.existente).length} a actualizar`, `${filas.length - ok.length} con errores`, ...(depCols.length ? [`Depósitos: ${depCols.map((d) => `${d.nombre}${d.nuevo ? " (nuevo)" : ""}`).join(", ")}`] : ["Sin columnas de cantidad por depósito"])],
  };
}


/** Guarda todo junto (o nada): insumos, depósitos nuevos y el stock de cada depósito. */
export async function confirmarImportacionInsumos(entrada: FilaInsumo[], usuarioId: number, hoy = new Date()): Promise<{ ok: true; r: ResultadoInsumos } | { ok: false; errores: string[] }> {
  // Se vuelve a revisar contra la base (no se confía en lo que mandó el navegador); los números van con coma decimal
  const deps = [...new Set(entrada.flatMap((x) => x.cantidades.map((c) => String(c.deposito))))];
  const nro = (v: string | null | undefined) => (v ? String(v).replace(".", ",") : "");
  const previa = await prepararImportacionInsumos([["Código", "Producto", "Grupo", "Unidad", "Precio de costo", "Precio de venta", "Moneda", "Stock mínimo", "Observaciones", ...deps],
    ...entrada.map((f) => [f.codigo ?? "", f.nombre, f.categoria ?? "", f.unidadDeducida ? "" : f.unidad ?? "", nro(f.precioCosto), nro(f.precioVenta), f.moneda, nro(f.stockMinimo), f.observaciones ?? "", ...deps.map((d) => nro(f.cantidades.find((c) => c.deposito === d)?.cantidad))])]);
  const errores = previa.filas.flatMap((f, i) => f.errores.map((e) => `Fila ${entrada[i]?.n ?? f.n}: ${e}`));
  if (errores.length) return { ok: false, errores };
  const fecha = new Date(`${hoy.toISOString().slice(0, 10)}T00:00:00Z`);
  const tabla = previa.filas.some((f) => f.moneda === "USD" && f.precioCosto && f.cantidades.length) ? await cargarTabla(["DOLAR"]) : null;
  const dolar = tabla?.al("DOLAR", fecha)?.valor ?? null;
  if (tabla && !dolar) return { ok: false, errores: ["Hay precios de costo en dólares con stock y no hay cotización del dólar: cargala en Agricultura → Cotizaciones"] };
  const r: ResultadoInsumos = { creados: 0, actualizados: 0, depositos: 0, movimientos: 0 };
  await prisma.$transaction(async (tx) => {
    const deps = new Map<string, number>();
    for (const p of previa.depositos) {
      const d = p.nuevo ? (r.depositos++, await tx.deposito.create({ data: { nombre: p.nombre } })) : await tx.deposito.findFirstOrThrow({ where: { nombre: p.nombre } });
      if (!d.activo) await tx.deposito.update({ where: { id: d.id }, data: { activo: true } });
      deps.set(p.nombre, d.id);
    }
    for (const f of previa.filas) {
      const precios = { ...(f.precioCosto ? { precioCosto: f.precioCosto } : {}), ...(f.precioVenta ? { precioVenta: f.precioVenta } : {}), ...(f.precioCosto || f.precioVenta ? { monedaPrecio: f.moneda } : {}) };
      let id: number;
      if (f.existente) {
        const antes = await tx.articulo.findUniqueOrThrow({ where: { id: f.existente.id } });
        const a = await tx.articulo.update({ where: { id: antes.id }, data: { nombre: f.nombre, ...(f.codigo ? { codigo: f.codigo } : {}), ...(f.categoria ? { categoria: f.categoria } : {}), ...(f.unidad && !f.unidadDeducida ? { unidad: f.unidad } : {}), ...(f.stockMinimo ? { stockMinimo: f.stockMinimo } : {}), ...(f.observaciones ? { observaciones: f.observaciones } : {}), ...precios, activo: true } });
        await auditar({ usuarioId, operacion: "EDITAR", modulo: "insumos", registroId: a.id, antes, despues: a }, tx);
        id = a.id; r.actualizados++;
      } else {
        const a = await tx.articulo.create({ data: { tipo: "INSUMO_AGRO", nombre: f.nombre, codigo: f.codigo, categoria: f.categoria, unidad: f.unidad ?? "UNIDAD", stockMinimo: f.stockMinimo, observaciones: f.observaciones, ...precios } });
        await auditar({ usuarioId, operacion: "CREAR", modulo: "insumos", registroId: a.id, despues: a }, tx);
        id = a.id; r.creados++;
      }
      // Stock: la cantidad del archivo pasa a ser la del depósito
      const costoArs = f.precioCosto ? (f.moneda === "USD" ? new Decimal(f.precioCosto).mul(dolar!) : new Decimal(f.precioCosto)).toDecimalPlaces(4) : null;
      for (const c of f.cantidades) r.movimientos += await fijarStock(tx, id, deps.get(c.deposito)!, new Decimal(c.cantidad), costoArs, fecha, usuarioId);
    }
  }, { timeout: 120000 });
  return { ok: true, r };
}

/** Deja el saldo del depósito en la cantidad pedida: entra la diferencia (al costo) o sale como ajuste. */
async function fijarStock(tx: Tx, articuloId: number, depositoId: number, cantidad: Decimal, costoArs: Decimal | null, fecha: Date, usuarioId: number): Promise<number> {
  const s = await tx.stockArticulo.findUnique({ where: { articuloId_depositoId: { articuloId, depositoId } } });
  const actual = new Decimal(s?.cantidad.toString() ?? 0);
  const dif = cantidad.sub(actual);
  if (dif.isZero()) return 0;
  if (dif.gt(0)) {
    const costo = costoArs ?? new Decimal(s?.costoPromedio.toString() ?? 0);
    await ingresarStockTx(tx, { articuloId, depositoId, cantidad: dif.toString(), costoUnitario: costo.toString(), fecha, observaciones: "Importación de insumos (stock por depósito)" }, usuarioId);
    return 1;
  }
  const costo = new Decimal(s!.costoPromedio.toString());
  // FB-320: lo que baja sale primero de lo que está sin lote y después de los lotes que vencen antes (un ajuste por lote)
  const partes = await descontarLotesAutoTx(tx, articuloId, depositoId, dif.neg());
  await tx.stockArticulo.update({ where: { articuloId_depositoId: { articuloId, depositoId } }, data: { cantidad: cantidad.toString() } });
  for (const p of partes) {
    const mov = await tx.movimientoStock.create({ data: { fecha, tipo: "AJUSTE", articuloId, depositoId, cantidad: p.cantidad.neg().toString(), costoUnitario: costo.toString(), costoTotal: p.cantidad.neg().mul(costo).toDecimalPlaces(2).toString(), loteProveedor: p.lote || null, observaciones: "Importación de insumos: cantidad del archivo", usuarioId } });
    await auditar({ usuarioId, operacion: "AJUSTE_STOCK", modulo: "stock", registroId: mov.id, antes: { cantidad: actual.toString() }, despues: { cantidad: cantidad.toString(), motivo: "Importación de insumos", lote: p.lote || null } }, tx);
  }
  return 1;
}
