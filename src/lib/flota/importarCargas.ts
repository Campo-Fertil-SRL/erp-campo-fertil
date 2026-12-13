// FB-379: carga masiva de las cargas de combustible del resumen del proveedor (PDF): cada renglón es un remito
// (fecha, número, producto, cantidad, importe y observación con el dominio o el destino). El combustible sale del
// acopio al equipo del dominio, a una cisterna o a «otro», al precio del remito; lo que no es combustible (urea, agua)
// queda como gasto del equipo. Lo ya importado (mismo remito y producto) se saltea.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { ingresoAcopio, insumoAcopio, salidaAcopio } from "./acopio";

export interface FilaCarga {
  n: number; fecha: string; remito: string; producto: string; cantidad: string; importe: string | null; factura: string; obs: string;
  esCombustible: boolean; dominio: string | null;
  destino: "EQUIPO" | "CISTERNA" | "OTRO" | "GASTO" | "SALTEAR"; equipoId: string; cisternaId: string; texto: string; precioLitro: string;
  aviso: string; yaCargada: boolean;
}

const COMBUSTIBLE = /gas ?oil|gasoil|euro|diesel|infinia|nafta|v-?power|ultra/i;
const num = (t: string) => new Decimal(t.replace(/\./g, "").replace(",", "."));
const normPat = (t: string) => t.toUpperCase().replace(/[^A-Z0-9]/g, "");
const sinDobles = (t: string) => t.toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Z]/g, "").replace(/(.)\1+/g, "$1");

/** Renglones del texto del PDF del proveedor. */
export function leerRenglonesCargas(texto: string) {
  const re = /^(\d{2}\/\d{2}\/\d{4}) R (\d{4}-\d{8}) (.+?)\s*(\d{1,3}(?:\.\d{3})*,\d+) (?:\$ ([\d.]+,\d{2})|Sin Facturar)\s*(?:(\d{2}-\d{4}) )?(.*)$/i;
  const filas: { fecha: string; remito: string; producto: string; cantidad: string; importe: string | null; factura: string; obs: string }[] = [];
  for (const l of texto.split(/\r?\n/)) {
    const m = l.trim().match(re);
    if (!m) continue;
    const [d, mo, a] = m[1].split("/");
    filas.push({ fecha: `${a}-${mo}-${d}`, remito: m[2], producto: m[3].trim(), cantidad: m[4], importe: m[5] ?? null, factura: m[6] ?? "", obs: m[7].trim() });
  }
  return filas;
}

/**
 * FB-401: en el PDF, la columna «Fac. A N°» tiene celdas combinadas: el número aparece una sola vez, centrado en el
 * grupo de renglones que factura. Con la posición de cada texto en la página se reparte: cada número se queda con los
 * renglones (siguiendo desde el último asignado) cuyo centro coincide con el del número. Devuelve, en orden, el remito
 * de cada renglón y su factura.
 */
