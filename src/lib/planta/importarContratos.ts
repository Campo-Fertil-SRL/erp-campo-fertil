// FB-435: importación masiva de contratos de venta desde la planilla de comercialización (una hoja por cereal, con las
// columnas del sistema del corredor: Entrega, Fin Entrega, Nro. Negocio, Contrato Corr., Fec. Origen, Comprador, Oper.,
// TT. Pact., TT. Fijadas, Precio, Moneda, Corredor, Observaciones…). Las toneladas vienen en negativo (son ventas): los
// renglones en positivo (contratos de clientes) no se importan. El cereal de cada hoja y cada comprador se reconocen una
// sola vez; lo ya cargado (mismo N° de contrato) se saltea. Al confirmar se guarda con el mismo servicio que la carga a
// mano (guardarContratoCereal, «a fijar») y lo fijado, como fijación (agregarFijacion), que vuelven a validar todo.
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { agregarFijacion, guardarContratoCereal } from "./contratos";

type Celda = string | number | boolean | Date | null;

import { claveNombre, normTexto as norm } from "./claveNombre";
const normNro = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^0+/, "");

/** Columnas: clave interna → títulos posibles (normalizados). Si un título se repite, vale el primero. */
const COLUMNAS: Record<string, string[]> = {
  desde: ["entrega", "inicio entrega"], hasta: ["fin entrega", "fecha fin entrega"], negocio: ["nro negocio"], numero: ["contrato corr"],
  fecha: ["fec origen"], comprador: ["comprador"], oper: ["oper"], tt: ["tt pact"], ttFin: ["tt pact fin"], fijadas: ["tt fijadas"],
  precio: ["precio"], moneda: ["moneda"], corredor: ["corredor"], obs: ["observaciones"],
};

export interface FilaContrato {
  n: number; hoja: string; fila: number;
  v: { negocio: string; numero: string; fecha: string; desde: string; hasta: string; comprador: string; oper: string; toneladas: number | null; fijadas: number | null; precio: number | null; moneda: "USD" | "ARS"; precioTexto: string; corredor: string; obs: string };
  yaCargado: string | null; avisos: string[]; errores: string[];
}