export type ItemPdf = { s: string; x: number; y: number };
export type FacturaPorPosicion = { remito: string; factura: string | null };
export function facturasPorPosicion(paginas: ItemPdf[][]): FacturaPorPosicion[] {
  const res: FacturaPorPosicion[] = [];
  let colX: number | null = null; // la columna «Fac. A N°» (el título está solo en la primera página)
  for (const items of paginas) {
    const cab0 = items.find((i) => /^fac/i.test(i.s.trim()));
    if (cab0) colX = cab0.x;
    const cab = colX === null ? null : { x: colX };
    const fechas = items.filter((i) => /^\d{2}\/\d{2}\/\d{4}$/.test(i.s.trim())).sort((a, b) => b.y - a.y);
    const filas = fechas.map((d) => {
      const enLinea = items.filter((i) => Math.abs(i.y - d.y) < 2).sort((a, b) => a.x - b.x);
      const remito = enLinea.map((i) => i.s).join(" ").match(/\d{4}-\d{8}/)?.[0] ?? "";
      const sinFacturar = /sin facturar/i.test(enLinea.map((i) => i.s).join(" "));
      return { y: d.y, remito, sinFacturar, factura: null as string | null };
    });
    const nums = cab ? items.filter((i) => /^\d{2}-\d{4}$/.test(i.s.trim()) && Math.abs(i.x - cab.x) < 40).sort((a, b) => b.y - a.y) : [];
    const alto = filas.length > 1 ? (filas[0].y - filas[filas.length - 1].y) / (filas.length - 1) : 12;
    let ini = 0;
    for (const n of nums) {
      while (ini < filas.length && filas[ini].sinFacturar) ini++;
      if (ini >= filas.length) break;
      // El último renglón del grupo: el que deja el centro del grupo más cerca del número
      let fin = ini, mejor = Infinity;
      for (let k = ini; k < filas.length && !filas[k].sinFacturar; k++) {
        const dif = Math.abs((filas[ini].y + filas[k].y) / 2 - n.y);
        if (dif < mejor) { mejor = dif; fin = k; }
        if ((filas[ini].y + filas[k].y) / 2 < n.y - alto) break;
      }
      if (mejor > alto) continue; // no cae en un grupo: se ignora
      for (let k = ini; k <= fin; k++) filas[k].factura = n.s.trim();
      ini = fin + 1;
    }
    res.push(...filas.map((f) => ({ remito: f.remito, factura: f.factura })));
  }
  return res;
}
/** Completa la factura de cada renglón leído del texto con la de su posición (el n-ésimo con el mismo remito). */
export function completarFacturas<T extends { remito: string; factura: string }>(filas: T[], facturas?: FacturaPorPosicion[]): T[] {
  if (!facturas?.length) return filas;
  const usados = new Map<string, number>();
  return filas.map((f) => {
    const n = usados.get(f.remito) ?? 0;
    usados.set(f.remito, n + 1);
    const x = facturas.filter((p) => p.remito === f.remito)[n];
    return f.factura || !x?.factura ? f : { ...f, factura: x.factura };
  });
}

/** Dominio escrito en la observación (AA 123 BC o ABC 123, con o sin espacios / guiones). */
export function dominioDe(obs: string): string | null {
  const t = ` ${obs.toUpperCase().replace(/[.,()]/g, " ")} `;
  const m = t.match(/[\s-]([A-Z]{2})\s*-?\s*(\d{3})\s*-?\s*([A-Z]{2})(?=[\s.-])/) ?? t.match(/[\s-]([A-Z]{3})\s*-?\s*(\d{3})(?=[\s.-])/);
  return m ? m.slice(1).filter(Boolean).join("") : null;
}

export async function prepararImportacionCargas(acopioId: number, texto: string, facturas?: FacturaPorPosicion[]): Promise<{ filas: FilaCarga[] } | { error: string }> {
  const crudas = completarFacturas(leerRenglonesCargas(texto), facturas);
  if (!crudas.length) return { error: "No se encontraron cargas en el archivo (¿es el resumen de cargas del proveedor?)" };
  const [equipos, acopios, ya] = await Promise.all([
    prisma.equipo.findMany({ where: { activo: true }, select: { id: true, patente: true, interno: true } }),
    prisma.acopioCombustible.findMany({ where: { activo: true, tipo: "CISTERNA", id: { not: acopioId } }, select: { id: true, nombre: true } }),
    prisma.movimientoAcopio.findMany({ where: { acopioId, anulado: false, tipo: "SALIDA" }, select: { comprobante: true, observaciones: true, fecha: true, litros: true } }),
  ]);
  // FB-409: los insumos ya cargados en este acopio (como movimiento INSUMO)
  const yaInsumos = await prisma.movimientoAcopio.findMany({ where: { acopioId, anulado: false, tipo: "INSUMO" }, select: { comprobante: true, producto: true } });
  // También las cargas de combustible ya cargadas a los camiones (desde Combustible), con la misma fecha y litros
  const fechas = [...new Set(crudas.map((c) => c.fecha))].map((f) => new Date(`${f}T00:00:00Z`));
  const cargasEq = await prisma.cargaCombustible.findMany({ where: { activo: true, fecha: { in: fechas } }, select: { equipoId: true, fecha: true, litros: true } });
  const porPatente = new Map(equipos.flatMap((e) => [e.patente, e.interno].filter(Boolean).map((p) => [normPat(p!), e.id] as const)));
  // Último precio por producto, para los renglones «sin facturar»
  const ultimoPrecio = new Map<string, string>();
  for (const c of crudas) if (c.importe) ultimoPrecio.set(c.producto.toUpperCase(), num(c.importe).div(num(c.cantidad)).toDecimalPlaces(4).toString());
  const filas = crudas.map((c, i): FilaCarga => {
    const esCombustible = COMBUSTIBLE.test(c.producto);
    const dom = dominioDe(c.obs), equipoId = dom ? porPatente.get(dom) : undefined;
    const precio = c.importe ? num(c.importe).div(num(c.cantidad)).toDecimalPlaces(4).toString() : ultimoPrecio.get(c.producto.toUpperCase()) ?? "";
    const marca = `R ${c.remito}`;
    let destino: FilaCarga["destino"] = "OTRO", cisternaId = "", aviso = "";
    if (!esCombustible) destino = "GASTO"; // FB-415: sin equipo reconocido no se saltea: hay que elegirlo
    else if (equipoId) destino = "EQUIPO";
    else if (/cist|sist|tanq|tamb|bid/i.test(c.obs)) {
      const txt = sinDobles(c.obs);
      const cand = acopios.filter((a) => a.nombre.split(/\s+/).map(sinDobles).filter((w) => w.length >= 4 && !/^(TANQUE|CISTERNA|SISTERNA)$/.test(w)).some((w) => txt.includes(w)));
      if (cand.length === 1) { destino = "CISTERNA"; cisternaId = String(cand[0].id); }
    }
    if (!c.importe) aviso = "Sin facturar: precio del último remito de ese producto";
    if (esCombustible && dom && !equipoId) aviso = [aviso, `El dominio ${dom} no está cargado`].filter(Boolean).join(" · ");
    if (!esCombustible && !equipoId) aviso = [aviso, `Insumo sin equipo reconocido${dom ? ` (el dominio ${dom} no está cargado)` : ""}: elegí el equipo`].filter(Boolean).join(" · ");
    const yaCargada = esCombustible
      ? ya.some((m) => m.comprobante === marca && (m.observaciones ?? "").includes(c.producto)) || ya.some((m) => !m.comprobante && m.fecha.toISOString().slice(0, 10) === c.fecha && new Decimal(m.litros.toString()).abs().eq(num(c.cantidad)))
        || (!!equipoId && cargasEq.some((k) => k.equipoId === equipoId && k.fecha.toISOString().slice(0, 10) === c.fecha && new Decimal(k.litros.toString()).eq(num(c.cantidad))))
      : yaInsumos.some((m) => m.comprobante === marca && (m.producto ?? "") === c.producto.trim().toUpperCase().slice(0, 80));
    if (yaCargada) aviso = [aviso, "Parece ya cargada (mismo remito, o misma fecha y litros)"].filter(Boolean).join(" · ");
    return { n: i + 1, ...c, esCombustible, dominio: dom, destino: yaCargada ? "SALTEAR" : destino, equipoId: equipoId ? String(equipoId) : "", cisternaId, texto: c.obs, precioLitro: precio, aviso, yaCargada };
  });
  return { filas };
}