const iso = (c: Celda | undefined) => {
  if (c instanceof Date) return c.toISOString().slice(0, 10);
  const m = String(c ?? "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return "";
  const a = m[3].length === 2 ? `20${m[3]}` : m[3];
  return Number(m[1]) <= 31 && Number(m[2]) <= 12 ? `${a}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
};
const texto = (c: Celda | undefined) => (c === null || c === undefined ? "" : c instanceof Date ? iso(c) : String(c).trim());
const numero = (c: Celda | undefined) => {
  if (typeof c === "number") return Number.isFinite(c) ? c : null;
  const t = texto(c).replace(/\s/g, "");
  if (!/^-?\d+([.,]\d+)?$/.test(t)) return null;
  return Number(t.replace(",", "."));
};
/** Número con coma decimal (el sistema lee «1.886» como miles) */
export const conComa = (x: number, dec = 3) => String(Math.round(x * 10 ** dec) / 10 ** dec).replace(".", ",");

/** Lee las hojas con la cabecera de contratos (en la 1ª a 5ª fila). Corta en el resumen por comprador. */
export function leerPlanillaContratos(hojas: { sheet: string; data: Celda[][] }[]) {
  const filas: FilaContrato[] = [];
  const leidas: string[] = [], ignoradas: string[] = [];
  for (const { sheet, data } of hojas) {
    const iCab = (data ?? []).slice(0, 5).findIndex((r) => { const c = r.map((x) => norm(texto(x))); return c.includes("nro negocio") && c.includes("comprador"); });
    if (iCab < 0) { ignoradas.push(sheet); continue; }
    const cab = data[iCab].map((x) => norm(texto(x)));
    const idx: Record<string, number> = {};
    for (const [k, nombres] of Object.entries(COLUMNAS)) { const i = cab.findIndex((h) => nombres.includes(h)); if (i >= 0) idx[k] = i; }
    const de = (r: Celda[], k: string) => (idx[k] === undefined ? null : r[idx[k]]);
    leidas.push(sheet);
    for (let i = iCab + 1; i < data.length; i++) {
      const r = data[i] ?? [];
      // El resumen por comprador (y lo que sigue: contratos de compra, etc.) no se importa
      if (r.some((x) => norm(texto(x)) === "comprador")) break;
      const comprador = texto(de(r, "comprador")), nro = texto(de(r, "numero")), negocio = texto(de(r, "negocio"));
      const tt = numero(de(r, "tt")) ?? numero(de(r, "ttFin"));
      // Renglón vacío, título suelto u otra tabla (fletes, cupos…): sin toneladas ni fechas no es un contrato
      if (tt === null && !iso(de(r, "fecha")) && !iso(de(r, "desde"))) continue;
      const precioTexto = texto(de(r, "moneda"));
      const f: FilaContrato = {
        n: filas.length + 1, hoja: sheet, fila: i + 1,
        v: {
          negocio, numero: /^x+$/i.test(nro) ? "" : nro, fecha: iso(de(r, "fecha")), desde: iso(de(r, "desde")), hasta: iso(de(r, "hasta")), comprador,
          oper: texto(de(r, "oper")).toUpperCase(), toneladas: tt, fijadas: numero(de(r, "fijadas")), precio: numero(de(r, "precio")),
          moneda: /peso|ars|\$/i.test(precioTexto) ? "ARS" : "USD", precioTexto, corredor: texto(de(r, "corredor")), obs: texto(de(r, "obs")),
        },
        yaCargado: null, avisos: [], errores: [],
      };
      filas.push(f);
    }
  }
  return { filas, leidas, ignoradas };
}

/** Lo que se va a guardar de cada renglón (o por qué no). */
function revisar(f: FilaContrato) {
  const v = f.v, e: string[] = [], a: string[] = [];
  if (!v.comprador) e.push("Sin comprador");
  if (!v.numero && !v.negocio) e.push("Sin N° de contrato");
  if (v.toneladas === null || v.toneladas === 0) e.push("Sin toneladas");
  else if (v.toneladas > 0) e.push("Toneladas en positivo: no es un contrato de venta");
  if (!v.fecha && !v.desde) e.push("Sin fecha");
  if (!v.numero && v.negocio) a.push("Sin N° de contrato del comprador: va el N° de negocio");
  if (v.desde && v.hasta && v.hasta < v.desde) a.push("La fecha de fin de entrega es anterior al inicio: no se carga");
  const tn = Math.abs(v.toneladas ?? 0);
  let fijadas = Math.min(Math.abs(v.fijadas ?? 0), tn), precio = v.precio && v.precio > 0 ? v.precio : null;
  if (fijadas > 0 && !precio) {
    // El precio escrito en «Moneda» («USD220», «240»): si hay uno solo, es ese
    const nums = (v.precioTexto.match(/\d+(?:[.,]\d+)?/g) ?? []).map((x) => Number(x.replace(",", ".")));
    if (nums.length === 1 && nums[0] > 0) precio = nums[0];
    else { a.push(`${conComa(fijadas)} t fijadas ${nums.length > 1 ? `con varios precios (${v.precioTexto})` : "sin precio"}: cargá las fijaciones a mano`); fijadas = 0; }
  }
  if (fijadas > 0 && precio) a.push(`Fija ${conComa(fijadas)} t a ${v.moneda} ${conComa(precio, 2)} (con la fecha del contrato)`);
  return { errores: e, avisos: a, tn, fijadas, precio };
}

export interface MapasContratos {
  /** hoja → id de cereal */
  cereales: Record<string, string>;
  /** clave del comprador → id de cliente («nuevo» = crearlo con el nombre de la planilla) */
  compradores: Record<string, string>;
}

/** Vista previa: renglones con lo ya cargado, y lo que hay que reconocer (cereal de cada hoja y compradores), con sugerencias. */
export async function prepararImportacionContratos(filas: FilaContrato[]) {
  const [cereales, clientes, ya] = await Promise.all([
    // Los cereales primero; los demás productos también, por si el cereal todavía no está marcado como tal
    prisma.productoCarga.findMany({ where: { activo: true }, select: { id: true, nombre: true, esCereal: true }, orderBy: [{ esCereal: "desc" }, { nombre: "asc" }] }),
    prisma.cliente.findMany({ where: { activo: true, interno: false }, select: { id: true, razonSocial: true }, orderBy: { razonSocial: "asc" } }),
    prisma.contratoCereal.findMany({ where: { anulado: false }, select: { numero: true } }),
  ]);
  const cargados = new Set(ya.map((c) => normNro(c.numero)));
  const vistos = new Set<string>();
  for (const f of filas) {
    const r = revisar(f);
    f.errores = r.errores; f.avisos = r.avisos;
    const nro = normNro(f.v.numero || f.v.negocio);
    f.yaCargado = nro && cargados.has(nro) ? "ya cargado" : nro && vistos.has(nro) ? "repetido en la planilla" : null;
    if (nro) vistos.add(nro);
  }
  const sugerirCliente = (nombre: string) => {
    const k = claveNombre(nombre), sinSoc = (t: string) => claveNombre(t.replace(/\b(s\.?\s?r\.?\s?l|s\.?\s?a\.?\s?u?|sas|argentina)\b\.?/gi, ""));
    return clientes.find((c) => claveNombre(c.razonSocial) === k) ?? clientes.find((c) => sinSoc(c.razonSocial) === sinSoc(nombre))
      ?? clientes.find((c) => { const x = sinSoc(c.razonSocial); return x.length >= 4 && (x.startsWith(sinSoc(nombre)) || sinSoc(nombre).startsWith(x)); }) ?? null;
  };
  // Solo las hojas con algo para registrar piden el cereal
  const hojas = [...new Set(filas.filter((f) => !f.errores.length && !f.yaCargado).map((f) => f.hoja))].map((hoja) => {
    const p = cereales.find((c) => norm(c.nombre) === norm(hoja)) ?? cereales.find((c) => norm(hoja).startsWith(norm(c.nombre)) || norm(c.nombre).startsWith(norm(hoja)));
    return { clave: hoja, nombre: hoja, filas: filas.filter((f) => f.hoja === hoja && !f.errores.length && !f.yaCargado).length, sugerido: p ? String(p.id) : "" };
  });
  const porClave = new Map<string, { clave: string; nombre: string; filas: number; sugerido: string }>();
  for (const f of filas) {
    if (!f.v.comprador || f.errores.length || f.yaCargado) continue;
    const k = claveNombre(f.v.comprador);
    const x = porClave.get(k) ?? { clave: k, nombre: f.v.comprador, filas: 0, sugerido: String(sugerirCliente(f.v.comprador)?.id ?? "") };
    x.filas++; porClave.set(k, x);
  }
  return {
    filas,
    reconocer: { cereales: hojas, compradores: [...porClave.values()].sort((a, b) => a.nombre.localeCompare(b.nombre)) },
    opciones: { cereales: cereales.map((c) => ({ valor: String(c.id), etiqueta: c.nombre })), clientes: clientes.map((c) => ({ valor: String(c.id), etiqueta: c.razonSocial })) },
  };
}

/** Observaciones del contrato: las de la planilla más el N° de negocio, la operación y el precio escrito. */
function observaciones(v: FilaContrato["v"]) {
  return [v.obs, v.negocio && `Negocio ${v.negocio}`, v.oper && `Operación ${v.oper}`, v.precioTexto && `Precio en planilla: ${v.precioTexto}`].filter(Boolean).join(" · ");
}

/** Confirmación: vuelve a revisar lo ya cargado y guarda cada contrato (y su fijación) con el servicio de la carga a mano. */
export async function confirmarImportacionContratos(filasIn: FilaContrato[], mapas: MapasContratos, omitir: number[], usuarioId: number) {
  const { filas } = await prepararImportacionContratos(filasIn.map((f) => ({ ...f, yaCargado: null, avisos: [], errores: [] })));
  // Los compradores elegidos como «nuevo» se crean con el nombre de la planilla (uno por nombre)
  for (const [clave, valor] of Object.entries(mapas.compradores)) {
    if (valor !== "nuevo") continue;
    const nombre = (filas.find((f) => claveNombre(f.v.comprador) === clave)?.v.comprador ?? clave).slice(0, 200);
    const existe = await prisma.cliente.findFirst({ where: { razonSocial: { equals: nombre, mode: "insensitive" } } });
    const c = existe ?? await prisma.cliente.create({ data: { razonSocial: nombre } });
    if (!existe) await auditar({ usuarioId, operacion: "CREAR", modulo: "clientes", registroId: c.id, despues: { ...c, origen: "Importación de contratos" } });
    mapas.compradores[clave] = String(c.id);
  }
  const saltear = new Set(omitir);
  let hechas = 0;
  const errores: string[] = [], avisos: string[] = [];
  for (const f of filas) {
    if (saltear.has(f.n) || f.yaCargado || f.errores.length) continue;
    const donde = `${f.hoja} · fila ${f.fila}`;
    const compradorId = mapas.compradores[claveNombre(f.v.comprador)], productoId = mapas.cereales[f.hoja];
    if (!compradorId) { errores.push(`${donde}: falta elegir el comprador «${f.v.comprador}»`); continue; }
    if (!productoId) { errores.push(`${donde}: falta elegir el cereal de la hoja`); continue; }
    const r = revisar(f), v = f.v;
    const g = await guardarContratoCereal({
      numero: v.numero || v.negocio, fecha: v.fecha || v.desde, compradorId, productoId, toneladas: conComa(r.tn), aFijar: "SI",
      entregaDesde: v.desde, entregaHasta: v.desde && v.hasta && v.hasta < v.desde ? "" : v.hasta, corredor: v.corredor, observaciones: observaciones(v),
    }, null, usuarioId);
    if (!g.ok) { errores.push(`${donde}: ${Object.values(g.errores).join(" · ")}`); continue; }
    hechas++;
    if (r.fijadas > 0 && r.precio) {
      const fj = await agregarFijacion(g.id, { fecha: v.fecha || v.desde, toneladas: conComa(r.fijadas), precio: conComa(r.precio, 2), moneda: v.moneda, observaciones: "Importado de la planilla de contratos" }, usuarioId);
      if (!fj.ok) avisos.push(`${donde}: el contrato se cargó, pero no la fijación (${Object.values(fj.errores).join(" · ")})`);
    }
  }
  return { hechas, errores, avisos };
}