/** Registra las filas elegidas: el combustible como salida del acopio (precio del remito); lo demás, gasto del equipo. */
export async function confirmarImportacionCargas(acopioId: number, filas: FilaCarga[], opc: { porCanje: boolean; proveedorId: string }, usuarioId: number) {
  const elegidas = filas.filter((f) => f.destino !== "SALTEAR");
  if (!elegidas.length) return { ok: false as const, error: "No hay cargas para registrar" };
  if (opc.porCanje && !Number(opc.proveedorId)) return { ok: false as const, error: "Elegí el proveedor (las cargas van a cuenta de su canje)" };
  const litros = elegidas.filter((f) => f.destino !== "GASTO").reduce((t, f) => t.add(num(f.cantidad)), new Decimal(0));
  const a = await prisma.acopioCombustible.findUnique({ where: { id: acopioId } });
  if (!a) return { ok: false as const, error: "Acopio inexistente" };
  // FB-400: a cuenta del canje, cada canje del proveedor entra al acopio como un ingreso estimado, en la FECHA del canje,
  // por los litros que compra su crédito al precio del GASOIL COMÚN de los remitos (el más cercano a esa fecha). Se agregan
  // los canjes que todavía no tienen su ingreso en este acopio. Lo que descuenta del crédito siguen siendo las cargas.
  const nuevos: { fecha: string; litros: Decimal; precio: Decimal; canjeId: number }[] = [];
  if (opc.porCanje) {
    if (await prisma.movimientoAcopio.findFirst({ where: { acopioId, anulado: false, tipo: "INGRESO", comprobante: "Canje (estimado)" } }))
      return { ok: false as const, error: "Este acopio tiene un ingreso «Canje (estimado)» de la forma anterior: borrá primero las cargas importadas y ese ingreso (tildalos y «Borrar definitivamente») y volvé a importar" };
    const comb = elegidas.filter((f) => f.destino !== "GASTO" && precioDe(f.precioLitro).gt(0));
    const comunes = comb.filter((f) => esGasoilComun(f.producto)).sort((x, y) => x.fecha.localeCompare(y.fecha));
    const base = comunes.length ? comunes : comb;
    if (!base.length) return { ok: false as const, error: "Falta el precio del gasoil en los remitos" };
    const precioAl = (fecha: string) => precioDe((base.find((f) => f.fecha >= fecha) ?? base[base.length - 1]).precioLitro);
    const ya = await prisma.movimientoAcopio.findMany({ where: { acopioId, anulado: false, tipo: "INGRESO", comprobante: { startsWith: "Canje " } }, select: { comprobante: true } });
    const conIngreso = new Set(ya.map((m) => Number(m.comprobante!.match(/^Canje (\d+) /)?.[1])).filter(Boolean));
    const canjes = await prisma.canjeCereal.findMany({ where: { proveedorId: Number(opc.proveedorId), tipo: "CANJE", anulado: false }, orderBy: [{ fecha: "asc" }, { id: "asc" }] });
    for (const c of canjes) {
      if (conIngreso.has(c.id)) continue;
      const fecha = c.fecha.toISOString().slice(0, 10), precio = precioAl(fecha);
      const l = new Decimal(c.monto.toString()).div(precio).toDecimalPlaces(2, Decimal.ROUND_DOWN);
      if (l.gt(0)) nuevos.push({ fecha, litros: l, precio, canjeId: c.id });
    }
  }
  const disponibles = nuevos.reduce((t, x) => t.add(x.litros), new Decimal(a.litros.toString()));
  if (litros.gt(disponibles)) {
    if (!opc.porCanje) return { ok: false as const, error: `No alcanza: las cargas suman ${litros.toNumber().toLocaleString("es-AR")} l y en el acopio hay ${Number(a.litros).toLocaleString("es-AR")} l. Cargá primero el ingreso (lo que compraron al proveedor) o marcá «A cuenta del canje de cereal».` };
    return { ok: false as const, error: `No alcanza el canje: las cargas suman ${litros.toNumber().toLocaleString("es-AR")} l y con los canjes del proveedor (al precio del gasoil común) hay ${disponibles.toDecimalPlaces(0).toNumber().toLocaleString("es-AR")} l. Cargá el canje o elegí menos fechas.` };
  }
  for (const x of nuevos) {
    const ing = await ingresoAcopio(acopioId, { fecha: x.fecha, litros: x.litros.toFixed(2).replace(".", ","), precioLitro: x.precio.toFixed(4).replace(".", ","), proveedorId: opc.proveedorId, comprobante: `Canje ${x.canjeId} (estimado)`, observaciones: "Litros estimados con el crédito del canje, al precio del gasoil común" }, usuarioId);
    if (!ing.ok) return { ok: false as const, error: ing.error };
  }
  const categoria = await prisma.categoriaGastoFlota.findFirst({ where: { codigo: "OTRO" } });
  let hechas = 0;
  const errores: string[] = [];
  for (const f of elegidas) {
    const marca = `R ${f.remito}`;
    if (f.destino === "GASTO") {
      if (!Number(f.equipoId) || !f.importe) { errores.push(`Renglón ${f.n} (${f.fecha.split("-").reverse().join("/")} ${f.producto}): ${!Number(f.equipoId) ? "elegí el equipo" : "falta el importe"}`); continue; }
      // FB-409: el insumo queda como movimiento del acopio (y gasto del equipo); si ya había un gasto de una importación
      // anterior para ese remito, se usa ese (no se duplica)
      const ligados = new Set((await prisma.movimientoAcopio.findMany({ where: { gastoFlotaId: { not: null } }, select: { gastoFlotaId: true } })).map((m) => m.gastoFlotaId!));
      const viejo = (await prisma.gastoFlota.findMany({ where: { activo: true, numeroFactura: marca, equipoId: Number(f.equipoId) }, select: { id: true, descripcion: true } })).find((g) => g.descripcion.includes(f.producto) && !ligados.has(g.id));
      const precioU = num(f.importe).div(num(f.cantidad)).toDecimalPlaces(4);
      const r = await insumoAcopio(acopioId, { fecha: f.fecha, insumo: f.producto, cantidad: f.cantidad, precioUnitario: precioU.toString().replace(".", ","), equipoId: f.equipoId, comprobante: f.remito, factura: f.factura || undefined, proveedorId: opc.proveedorId, porCanje: opc.porCanje ? "1" : "", observaciones: f.obs }, usuarioId, viejo?.id ?? null);
      if (r.ok) hechas++; else errores.push(`Renglón ${f.n} (${f.fecha.split("-").reverse().join("/")} ${f.obs}): ${r.error}`);
      continue;
    }
    const r = await salidaAcopio(acopioId, { fecha: f.fecha, litros: f.cantidad, destino: f.destino, equipoId: f.equipoId, cisternaId: f.cisternaId, destinoTexto: f.destino === "OTRO" ? f.texto : undefined, precioLitro: f.precioLitro.replace(".", ","), proveedorId: opc.proveedorId, porCanje: opc.porCanje ? "1" : "", comprobante: marca, producto: f.producto, factura: f.factura || undefined, observaciones: `${f.producto} · ${f.obs}`.slice(0, 300) }, usuarioId);
    if (r.ok) hechas++; else errores.push(`Renglón ${f.n} (${f.fecha.split("-").reverse().join("/")} ${f.obs}): ${r.error}`);
  }
  return { ok: true as const, hechas, errores };
}

/** FB-400: gasoil común (no el premium: Euro, Infinia, Ultra, V-Power, grado 3). */
const esGasoilComun = (p: string) => /gas ?oil|diesel/i.test(p) && !/euro|infinia|premium|ultra|power|grado ?3|g3/i.test(p);
const precioDe = (t: string) => { const x = t.trim(); try { return x.includes(",") ? num(x) : new Decimal(x || 0); } catch { return new Decimal(0); } };
const pesosTxt = (v: Decimal) => `$ ${v.toDecimalPlaces(2).toNumber().toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
