// FB-232: contratos de venta de cereal.
// - Las entregas son los egresos de planta PROPIOS (titular: la propia empresa), también los «directo», no anulados.
//   FB-289: cada egreso se aplica a los contratos que se eligen, con sus toneladas (tabla aplicaciones_contrato): al
//   cargar el egreso con N° de contrato (y el del excedente) o después, a mano, desde «Egresos pendientes de aplicar».
//   Lo que no está aplicado queda PENDIENTE: ya no se aplica solo. (Antes, FB-250/251, se aplicaba solo: primero a lo
//   fijado de todos los contratos y después a lo a fijar; eso queda solo para el pase, que copia cómo estaba.)
// - Cantidad de cada entrega: los kg aplicados en destino; si todavía no están, los descargados; si no, los netos.
// - El precio se fija con fijaciones (antes o después de entregar, todo junto o por partes, en USD o en pesos).
//   Lo entregado se valoriza con lo fijado (en el orden de las fijaciones); lo entregado sin fijar, con la cotización
//   del cereal (pizarra o precio manual) como estimado.
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { Prisma } from "@/generated/prisma/client";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";
import { cargarTabla, granoDe, tipoPrecioManual, type TablaCotizaciones } from "../cotizaciones";

const d = (v: { toString(): string } | number | null | undefined) => new Decimal(v == null ? 0 : v.toString());
const r2 = (v: Decimal) => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
type Errores = Record<string, string>;

export const tnEgreso = (e: { kgAplicados: number | null; kgDescargados: number | null; kgNetos: number }) => new Decimal(e.kgAplicados ?? e.kgDescargados ?? e.kgNetos).div(1000);

export interface EntregaAsignada { egresoId: number; numero: number; fecha: Date; tn: Decimal; contratoId: number | null }

/** Reparte las entregas propias entre los contratos (del más viejo al más nuevo), por cereal. */
/** FB-259: toneladas que cuentan del contrato (lo pactado menos el saldo cancelado). */
const efectivas = (c: { toneladas: { toString(): string }; toneladasCanceladas?: { toString(): string } | null }) => Decimal.max(d(c.toneladas).sub(d(c.toneladasCanceladas ?? 0)), 0);

/** N° de contrato comparable: sin espacios, guiones ni ceros adelante («0901-505215» = «901505215»). */
const normNro = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^0+/, "");

/**
 * FB-289: entregas de cada contrato y aplicación de cada egreso, según las aplicaciones cargadas (en el orden en que se
 * cargaron). Cada aplicación toma como mucho lo que queda del egreso (sus t: aplicados → descargados → netos) y lo que
 * le queda al contrato (lo pactado menos lo cancelado). Lo que no se aplicó queda pendiente (contratoId null).
 */
export async function asignarEntregas(productoId?: number) {
  const [contratos, egresos] = await Promise.all([
    prisma.contratoCereal.findMany({ where: { anulado: false, ...(productoId ? { productoId } : {}) }, select: { id: true, toneladas: true, toneladasCanceladas: true } }),
    prisma.egresoPlanta.findMany({
      where: { anulado: false, titular: { interno: true }, ...(productoId ? { productoId } : {}) }, orderBy: [{ fecha: "asc" }, { numero: "asc" }],
      select: { id: true, numero: true, fecha: true, kgNetos: true, kgDescargados: true, kgAplicados: true, aplicaciones: { orderBy: { id: "asc" }, select: { contratoId: true, toneladas: true } } },
    }),
  ]);
  const lugar = new Map(contratos.map((c) => [c.id, efectivas(c)]));
  const porContrato = new Map<number, EntregaAsignada[]>(contratos.map((c) => [c.id, []]));
  const porEgreso = new Map<number, EntregaAsignada[]>();
  for (const e of egresos) {
    let resto = tnEgreso(e);
    const partes: EntregaAsignada[] = [];
    for (const ap of e.aplicaciones) {
      const queda = lugar.get(ap.contratoId);
      if (queda === undefined) continue; // contrato anulado (o de otro filtro)
      const toma = Decimal.min(resto, d(ap.toneladas), queda);
      if (toma.lte(0)) continue;
      const prev = partes.find((x) => x.contratoId === ap.contratoId);
      if (prev) prev.tn = prev.tn.add(toma);
      else { const x = { egresoId: e.id, numero: e.numero, fecha: e.fecha, tn: toma, contratoId: ap.contratoId }; partes.push(x); porContrato.get(ap.contratoId)!.push(x); }
      lugar.set(ap.contratoId, queda.sub(toma));
      resto = resto.sub(toma);
    }
    if (resto.gt(0)) partes.push({ egresoId: e.id, numero: e.numero, fecha: e.fecha, tn: resto, contratoId: null });
    porEgreso.set(e.id, partes);
  }
  for (const l of porContrato.values()) l.sort((a, b) => a.fecha.getTime() - b.fecha.getTime() || a.numero - b.numero);
  return { porContrato, porEgreso };
}

/** FB-289: cómo se aplicaban solos los egresos antes (FB-250/251/256); solo para el pase a las aplicaciones a mano. */
async function asignarEntregasAntes(productoId?: number) {
  const [contratos, egresos] = await Promise.all([
    prisma.contratoCereal.findMany({ where: { anulado: false, ...(productoId ? { productoId } : {}) }, orderBy: [{ fecha: "asc" }, { id: "asc" }], select: { id: true, numero: true, productoId: true, toneladas: true, toneladasCanceladas: true, fijaciones: { select: { toneladas: true } } } }),
    prisma.egresoPlanta.findMany({ where: { anulado: false, titular: { interno: true }, ...(productoId ? { productoId } : {}) }, orderBy: [{ fecha: "asc" }, { numero: "asc" }], select: { id: true, numero: true, fecha: true, productoId: true, contrato: true, contratoExcedente: true, kgNetos: true, kgDescargados: true, kgAplicados: true } }),
  ]);
  const porContrato = new Map<number, EntregaAsignada[]>(contratos.map((c) => [c.id, []]));
  const porEgreso = new Map<number, EntregaAsignada[]>();
  const productos = [...new Set([...contratos.map((c) => c.productoId), ...egresos.map((e) => e.productoId)])];
  for (const p of productos) {
    // Lugar de cada contrato: lo fijado y lo que está a fijar
    const cs = contratos.filter((c) => c.productoId === p).map((c) => {
      const fijado = Decimal.min(efectivas(c), c.fijaciones.reduce((a, f) => a.add(d(f.toneladas)), new Decimal(0)));
      return { id: c.id, nro: normNro(c.numero), fijado: { falta: fijado }, aFijar: { falta: efectivas(c).sub(fijado) } };
    });
    const tomar = (e: (typeof egresos)[number], partes: EntregaAsignada[], resto: Decimal, cId: number, lugar: { falta: Decimal }) => {
      const toma = Decimal.min(resto, lugar.falta);
      if (toma.lte(0)) return resto;
      // Un mismo egreso que cae en lo fijado y en lo a fijar del mismo contrato queda en una sola parte
      const prev = partes.find((x) => x.contratoId === cId);
      if (prev) prev.tn = prev.tn.add(toma);
      else { const a = { egresoId: e.id, numero: e.numero, fecha: e.fecha, tn: toma, contratoId: cId }; partes.push(a); porContrato.get(cId)!.push(a); }
      lugar.falta = lugar.falta.sub(toma);
      return resto.sub(toma);
    };
    const delCereal = egresos.filter((x) => x.productoId === p);
    const restos = new Map<number, Decimal>(delCereal.map((e) => [e.id, tnEgreso(e)]));
    for (const e of delCereal) porEgreso.set(e.id, []);
    // FB-251: 1) el egreso que tiene cargado el N° de contrato va a ese contrato (primero a lo fijado, después a lo a fijar)
    //    FB-256: si se pasa, lo que sobra va al contrato elegido para el excedente
    const buscar = (n: string | null) => (n ? cs.find((x) => x.nro && x.nro === normNro(n)) : undefined);
    for (const e of delCereal) {
      let resto = restos.get(e.id)!;
      for (const c of [buscar(e.contrato), buscar(e.contratoExcedente)]) {
        if (!c || resto.lte(0)) continue;
        resto = tomar(e, porEgreso.get(e.id)!, resto, c.id, c.fijado);
        resto = tomar(e, porEgreso.get(e.id)!, resto, c.id, c.aFijar);
      }
      restos.set(e.id, resto);
    }
    // FB-250 (solo para el pase de FB-289): 2) el resto se aplicaba solo, por fecha: primero lo FIJADO de todos los
    // contratos (del más viejo al más nuevo); cuando no quedaba nada fijado, lo a fijar desde el primero con saldo.
    // FB-289: ahora el resto queda pendiente de aplicar (contratoId null).
    const cola = [...cs.map((c) => ({ id: c.id, lugar: c.fijado })), ...cs.map((c) => ({ id: c.id, lugar: c.aFijar }))];
    for (const e of delCereal) {
      let resto = restos.get(e.id)!;
      const partes = porEgreso.get(e.id)!;
      for (const c of cola) { if (resto.lte(0)) break; resto = tomar(e, partes, resto, c.id, c.lugar); }
      if (resto.gt(0)) partes.push({ egresoId: e.id, numero: e.numero, fecha: e.fecha, tn: resto, contratoId: null });
    }
  }
  // Las entregas de cada contrato, por fecha
  for (const l of porContrato.values()) l.sort((a, b) => a.fecha.getTime() - b.fecha.getTime() || a.numero - b.numero);
  return { porContrato, porEgreso };
}

/** Precio de referencia por tonelada (pizarra del grano o precio manual del cereal) a una fecha. */
function cotizacionCereal(tabla: TablaCotizaciones, producto: { id: number; nombre: string }, fecha: Date): Decimal | null {
  const g = granoDe(producto.nombre);
  return tabla.al(g ?? tipoPrecioManual(producto.id), fecha)?.valor ?? null;
}

export interface ResumenContrato {
  id: number; numero: string; fecha: Date; comprador: string; cereal: string; razonSocial: string | null;
  pactado: Decimal; entregado: Decimal; saldo: Decimal; fijado: Decimal; sinFijar: Decimal;
  /** Precio promedio de lo fijado, en dólares y en pesos (cada fijación con el dólar de su fecha). */
  precioUsd: Decimal | null; precioArs: Decimal | null;
  /** Valor de lo entregado: lo fijado a su precio y lo sin fijar a la cotización de hoy (estimado). */
  valorEntregadoArs: Decimal; valorEstimadoArs: Decimal; faltaCotizacion: boolean;
  entregaHasta: Date | null; estado: "VIGENTE" | "CUMPLIDO" | "VENCIDO" | "ANULADO" | "SALDO_CANCELADO"; entregas: EntregaAsignada[];
  /** FB-259: lo pactado originalmente y el saldo cancelado (pactado ya descuenta lo cancelado) */
  pactadoOriginal: Decimal; cancelado: Decimal; fechaCancelacion: Date | null; motivoCancelacion: string | null;
  /** FB-252: a qué fijación (precio) se aplicó cada entrega, en orden: la primera entrega a la primera fijación y así */
  aplicacion: { egresoId: number; indice: number; partes: { tn: Decimal; fijacionId: number | null; precio: Decimal | null; moneda: string | null; importe: Decimal | null }[] }[];
  /** FB-252: de cada fijación, cuánto ya se entregó y cuánto falta */
  porFijacion: Map<number, { entregado: Decimal; falta: Decimal }>;
}

export async function resumenContratos(filtro: { productoId?: number; id?: number; incluirAnulados?: boolean } = {}, hoy = new Date()): Promise<ResumenContrato[]> {
  const [contratos, asig, tabla] = await Promise.all([
    prisma.contratoCereal.findMany({
      where: { ...(filtro.id ? { id: filtro.id } : {}), ...(filtro.productoId ? { productoId: filtro.productoId } : {}), ...(filtro.incluirAnulados || filtro.id ? {} : { anulado: false }) },
      include: { comprador: { select: { razonSocial: true } }, producto: { select: { id: true, nombre: true } }, razonSocial: { select: { nombre: true } }, fijaciones: { orderBy: [{ fecha: "asc" }, { id: "asc" }] } },
      orderBy: [{ fecha: "asc" }, { id: "asc" }],
    }),
    asignarEntregas(filtro.productoId),
    cargarTabla(),
  ]);
  return contratos.map((c) => {
    const entregas = asig.porContrato.get(c.id) ?? [];
    const pactado = efectivas(c);
    const entregado = entregas.reduce((a, x) => a.add(x.tn), new Decimal(0));
    // Cada fijación en pesos y en dólares (con el dólar de su fecha)
    const fijs = c.fijaciones.map((f) => {
      const dolar = tabla.al("DOLAR", f.fecha)?.valor ?? null;
      const ars = f.moneda === "ARS" ? d(f.precio) : dolar ? d(f.precio).mul(dolar) : null;
      const usd = f.moneda === "USD" ? d(f.precio) : dolar ? d(f.precio).div(dolar) : null;
      return { id: f.id, tn: d(f.toneladas), ars, usd, precio: d(f.precio), moneda: f.moneda };
    });
    const fijado = fijs.reduce((a, f) => a.add(f.tn), new Decimal(0));
    const prom = (k: "ars" | "usd") => (fijado.gt(0) && fijs.every((f) => f[k]) ? fijs.reduce((a, f) => a.add(f[k]!.mul(f.tn)), new Decimal(0)).div(fijado) : null);
    // Lo entregado, con lo fijado en orden; lo que excede lo fijado, a la cotización de hoy
    let resto = entregado, valor = new Decimal(0);
    for (const f of fijs) { if (resto.lte(0)) break; const t = Decimal.min(resto, f.tn); if (f.ars) valor = valor.add(t.mul(f.ars)); resto = resto.sub(t); }
    const cot = resto.gt(0) ? cotizacionCereal(tabla, c.producto, hoy) : null;
    const estimado = resto.gt(0) && cot ? resto.mul(cot) : new Decimal(0);
    // FB-252: cada entrega (en orden) a la fijación que le toca; cuando una fijación se completa, sigue la siguiente
    const cupo = fijs.map((f) => ({ ...f, queda: f.tn }));
    let k = 0;
    const aplicacion = entregas.map((x, indice) => {
      let r = x.tn;
      const partes: ResumenContrato["aplicacion"][number]["partes"] = [];
      while (r.gt(0) && k < cupo.length) {
        const f = cupo[k];
        const t = Decimal.min(r, f.queda);
        if (t.gt(0)) { partes.push({ tn: t, fijacionId: f.id, precio: f.precio, moneda: f.moneda, importe: r2(t.mul(f.precio)) }); f.queda = f.queda.sub(t); r = r.sub(t); }
        if (f.queda.lte(0)) k++;
      }
      if (r.gt(0)) partes.push({ tn: r, fijacionId: null, precio: null, moneda: null, importe: null });
      return { egresoId: x.egresoId, indice, partes };
    });
    const porFijacion = new Map(cupo.map((f) => [f.id, { entregado: f.tn.sub(f.queda), falta: f.queda }]));
    const saldo = Decimal.max(pactado.sub(entregado), 0);
    const cancelado = d(c.toneladasCanceladas ?? 0);
    const estado = c.anulado ? "ANULADO" : cancelado.gt(0) ? "SALDO_CANCELADO" : saldo.lte(0) ? "CUMPLIDO" : c.entregaHasta && c.entregaHasta.getTime() < hoy.getTime() ? "VENCIDO" : "VIGENTE";
    return {
      id: c.id, numero: c.numero, fecha: c.fecha, comprador: c.comprador.razonSocial, cereal: c.producto.nombre, razonSocial: c.razonSocial?.nombre ?? null,
      pactado, entregado, saldo, fijado, sinFijar: Decimal.max(pactado.sub(fijado), 0),
      precioUsd: prom("usd") && r2(prom("usd")!), precioArs: prom("ars") && r2(prom("ars")!),
      valorEntregadoArs: r2(valor), valorEstimadoArs: r2(estimado), faltaCotizacion: resto.gt(0) && !cot,
      entregaHasta: c.entregaHasta, estado, entregas, aplicacion, porFijacion,
      pactadoOriginal: d(c.toneladas), cancelado, fechaCancelacion: c.fechaCancelacion, motivoCancelacion: c.motivoCancelacion,
    };
  });
}

const fechaDe = (s: string | undefined, k: string, e: Errores, req = false) => {
  if (!s?.trim()) { if (req) e[k] = "Obligatoria"; return null; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) { e[k] = "Fecha inválida"; return null; }
  return new Date(`${s}T00:00:00Z`);
};
const numDe = (s: string | undefined, k: string, e: Errores, req = false) => {
  const t = (s ?? "").trim().replace(/\s/g, "");
  if (!t) { if (req) e[k] = "Obligatorio"; return null; }
  const x = Number(parsearNumero(t) ?? "NaN"); // FB-261: «250.000» son miles, como en el resto del sistema
  if (!Number.isFinite(x) || x <= 0) { e[k] = "Número inválido"; return null; }
  return new Decimal(x);
};
const txt = (s: string | undefined, max = 200) => (s?.trim() ? s.trim().slice(0, max) : null);

export interface EntradaContratoCereal { numero?: string; fecha?: string; compradorId?: string; productoId?: string; razonSocialId?: string; toneladas?: string; entregaDesde?: string; entregaHasta?: string; destino?: string; corredor?: string; observaciones?: string; /** FB-249: "SI" = a fijar; "NO" = precio fijo (precio y moneda) */ aFijar?: string; precio?: string; moneda?: string }

/** FB-249: la fijación que representa el precio fijo del contrato (una sola, por todas las toneladas). */
export const PRECIO_DEL_CONTRATO = "Precio fijo del contrato";

export async function guardarContratoCereal(x: EntradaContratoCereal, id: number | null, usuarioId: number): Promise<{ ok: true; id: number } | { ok: false; errores: Errores }> {
  const e: Errores = {};
  const numero = txt(x.numero, 60); if (!numero) e.numero = "Obligatorio";
  const fecha = fechaDe(x.fecha, "fecha", e, true);
  const compradorId = /^\d+$/.test(x.compradorId ?? "") ? Number(x.compradorId) : (e.compradorId = "Elegí el comprador", null);
  const productoId = /^\d+$/.test(x.productoId ?? "") ? Number(x.productoId) : (e.productoId = "Elegí el cereal", null);
  const razonSocialId = /^\d+$/.test(x.razonSocialId ?? "") ? Number(x.razonSocialId) : null;
  const toneladas = numDe(x.toneladas, "toneladas", e, true);
  const entregaDesde = fechaDe(x.entregaDesde, "entregaDesde", e), entregaHasta = fechaDe(x.entregaHasta, "entregaHasta", e);
  if (entregaDesde && entregaHasta && entregaHasta < entregaDesde) e.entregaHasta = "Debe ser posterior al inicio";
  // FB-249: ¿el precio es a fijar? Si no, el precio va en el contrato
  if (x.aFijar !== "SI" && x.aFijar !== "NO") e.aFijar = "Elegí si el precio es a fijar";
  const precioFijo = x.aFijar === "NO";
  const precio = precioFijo ? numDe(x.precio, "precio", e, true) : null;
  const moneda = x.moneda === "ARS" ? "ARS" : "USD";
  if (Object.keys(e).length) return { ok: false, errores: e };
  return prisma.$transaction(async (tx): Promise<{ ok: true; id: number } | { ok: false; errores: Errores }> => {
    const actual = id ? await tx.contratoCereal.findUnique({ where: { id }, include: { fijaciones: true } }) : null;
    if (id && !actual) return { ok: false as const, errores: { _: "Contrato inexistente" } };
    if (actual?.anulado) return { ok: false as const, errores: { _: "El contrato está anulado" } };
    if (!(await tx.cliente.findUnique({ where: { id: compradorId! } }))) return { ok: false as const, errores: { compradorId: "Comprador inválido" } };
    if (!(await tx.productoCarga.findUnique({ where: { id: productoId! } }))) return { ok: false as const, errores: { productoId: "Cereal inválido" } };
    const fijado = (actual?.fijaciones ?? []).reduce((a, f) => a.add(d(f.toneladas)), new Decimal(0));
    // Con precio fijo, las fijaciones se reemplazan por una sola (todas las toneladas al precio del contrato)
    if (!precioFijo && fijado.gt(toneladas!)) return { ok: false as const, errores: { toneladas: `Ya hay ${fijado.toString()} t fijadas: no puede ser menos` } };
    const data = { precioFijo, numero: numero!, fecha: fecha!, compradorId: compradorId!, productoId: productoId!, razonSocialId, toneladas: toneladas!.toString(), entregaDesde, entregaHasta, destino: txt(x.destino), corredor: txt(x.corredor, 120), observaciones: txt(x.observaciones, 1000), usuarioId };
    const g = actual ? await tx.contratoCereal.update({ where: { id: actual.id }, data }) : await tx.contratoCereal.create({ data });
    if (precioFijo) {
      await tx.fijacionContrato.deleteMany({ where: { contratoId: g.id } });
      await tx.fijacionContrato.create({ data: { contratoId: g.id, fecha: fecha!, toneladas: toneladas!.toString(), precio: precio!.toString(), moneda, observaciones: PRECIO_DEL_CONTRATO, usuarioId } });
    } else if (actual?.precioFijo) {
      // Pasó a «a fijar»: se saca el precio que venía del contrato (las fijaciones se cargan en la ficha)
      await tx.fijacionContrato.deleteMany({ where: { contratoId: g.id, observaciones: PRECIO_DEL_CONTRATO } });
    }
    await auditar({ usuarioId, operacion: actual ? "EDITAR" : "CREAR", modulo: "planta", registroId: g.id, antes: actual, despues: { contratoCereal: g } }, tx);
    return { ok: true as const, id: g.id };
  });
}

export async function anularContratoCereal(id: number, motivo: string, usuarioId: number) {
  if (!motivo.trim()) return { ok: false as const, error: "Escribí el motivo" };
  const c = await prisma.contratoCereal.findUnique({ where: { id } });
  if (!c || c.anulado) return { ok: false as const, error: "Contrato inexistente o ya anulado" };
  const g = await prisma.contratoCereal.update({ where: { id }, data: { anulado: true, motivoAnulacion: motivo.trim().slice(0, 500) } });
  await auditar({ usuarioId, operacion: "ANULAR", modulo: "planta", registroId: id, antes: c, despues: g });
  return { ok: true as const };
}

export async function agregarFijacion(contratoId: number, x: { fecha?: string; toneladas?: string; precio?: string; moneda?: string; observaciones?: string }, usuarioId: number): Promise<{ ok: true } | { ok: false; errores: Errores }> {
  const e: Errores = {};
  const fecha = fechaDe(x.fecha, "fecha", e, true);
  const toneladas = numDe(x.toneladas, "toneladas", e, true), precio = numDe(x.precio, "precio", e, true);
  const moneda = x.moneda === "ARS" ? "ARS" : "USD";
  if (Object.keys(e).length) return { ok: false, errores: e };
  return prisma.$transaction(async (tx): Promise<{ ok: true } | { ok: false; errores: Errores }> => {
    const c = await tx.contratoCereal.findUnique({ where: { id: contratoId }, include: { fijaciones: true } });
    if (!c || c.anulado) return { ok: false as const, errores: { _: "Contrato inexistente o anulado" } };
    if (c.precioFijo) return { ok: false as const, errores: { _: "El contrato tiene precio fijo: se cambia editando el contrato" } };
    const ya = c.fijaciones.reduce((a, f) => a.add(d(f.toneladas)), new Decimal(0));
    if (ya.add(toneladas!).gt(efectivas(c))) return { ok: false as const, errores: { toneladas: `Quedan ${efectivas(c).sub(ya).toString()} t sin fijar` } };
    const f = await tx.fijacionContrato.create({ data: { contratoId, fecha: fecha!, toneladas: toneladas!.toString(), precio: precio!.toString(), moneda, observaciones: txt(x.observaciones, 500), usuarioId } });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "planta", registroId: contratoId, despues: { fijacion: f } }, tx);
    return { ok: true as const };
  });
}

export async function quitarFijacion(id: number, usuarioId: number) {
  const f = await prisma.fijacionContrato.findUnique({ where: { id }, include: { contrato: { select: { precioFijo: true } } } });
  if (!f || f.contrato.precioFijo) return f?.contratoId ?? null; // FB-249: el precio fijo se cambia editando el contrato
  await prisma.fijacionContrato.delete({ where: { id } });
  await auditar({ usuarioId, operacion: "ELIMINAR", modulo: "planta", registroId: f.contratoId, antes: { fijacion: f } });
  return f.contratoId;
}

export async function opcionesContrato() {
  const [cereales, compradores, razones] = await Promise.all([
    prisma.productoCarga.findMany({ where: { activo: true, esCereal: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    prisma.cliente.findMany({ where: { activo: true, interno: false }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.razonSocial.findMany({ where: { activo: true }, orderBy: [{ predeterminada: "desc" }, { nombre: "asc" }], select: { id: true, nombre: true, predeterminada: true } }),
  ]);
  return {
    cereales: cereales.map((c) => ({ valor: String(c.id), etiqueta: c.nombre })),
    compradores: compradores.map((c) => ({ valor: String(c.id), etiqueta: c.razonSocial })),
    razones: razones.map((r) => ({ valor: String(r.id), etiqueta: r.nombre, predeterminada: r.predeterminada })),
  };
}
export type OpcionesContrato = Awaited<ReturnType<typeof opcionesContrato>>;

/**
 * FB-232 (etapa 2): valoriza la cosecha propia con los contratos de venta. Por cereal, las cosechas (por fecha) van
 * llenando los contratos del más viejo al más nuevo: cada tonelada toma el precio del contrato (lo fijado, en el orden de
 * las fijaciones; en dólares, con el dólar del día de la fijación) y lo que el contrato todavía no fijó, o lo que no
 * entra en ningún contrato, se valoriza con la cotización del cereal del día de la cosecha (pizarra o precio manual).
 * Las cosechas con precio cargado a mano no se tocan (ni ocupan lugar en los contratos). Devuelve cuántas cambió.
 */
/** Parte de una cosecha: de qué contrato sale y a qué precio por tonelada en pesos (null = sin precio). */
export interface ParteCosecha {
  contratoId: number | null; numero: string | null; tn: Decimal; precio: Decimal | null; fijo: boolean;
  /** FB-280: de dónde sale el precio: lo liquidado por el comprador o lo entregado (egresos) valorizado con las fijaciones.
   * FB-291: PONDERADO = entregado sin liquidar y sin precio (pendiente de aplicar, o aplicado a fijar): precio promedio
   * ponderado de los contratos del cereal. */
  origen?: "LIQUIDACION" | "ENTREGA" | "PONDERADO";
  /** FB-396: parte que sale de egresos APLICADOS al contrato: sus t aplicadas (las del comprador; tn son las netas de planta). */
  aplicado?: boolean; tnAplicadas?: Decimal;
  /** FB-397: parte que sale de egresos entregados todavía sin liquidar (sin contrato): va al precio ponderado. */
  pendienteLiquidar?: boolean;
}
export interface AsignacionCosecha { productoId: number | null; producto: string | null; cot: Decimal | null; cotFecha: Date | null; partes: ParteCosecha[] }

/**
 * FB-232/250: reparte las cosechas (de la más vieja a la más nueva) entre los contratos del cereal: primero lo fijado de
 * todos los contratos, después lo a fijar (a la cotización del día de la cosecha) y lo que sobra, sin contrato (también
 * a cotización). Las cosechas con precio cargado a mano no entran. FB-262: lo usan la valorización y el estado de
 * resultados agrícola (así los dos ven el mismo reparto).
 */
export async function asignacionCosechas() {
  const [cosechas, contratos, productos, tabla] = await Promise.all([
    prisma.cosecha.findMany({
      where: { activo: true, siembra: { activo: true }, OR: [{ precioTn: null }, { precioOrigen: { not: null } }] },
      select: { id: true, fecha: true, toneladas: true, precioTn: true, ingreso: true, precioOrigen: true, precioDetalle: true, ingresoPlanta: { select: { productoId: true } }, siembra: { select: { cultivo: { select: { nombre: true, productoCargaId: true } } } } },
      orderBy: [{ fecha: "asc" }, { id: "asc" }],
    }),
    prisma.contratoCereal.findMany({ where: { anulado: false }, include: { fijaciones: { orderBy: [{ fecha: "asc" }, { id: "asc" }] } }, orderBy: [{ fecha: "asc" }, { id: "asc" }] }),
    prisma.productoCarga.findMany({ select: { id: true, nombre: true, esCereal: true } }),
    cargarTabla(),
  ]);
  const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
  const productoDe = (c: (typeof cosechas)[number]) =>
    c.ingresoPlanta?.productoId ?? c.siembra.cultivo.productoCargaId ?? productos.find((p) => p.esCereal && norm(c.siembra.cultivo.nombre).startsWith(norm(p.nombre)))?.id ?? null;
  const prodPorId = new Map(productos.map((p) => [p.id, p]));
  // Tramos de cada contrato: toneladas con precio fijado (en $) y el resto «a fijar» (null: va a cotización)
  const tramos = new Map<number, { id: number; numero: string; tramos: { tn: Decimal; ars: Decimal | null; fijo: boolean }[] }[]>();
  for (const k of contratos) {
    const ts: { tn: Decimal; ars: Decimal | null; fijo: boolean }[] = [];
    let fijado = new Decimal(0);
    for (const f of k.fijaciones) {
      const dolar = tabla.al("DOLAR", f.fecha)?.valor ?? tabla.ultima("DOLAR")?.valor ?? null;
      // Con saldo cancelado, lo fijado no puede pasar lo que cuenta del contrato
      const tnF = Decimal.min(d(f.toneladas), Decimal.max(efectivas(k).sub(fijado), 0));
      if (tnF.lte(0)) continue;
      ts.push({ tn: tnF, ars: f.moneda === "ARS" ? d(f.precio) : dolar ? d(f.precio).mul(dolar) : null, fijo: true });
      fijado = fijado.add(tnF);
    }
    if (efectivas(k).gt(fijado)) ts.push({ tn: efectivas(k).sub(fijado), ars: null, fijo: false });
    const l = tramos.get(k.productoId) ?? [];
    l.push({ id: k.id, numero: k.numero, tramos: ts });
    tramos.set(k.productoId, l);
  }
  // FB-291: precio promedio ponderado de los contratos de cada cereal (lo fijado, en $, pesado por las t fijadas)
  const ponderado = new Map<number, Decimal>();
  for (const [pid, ks] of tramos) {
    const fijos = ks.flatMap((k) => k.tramos.filter((t) => t.fijo && t.ars));
    const tnF = fijos.reduce((a, t) => a.add(t.tn), new Decimal(0));
    if (tnF.gt(0)) ponderado.set(pid, fijos.reduce((a, t) => a.add(t.tn.mul(t.ars!)), new Decimal(0)).div(tnF));
  }
  const porCosecha = new Map<number, AsignacionCosecha>();
  for (const c of cosechas) {
    const pid = productoDe(c);
    const prod = pid ? prodPorId.get(pid) : undefined;
    const tipo = prod ? (granoDe(prod.nombre) ?? tipoPrecioManual(prod.id)) : null;
    const delDia = tipo ? tabla.al(tipo, c.fecha) : null;
    const ult = tipo && !delDia ? tabla.ultima(tipo) : null;
    const cot = delDia?.valor ?? ult?.valor ?? null;
    let resto = d(c.toneladas);
    const partes: ParteCosecha[] = [];
    const ks = (pid ? tramos.get(pid) : undefined) ?? [];
    const orden = [...ks.flatMap((k) => k.tramos.filter((t) => t.fijo).map((t) => ({ k, t }))), ...ks.flatMap((k) => k.tramos.filter((t) => !t.fijo).map((t) => ({ k, t })))];
    for (const { k, t } of orden) {
      if (resto.lte(0)) break;
      const toma = Decimal.min(resto, t.tn);
      if (toma.lte(0)) continue;
      partes.push({ contratoId: k.id, numero: k.numero, tn: toma, precio: t.ars ?? cot, fijo: t.fijo });
      t.tn = t.tn.sub(toma); resto = resto.sub(toma);
    }
    if (resto.gt(0)) partes.push({ contratoId: null, numero: null, tn: resto, precio: cot, fijo: false });
    porCosecha.set(c.id, { productoId: pid, producto: prod?.nombre ?? null, cot, cotFecha: delDia?.fecha ?? ult?.fecha ?? null, partes });
  }
  // FB-280: el precio real de cada contrato: primero lo LIQUIDADO (toneladas y precio de las liquidaciones del comprador);
  // si no hay liquidación, lo ENTREGADO (egresos aplicados al contrato) valorizado con sus fijaciones. Lo que queda de la
  // cosecha en el contrato sigue con lo fijado o, a fijar, con la cotización del día de la cosecha.
  // El ingreso son los kg APLICADOS por el comprador × el precio. La cosecha está en t que salieron de la planta (kg con
  // merma = kg netos del egreso): la cola consume esas t netas, con el precio por t aplicada ajustado por aplicados / netos,
  // así lo entregado vale exactamente lo aplicado × precio (la diferencia de kilos no suma ingreso).
  const [liqs, resumen, asig] = await Promise.all([
    prisma.liquidacionContrato.findMany({ where: { anulada: false, toneladas: { gt: 0 }, importeBruto: { not: null } }, select: { contratoId: true, toneladas: true, importeBruto: true } }),
    resumenContratos(),
    asignarEntregas(),
  ]);
  const egs = await prisma.egresoPlanta.findMany({ where: { id: { in: [...asig.porEgreso.keys()] } }, select: { id: true, productoId: true, kgNetos: true, kgDescargados: true, kgAplicados: true } });
  const factor = new Map(egs.map((e) => [e.id, tnEgreso(e).gt(0) ? new Decimal(e.kgNetos).div(1000).div(tnEgreso(e)) : new Decimal(1)]));
  type Cola = { tn: Decimal; precio: Decimal; origen: "LIQUIDACION" | "ENTREGA" | "PONDERADO"; r: Decimal }[];
  const colas = new Map<number, Cola>();
  for (const k of contratos) {
    const ls = liqs.filter((l) => l.contratoId === k.id);
    const liqTn = ls.reduce((a, l) => a.add(d(l.toneladas)), new Decimal(0)), liqArs = ls.reduce((a, l) => a.add(d(l.importeBruto)), new Decimal(0));
    const r = resumen.find((x) => x.id === k.id);
    const entregas = asig.porContrato.get(k.id) ?? [];
    const aplicado = entregas.reduce((a, x) => a.add(x.tn), new Decimal(0));
    const netos = entregas.reduce((a, x) => a.add(x.tn.mul(factor.get(x.egresoId) ?? 1)), new Decimal(0));
    const aNetos = (tn: Decimal) => (aplicado.gt(0) ? tn.mul(netos).div(aplicado) : tn); // de t aplicadas a t netas de planta
    const porNeta = (precio: Decimal) => (aplicado.gt(0) && netos.gt(0) ? precio.mul(aplicado).div(netos) : precio); // precio por t neta
    const conPrecio = r ? Decimal.min(r.entregado, r.fijado) : new Decimal(0);
    const ratio = aplicado.gt(0) && netos.gt(0) ? aplicado.div(netos) : new Decimal(1); // FB-396: t aplicadas por t neta
    const cola: Cola = [];
    // Precio por t liquidada (o entregada) aplicado a las t netas que salieron de la planta
    if (liqTn.gt(0)) cola.push({ tn: aNetos(Decimal.min(liqTn, aplicado.gt(0) ? aplicado : liqTn)), precio: porNeta(liqArs.div(liqTn)), origen: "LIQUIDACION", r: ratio });
    if (r && conPrecio.gt(liqTn) && r.valorEntregadoArs.gt(0)) cola.push({ tn: aNetos(conPrecio.sub(liqTn)), precio: porNeta(r.valorEntregadoArs.div(conPrecio)), origen: "ENTREGA", r: ratio });
    // FB-291: lo aplicado que no está liquidado ni tiene precio en el contrato (a fijar): al promedio ponderado del cereal
    const sinPrecio = aplicado.sub(Decimal.max(liqTn, conPrecio));
    const pond = ponderado.get(k.productoId);
    if (sinPrecio.gt(0) && pond) cola.push({ tn: aNetos(sinPrecio), precio: porNeta(pond), origen: "PONDERADO", r: ratio });
    if (cola.length) colas.set(k.id, cola);
  }
  // FB-291: lo entregado pendiente de aplicar a un contrato (y sin liquidar), por cereal, en t netas de planta: va al
  // promedio ponderado de los contratos del cereal (lo cubre la parte de la cosecha que quedaba a cotización)
  const ponderadoNeto = new Map<number, Decimal>();
  const pendientesCereal = new Map<number, Decimal>(), aplicadasCereal = new Map<number, Decimal>();
  const prodEg = new Map(egs.map((e) => [e.id, e.productoId]));
  for (const [id, partes] of asig.porEgreso) for (const p of partes) if (p.contratoId === null) {
    const pid = prodEg.get(id);
    if (!pid || !ponderado.has(pid)) continue;
    pendientesCereal.set(pid, (pendientesCereal.get(pid) ?? new Decimal(0)).add(p.tn.mul(factor.get(id) ?? 1)));
    aplicadasCereal.set(pid, (aplicadasCereal.get(pid) ?? new Decimal(0)).add(p.tn));
  }
  // Precio por t neta: así lo entregado vale lo aplicado (o descargado) × el promedio ponderado
  for (const [pid, netas] of pendientesCereal) if (netas.gt(0)) ponderadoNeto.set(pid, ponderado.get(pid)!.mul(aplicadasCereal.get(pid)!).div(netas));
  const ratioPend = new Map([...pendientesCereal].map(([pid, n]) => [pid, n.gt(0) ? aplicadasCereal.get(pid)!.div(n) : new Decimal(1)])); // FB-397
  for (const c of cosechas) {
    const a = porCosecha.get(c.id)!;
    const nuevas: ParteCosecha[] = [];
    for (const p of a.partes) {
      const cola = p.contratoId ? colas.get(p.contratoId) : undefined;
      if (!cola?.length) { nuevas.push(p); continue; }
      let resto = p.tn;
      while (resto.gt(0) && cola.length) {
        const q = cola[0], t = Decimal.min(resto, q.tn);
        nuevas.push({ ...p, tn: t, precio: q.precio, fijo: true, origen: q.origen, aplicado: true, tnAplicadas: t.mul(q.r) });
        q.tn = q.tn.sub(t); resto = resto.sub(t);
        if (q.tn.lte(0)) cola.shift();
      }
      if (resto.gt(0)) nuevas.push({ ...p, tn: resto });
    }
    // Lo que sigue a cotización (a fijar sin entregas o sin contrato), si hay entregas pendientes de aplicar del cereal
    const pid = a.productoId, pond = pid ? ponderadoNeto.get(pid) : undefined;
    let pend = pid ? pendientesCereal.get(pid) ?? new Decimal(0) : new Decimal(0);
    if (pond && pend.gt(0)) {
      // Primero lo que iba a cotización; FB-397: después lo de contratos todavía no entregado (los egresos se aplican al
      // liquidar, así que lo entregado sin liquidar también cubre la parte de la cosecha en un contrato con precio)
      let partes = nuevas;
      for (const pasada of [false, true]) {
        const conPond: ParteCosecha[] = [];
        for (const p of partes) {
          if (p.origen || p.fijo !== pasada || pend.lte(0)) { conPond.push(p); continue; }
          const t = Decimal.min(p.tn, pend);
          conPond.push({ ...p, tn: t, precio: pond, fijo: true, origen: "PONDERADO", pendienteLiquidar: true, tnAplicadas: t.mul(ratioPend.get(pid!) ?? 1) }); // FB-397: entregado pendiente de liquidar
          if (p.tn.gt(t)) conPond.push({ ...p, tn: p.tn.sub(t) });
          pend = pend.sub(t);
        }
        partes = conPond;
      }
      pendientesCereal.set(pid!, pend);
      a.partes = partes;
    } else a.partes = nuevas;
  }
  return { cosechas, porCosecha };
}

export async function valorizarCosechas(): Promise<{ cambiadas: number; sinCotizacion: number }> {
  const { cosechas, porCosecha } = await asignacionCosechas();
  const fmt = (v: Decimal) => v.toDecimalPlaces(2).toString().replace(".", ",");
  let cambiadas = 0, sinCotizacion = 0;
  for (const c of cosechas) {
    const a = porCosecha.get(c.id)!;
    const tnC = d(c.toneladas);
    let valor = new Decimal(0), sinPrecio = false;
    for (const p of a.partes) { if (p.precio) valor = valor.add(p.tn.mul(p.precio)); else sinPrecio = true; }
    const deContrato = a.partes.some((p) => p.contratoId !== null);
    const partes = a.partes.map((p) => (p.contratoId === null ? `${fmt(p.tn)} t sin contrato (cotización)` : `${fmt(p.tn)} t contrato ${p.numero}${p.origen === "LIQUIDACION" ? " (liquidado)" : p.origen === "ENTREGA" ? " (entregado)" : p.origen === "PONDERADO" ? " (entregado sin liquidar: promedio ponderado)" : p.fijo ? "" : " (a fijar, cotización)"}`));
    let datos: { precioTn: string | null; ingreso: string; precioOrigen: string | null; precioDetalle: string | null };
    const tnConPrecio = a.partes.filter((p) => p.precio).reduce((x, p) => x.add(p.tn), new Decimal(0));
    if (sinPrecio) sinCotizacion++;
    if (tnC.lte(0) || tnConPrecio.lte(0)) {
      datos = { precioTn: null, ingreso: "0", precioOrigen: null, precioDetalle: tnC.gt(0) ? `Falta la cotización de ${a.producto ?? "este cereal"} para valorizarla` : null };
    } else if (sinPrecio) {
      // FB-281: se valoriza lo que tiene precio (liquidado, entregado, fijado); lo que no, queda sin valor y se avisa
      const falta = tnC.sub(tnConPrecio);
      datos = { precioTn: r2(valor.div(tnConPrecio)).toString(), ingreso: r2(valor).toString(), precioOrigen: deContrato ? "CONTRATO" : "COTIZACION", precioDetalle: `${partes.filter((_, i) => a.partes[i].precio).join(" + ")} · ${fmt(falta)} t sin precio (falta la cotización de ${a.producto ?? "este cereal"})` };
    } else {
      const precio = r2(valor.div(tnC));
      datos = { precioTn: precio.toString(), ingreso: r2(tnC.mul(precio)).toString(), precioOrigen: deContrato ? "CONTRATO" : "COTIZACION", precioDetalle: partes.join(" + ") };
    }
    const igual = (c.precioTn?.toString() ?? null) === datos.precioTn && c.ingreso.toString() === datos.ingreso && c.precioOrigen === datos.precioOrigen && c.precioDetalle === datos.precioDetalle;
    if (!igual) { await prisma.cosecha.update({ where: { id: c.id }, data: datos }); cambiadas++; }
  }
  return { cambiadas, sinCotizacion };
}

/** Vuelve a valorizar las cosechas sin frenar lo que se estaba haciendo si algo falla. */
export async function revalorizarCosechas() {
  try { return await valorizarCosechas(); } catch (e) { console.error("valorizarCosechas", e); return null; }
}

/**
 * FB-256: contratos pendientes de cumplir (con saldo), con lo que les falta, para elegir en el egreso. Si se está
 * editando un egreso, lo que ese egreso ya tenía aplicado vuelve a contar como saldo.
 */
export async function contratosPendientes(egresoId?: number | null) {
  const [res, asig, contratos] = await Promise.all([
    resumenContratos(),
    egresoId ? asignarEntregas() : Promise.resolve(null),
    prisma.contratoCereal.findMany({ where: { anulado: false }, select: { id: true, productoId: true, compradorId: true } }),
  ]);
  const propio = new Map<number, Decimal>();
  for (const p of (egresoId && asig?.porEgreso.get(egresoId)) || []) if (p.contratoId) propio.set(p.contratoId, (propio.get(p.contratoId) ?? new Decimal(0)).add(p.tn));
  const datos = new Map(contratos.map((c) => [c.id, c]));
  return res
    .map((c) => ({ c, saldo: c.saldo.add(propio.get(c.id) ?? 0) }))
    .filter((x) => x.saldo.gt(0) || propio.has(x.c.id))
    .map(({ c, saldo }) => ({ numero: c.numero, productoId: String(datos.get(c.id)!.productoId), compradorId: String(datos.get(c.id)!.compradorId), comprador: c.comprador, saldo: Number(saldo.toFixed(3)) }));
}

/** FB-259: cancela el saldo del contrato (lo que falta entregar ya no se espera). Se puede deshacer con reabrirSaldo. */
export async function cancelarSaldo(id: number, motivo: string, usuarioId: number) {
  if (!motivo.trim()) return { ok: false as const, error: "Escribí el motivo" };
  const [r] = await resumenContratos({ id });
  if (!r || r.estado === "ANULADO") return { ok: false as const, error: "Contrato inexistente o anulado" };
  if (r.cancelado.gt(0)) return { ok: false as const, error: "El saldo ya está cancelado" };
  if (r.saldo.lte(0)) return { ok: false as const, error: "El contrato no tiene saldo" };
  const antes = await prisma.contratoCereal.findUnique({ where: { id } });
  const g = await prisma.contratoCereal.update({ where: { id }, data: { toneladasCanceladas: r.saldo.toString(), fechaCancelacion: new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z"), motivoCancelacion: motivo.trim().slice(0, 500) } });
  await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: id, antes, despues: { saldoCancelado: g } });
  return { ok: true as const, toneladas: r.saldo };
}

export async function reabrirSaldo(id: number, usuarioId: number) {
  const antes = await prisma.contratoCereal.findUnique({ where: { id } });
  if (!antes?.toneladasCanceladas) return { ok: false as const, error: "El contrato no tiene saldo cancelado" };
  const g = await prisma.contratoCereal.update({ where: { id }, data: { toneladasCanceladas: null, fechaCancelacion: null, motivoCancelacion: null } });
  await auditar({ usuarioId, operacion: "EDITAR", modulo: "planta", registroId: id, antes, despues: { saldoReabierto: g } });
  return { ok: true as const };
}

// ───────── FB-261: liquidaciones del comprador (gastos que cobra) ─────────
export { CONCEPTOS_GASTO_COMPRADOR, nombreConceptoGasto } from "./serviciosCalculo";
import { CONCEPTOS_GASTO_COMPRADOR, nombreConceptoGasto } from "./serviciosCalculo";

/** Alta de una liquidación del comprador: fecha, N° y los gastos («gasto__SECADA», «moneda__SECADA», «detalle__SECADA»). */
/** `reemplaza` (FB-460): el id de una liquidación de este contrato que se modifica (se vuelve a calcular en el mismo registro). */
export async function guardarLiquidacion(contratoId: number, x: Record<string, string | undefined>, usuarioId: number, reemplaza?: number | null): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.fecha ?? "")) return { ok: false, error: "Elegí la fecha de la liquidación" };
  const c = await prisma.contratoCereal.findUnique({ where: { id: contratoId } });
  if (!c || c.anulado) return { ok: false, error: "Contrato inexistente o anulado" };
  const vieja = reemplaza ? await prisma.liquidacionContrato.findUnique({ where: { id: reemplaza }, include: { gastos: true, aplicaciones: true } }) : null;
  if (reemplaza && (!vieja || vieja.anulada || vieja.contratoId !== contratoId)) return { ok: false, error: "La liquidación que se modifica no existe o está anulada" };
  // FB-397: las CTG (egresos) que se liquidan, con las toneladas de cada una que van a este contrato («ctg__<egresoId>»)
  const ctgs: { egresoId: number; tn: Decimal }[] = [];
  for (const [k, v] of Object.entries(x)) {
    if (!k.startsWith("ctg__") || !v?.trim()) continue;
    const egresoId = Number(k.slice(5)), t = Number(parsearNumero(v.trim().replace(/\s/g, "")) ?? "NaN");
    if (!Number.isInteger(egresoId) || !Number.isFinite(t) || t < 0) return { ok: false, error: "Revisá las toneladas de las CTG elegidas" };
    if (t > 0) ctgs.push({ egresoId, tn: new Decimal(t).toDecimalPlaces(3, Decimal.ROUND_DOWN) });
  }
  let tnCtg = new Decimal(0);
  if (ctgs.length) {
    // FB-405: lo pendiente de cada CTG es lo que todavía no está liquidado (lo aplicado sin liquidar se reemplaza)
    const pend = new Map((await ctgPendientesLiquidar(c.productoId, null, vieja?.id)).map((p) => [p.id, p]));
    const egs = await prisma.egresoPlanta.findMany({ where: { id: { in: ctgs.map((q) => q.egresoId) } }, select: { id: true, numero: true, productoId: true, anulado: true, titular: { select: { interno: true } } } });
    for (const q of ctgs) {
      const e = egs.find((z) => z.id === q.egresoId);
      if (!e || e.anulado || !e.titular.interno || e.productoId !== c.productoId) return { ok: false, error: "Una de las CTG elegidas no es un egreso propio de este cereal" };
      const p = pend.get(e.id)?.pendiente ?? new Decimal(0);
      if (q.tn.gt(p.add(0.0005))) return { ok: false, error: `El egreso ${e.numero} tiene ${p.toDecimalPlaces(3).toString()} t pendientes de liquidar` };
      tnCtg = tnCtg.add(q.tn);
    }
    // Lo que le queda al contrato: lo pactado menos lo liquidado y lo aplicado sin liquidar de otras CTG
    const aps = await prisma.aplicacionContrato.findMany({ where: { contratoId: c.id }, select: { egresoId: true, toneladas: true, liquidacionId: true } });
    const elegidos = new Set(ctgs.map((q) => q.egresoId));
    const usado = aps.filter((a) => (vieja ? a.liquidacionId !== vieja.id : true) && (a.liquidacionId !== null || !elegidos.has(a.egresoId))).reduce((t, a) => t.add(d(a.toneladas)), new Decimal(0));
    const saldo = Decimal.max(efectivas(c).sub(usado), 0);
    if (tnCtg.gt(saldo.add(0.0005))) return { ok: false, error: `Las CTG elegidas suman ${tnCtg.toString()} t y al contrato le quedan ${saldo.toDecimalPlaces(3).toString()} t: aplicá solo una parte de la última` };
    if (!(x.toneladas ?? "").trim()) x = { ...x, toneladas: tnCtg.toString().replace(".", ",") };
  }
  const gastos: { concepto: string; importe: string; moneda: string; detalle: string | null }[] = [];
  for (const [k] of CONCEPTOS_GASTO_COMPRADOR) {
    const t = (x[`gasto__${k}`] ?? "").trim().replace(/\s/g, "");
    if (!t) continue;
    const v = Number(parsearNumero(t) ?? "NaN");
    if (!Number.isFinite(v) || v < 0) return { ok: false, error: `Revisá el importe de ${nombreConceptoGasto(k)}` };
    if (v > 0) gastos.push({ concepto: k, importe: new Decimal(v).toDecimalPlaces(2).toString(), moneda: x[`moneda__${k}`] === "USD" ? "USD" : "ARS", detalle: x[`detalle__${k}`]?.trim().slice(0, 200) || null });
  }
  // FB-280: lo que liquida por el cereal: toneladas × precio por t (US$ o $), con la cotización (la cargada o el dólar
  // divisa venta del día de la liquidación, o el último anterior)
  const nro = (k: string) => { const t = (x[k] ?? "").trim().replace(/\s/g, ""); if (!t) return null; const v = Number(parsearNumero(t) ?? "NaN"); return Number.isFinite(v) && v >= 0 ? new Decimal(v) : undefined; };
  const tn = nro("toneladas"), precio = nro("precioTn"), cotCargada = nro("cotizacion");
  // FB-424: como el papel del comprador: factor y flete por t (se restan al precio), IVA y deducciones (sellado, etc.)
  // FB-439: el factor es un % del precio (90 = se paga el 90 %: descuenta el 10 %) y el flete, pesos por t (como en el
  // papel). Se guarda el descuento por factor por t en la moneda del precio (factorTn) y el flete en pesos (fleteTn).
  // Sin «factorPct» vale el «factorTn» de antes (importe por t en la moneda del precio).
  const factorPct = nro("factorPct"), fleteTn = nro("fleteTn"), ivaPct = nro("ivaPct"), deducciones = nro("deducciones");
  let factorTn = nro("factorTn");
  if (factorPct === undefined || (factorPct && factorPct.gt(100))) return { ok: false, error: "Revisá el factor (%): 90 = se paga el 90 % del precio" };
  // FB-443: comisión del comprador (descuento comercial): el monto por t en la moneda del precio («comisionTn»), o un %
  // sobre un precio por t (vacío = el precio de la liquidación)
  const comisionTn = nro("comisionTn"), comisionPct = nro("comisionPct"), comisionBase = nro("comisionBase");
  if (comisionTn === undefined) return { ok: false, error: "Revisá la comisión por tonelada" };
  // FB-446: paritaria por t liquidada (en la moneda del precio)
  const paritariaTn = nro("paritariaTn");
  if (paritariaTn === undefined) return { ok: false, error: "Revisá la paritaria por tonelada" };
  if (comisionPct === undefined || (comisionPct && comisionPct.gt(50))) return { ok: false, error: "Revisá la comisión (%)" };
  if (comisionBase === undefined) return { ok: false, error: "Revisá el precio sobre el que se calcula la comisión" };
  if (factorTn === undefined || fleteTn === undefined) return { ok: false, error: "Revisá el factor y el flete por tonelada" };
  if (ivaPct === undefined || (ivaPct && ivaPct.gt(50))) return { ok: false, error: "Revisá el % de IVA" };
  if (deducciones === undefined) return { ok: false, error: "Revisá las deducciones" };
  // FB-463: varias deducciones, cada una con su concepto e importe («ded__<n>__concepto» / «ded__<n>__importe»)
  // FB-464: y si lleva IVA («ded__<n>__iva»: vacío = sin IVA, 10,5 o 21): se descuenta el importe + su IVA
  const dedItems: { concepto: string; importe: string; ivaPct?: string; iva?: string }[] = [];
  const nrosDed = [...new Set(Object.keys(x).filter((k) => /^ded__\d+__(concepto|importe)$/.test(k)).map((k) => Number(k.split("__")[1])))].sort((a, b) => a - b);
  for (const n of nrosDed) {
    const concepto = (x[`ded__${n}__concepto`] ?? "").trim().slice(0, 80), t = (x[`ded__${n}__importe`] ?? "").trim().replace(/\s/g, "");
    if (!t) { if (concepto) return { ok: false, error: `Falta el importe de la deducción «${concepto}»` }; continue; }
    const v = Number(parsearNumero(t) ?? "NaN");
    if (!Number.isFinite(v) || v < 0) return { ok: false, error: `Revisá el importe de la deducción${concepto ? ` «${concepto}»` : ""}` };
    const ivaTxt = (x[`ded__${n}__iva`] ?? "").trim().replace(",", ".");
    if (ivaTxt && !["0", "10.5", "21"].includes(ivaTxt)) return { ok: false, error: `Revisá el IVA de la deducción${concepto ? ` «${concepto}»` : ""}` };
    const imp = new Decimal(v).toDecimalPlaces(2), pctIva = ivaTxt && ivaTxt !== "0" ? new Decimal(ivaTxt) : null;
    if (v > 0) dedItems.push({ concepto: concepto || "Deducción", importe: imp.toString(), ...(pctIva ? { ivaPct: pctIva.toString(), iva: imp.mul(pctIva).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toString() } : {}) });
  }
  const deduccionesTotal = nrosDed.length ? (dedItems.length ? dedItems.reduce((a, z) => a.add(z.importe).add(z.iva ?? 0), new Decimal(0)) : null) : deducciones;
  // FB-459: ajuste por redondeo (± pesos), después de las deducciones
  const ajusteTxt = (x.ajusteRedondeo ?? "").trim().replace(/\s/g, "");
  const ajusteNum = ajusteTxt ? Number(parsearNumero(ajusteTxt.replace(/^[-−]/, "")) ?? "NaN") * (/^[-−]/.test(ajusteTxt) ? -1 : 1) : 0;
  if (!Number.isFinite(ajusteNum) || Math.abs(ajusteNum) >= 100000) return { ok: false, error: "Revisá el ajuste por redondeo (positivo suma, negativo resta)" };
  const ajusteRedondeo = new Decimal(ajusteNum).toDecimalPlaces(2);
  if (tn === undefined) return { ok: false, error: "Revisá las toneladas liquidadas" };
  if (precio === undefined) return { ok: false, error: "Revisá el precio por tonelada" };
  if (cotCargada === undefined) return { ok: false, error: "Revisá la cotización" };
  if ((tn && !precio) || (!tn && precio)) return { ok: false, error: "Cargá las toneladas liquidadas y el precio por tonelada" };
  let venta: Record<string, string | null> | null = null;
  const srvDesc: { servicioId: number; concepto: string; ctg: string | null; importe: string; moneda: string; ars: string }[] = [];
  if (tn && precio && tn.gt(0)) {
    const moneda = x.monedaPrecio === "ARS" ? "ARS" : "USD";
    // FB-425: sin cotización cargada, el dólar divisa comprador del día de la liquidación (o el último anterior; si no hay, el vendedor)
    // FB-440: el dólar del día anterior a la liquidación (o el último antes)
    const fl = new Date(new Date(`${x.fecha}T00:00:00Z`).getTime() - 86400000), tabla = await cargarTabla(["DOLAR_DIVISA_COMPRA", "DOLAR_DIVISA"]);
    const cot = cotCargada && cotCargada.gt(0) ? cotCargada : (tabla.al("DOLAR_DIVISA_COMPRA", fl) ?? tabla.al("DOLAR_DIVISA", fl))?.valor ?? null;
    if (moneda === "USD" && !cot) return { ok: false, error: "No hay dólar divisa cargado a la fecha de la liquidación: cargá la cotización" };
    // FB-443: primero la comisión (descuento comercial) y, sobre el precio que queda, el factor (como el papel)
    const descComercialTn = comisionTn && comisionTn.gt(0) ? comisionTn : comisionPct && comisionPct.gt(0) ? (comisionBase && comisionBase.gt(0) ? comisionBase : precio).mul(comisionPct).div(100).toDecimalPlaces(4, Decimal.ROUND_HALF_UP) : null;
    if (descComercialTn && descComercialTn.gte(precio)) return { ok: false, error: "La comisión supera el precio por tonelada" };
    // FB-457: precio − comisión − paritaria = subtotal; el factor se calcula sobre el subtotal
    const subtotalTn = precio.sub(descComercialTn ?? 0).sub(paritariaTn ?? 0);
    if (subtotalTn.lte(0)) return { ok: false, error: "La comisión y la paritaria superan el precio por tonelada" };
    if (factorPct && factorPct.gt(0)) factorTn = subtotalTn.mul(new Decimal(100).sub(factorPct)).div(100).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
    // FB-426: el ingreso de la cosecha es el precio lleno (t × precio); el factor va como «Descuentos por factor» y el flete
    // ya está en los servicios de las CTG (Flete largo): se carga solo para llegar al neto, sin otro gasto. El IVA y el
    // neto a pagar salen, como en el papel, del precio de la operación (precio − factor − flete).
    const aArs = (v: Decimal) => (moneda === "USD" ? v.mul(cot!) : v);
    // FB-457: total de la operación por t: (subtotal − factor) pasado a pesos − flete (en pesos); × toneladas = total
    // de la operación; + IVA = importe bruto; − deducciones (y servicios descontados) = total a cobrar
    const precioOpArs = aArs(subtotalTn.sub(factorTn ?? 0)).sub(fleteTn ?? 0);
    if (precioOpArs.lt(0)) return { ok: false, error: "El factor y el flete superan el precio por tonelada" };
    const bruto = tn.mul(precio), brutoArs = r2(aArs(bruto)), baseArs = r2(tn.mul(precioOpArs));
    const iva = ivaPct ? r2(baseArs.mul(ivaPct).div(100)) : null;
    // FB-440: servicios de las CTG elegidas que el comprador descuenta en la liquidación («srvliq__<id>»): la parte de
    // la CTG que va a este contrato; los de US$, al dólar de la liquidación
    const srvIds = Object.entries(x).filter(([k, v]) => k.startsWith("srvliq__") && v).map(([k]) => Number(k.slice(8))).filter((n) => Number.isInteger(n) && n > 0);
    if (srvIds.length) {
      const ss = await prisma.servicioEgreso.findMany({ where: { id: { in: srvIds } }, include: { egreso: { select: { id: true, ctg: true, kgNetos: true, kgDescargados: true, kgAplicados: true } } } });
      for (const sv of ss) {
        const q = ctgs.find((z) => z.egresoId === sv.egresoId);
        if (!q) return { ok: false, error: "Un servicio descontado no es de las CTG elegidas" };
        if (sv.factura && !(vieja && sv.factura === facturaDeLiquidacion(vieja))) return { ok: false, error: `El servicio ${nombreConceptoGasto(sv.concepto)} de la CTG ${sv.egreso.ctg ?? ""} ya tiene factura (${sv.factura})` };
        if (sv.moneda === "USD" && !cot) return { ok: false, error: "Cargá el dólar para pasar a pesos los servicios en US$" };
        const t = tnEgreso(sv.egreso), parte = t.gt(0) ? Decimal.min(1, q.tn.div(t)) : new Decimal(1);
        const importe = r2(d(sv.importe).mul(parte)), ars = sv.moneda === "USD" ? r2(importe.mul(cot!)) : importe;
        srvDesc.push({ servicioId: sv.id, concepto: sv.concepto, ctg: sv.egreso.ctg, importe: importe.toString(), moneda: sv.moneda, ars: ars.toString() });
      }
    }
    // FB-446: con la paritaria por t de la liquidación, la paritaria de las CTG no se tilda aparte (se contaría dos veces)
    if (paritariaTn && paritariaTn.gt(0) && srvDesc.some((z) => z.concepto === "PARITARIA")) return { ok: false, error: "La paritaria ya va por tonelada liquidada: destildá la paritaria de las CTG" };
    // FB-457: la paritaria ya está restada en el precio por t (no se vuelve a restar del neto)
    const srvArs = srvDesc.reduce((a, z) => a.add(z.ars), new Decimal(0));
    venta = {
      toneladas: tn.toString(), precioTn: precio.toString(), monedaPrecio: moneda, cotizacion: cot?.toString() ?? null, importeBruto: brutoArs.toString(), importeBrutoUsd: moneda === "USD" ? r2(bruto).toString() : cot ? r2(bruto.div(cot)).toString() : null,
      factorTn: factorTn?.toString() ?? null, fleteTn: fleteTn?.toString() ?? null,
      comisionPct: descComercialTn && !(comisionTn && comisionTn.gt(0)) ? comisionPct!.toString() : null, comisionBase: descComercialTn && !(comisionTn && comisionTn.gt(0)) && comisionBase && comisionBase.gt(0) ? comisionBase.toString() : null, descComercialTn: descComercialTn?.toString() ?? null, ivaPct: ivaPct?.toString() ?? null, iva: iva?.toString() ?? null,
      deducciones: deduccionesTotal && deduccionesTotal.gt(0) ? deduccionesTotal.toString() : null,
      detalleDeducciones: !(deduccionesTotal && deduccionesTotal.gt(0)) ? null : nrosDed.length ? dedItems.map((z) => z.concepto).join(" · ").slice(0, 200) : x.detalleDeducciones?.trim().slice(0, 200) || null,
      netoPagar: r2(baseArs.add(iva ?? 0).sub(deduccionesTotal ?? 0).sub(srvArs).add(ajusteRedondeo)).toString(),
      ajusteRedondeo: ajusteRedondeo.isZero() ? null : ajusteRedondeo.toString(),
      serviciosDescontados: srvDesc.length ? srvArs.toString() : null,
      paritariaTn: paritariaTn && paritariaTn.gt(0) ? paritariaTn.toString() : null,
    };
  }
  if (!gastos.length && !venta) return { ok: false, error: "Cargá las toneladas y el precio liquidados, o al menos un gasto" };
  await prisma.$transaction(async (tx) => {
    const dedJson = venta && dedItems.length ? dedItems : null;
    const comunes = { fecha: new Date(`${x.fecha}T00:00:00Z`), numero: x.numero?.trim().slice(0, 60) || null, observaciones: x.observaciones?.trim().slice(0, 500) || null, ...VENTA_VACIA, ...(venta ?? {}), paritariaEnPrecio: !!venta, paritariaGasto: false };
    // FB-460: modificar = deshacer lo que hacía la liquidación (CTG, servicios y paritaria marcados) y guardarla de nuevo
    // en el mismo registro; lo anterior queda en la auditoría
    if (vieja) { await deshacerEfectosLiquidacion(tx, vieja); await tx.gastoLiquidacion.deleteMany({ where: { liquidacionId: vieja.id } }); }
    const l = vieja
      ? await tx.liquidacionContrato.update({ where: { id: vieja.id }, data: { ...comunes, detalleServicios: srvDesc.length ? srvDesc : Prisma.DbNull, deduccionesDetalle: dedJson ?? Prisma.DbNull, gastos: { create: gastos } }, include: { gastos: true } })
      : await tx.liquidacionContrato.create({ data: { contratoId, usuarioId, ...comunes, detalleServicios: srvDesc.length ? srvDesc : undefined, deduccionesDetalle: dedJson ?? undefined, gastos: { create: gastos } }, include: { gastos: true } });
    // FB-440: los servicios descontados quedan «facturados» por la liquidación (no se facturan aparte)
    if (srvDesc.length) await tx.servicioEgreso.updateMany({ where: { id: { in: srvDesc.map((z) => z.servicioId) }, factura: null }, data: { factura: facturaDeLiquidacion(l), cotizacion: venta?.cotizacion ?? null, fechaFactura: l.fecha } });
    // FB-446: la paritaria por t: la de las CTG liquidadas queda «facturada» por la liquidación; si ninguna la tenía, es gasto
    if (venta?.paritariaTn) {
      const r = ctgs.length ? await tx.servicioEgreso.updateMany({ where: { egresoId: { in: ctgs.map((q) => q.egresoId) }, concepto: "PARITARIA", factura: null }, data: { factura: facturaDeLiquidacion(l), cotizacion: venta.cotizacion ?? null, fechaFactura: l.fecha } }) : { count: 0 };
      if (!r.count) await tx.liquidacionContrato.update({ where: { id: l.id }, data: { paritariaGasto: true } });
    }
    // FB-397: las CTG elegidas quedan aplicadas a este contrato por esta liquidación
    // FB-405: las aplicaciones viejas sin liquidar de esas CTG se reemplazan por esta liquidación
    if (ctgs.length) await tx.aplicacionContrato.deleteMany({ where: { egresoId: { in: ctgs.map((q) => q.egresoId) }, liquidacionId: null } });
    if (ctgs.length) await tx.aplicacionContrato.createMany({ data: ctgs.map((q) => ({ egresoId: q.egresoId, contratoId, toneladas: q.tn.toString(), usuarioId, liquidacionId: l.id })) });
    await auditar({ usuarioId, operacion: vieja ? "EDITAR" : "CREAR", modulo: "planta", registroId: contratoId, ...(vieja ? { antes: { liquidacion: vieja } } : {}), despues: { liquidacion: l, ctg: ctgs.map((q) => ({ egresoId: q.egresoId, toneladas: q.tn.toString() })) } }, tx);
  });
  return { ok: true };
}

/** FB-460: los campos de la venta, vacíos (al modificar una liquidación, lo que ya no se carga queda vacío). */
const VENTA_VACIA = {
  toneladas: null, precioTn: null, monedaPrecio: null, cotizacion: null, importeBruto: null, importeBrutoUsd: null, factorTn: null, comisionPct: null, comisionBase: null, descComercialTn: null,
  ajusteRedondeo: null, paritariaTn: null, fleteTn: null, ivaPct: null, iva: null, deducciones: null, detalleDeducciones: null, netoPagar: null, serviciosDescontados: null,
};

/** Deshace lo que hizo una liquidación: sus CTG vuelven a pendientes y sus servicios y paritarias, a pendientes de facturar. */
async function deshacerEfectosLiquidacion(tx: Tx, l: { id: number; numero: string | null; paritariaTn: unknown; detalleServicios: unknown }) {
  const aps = await tx.aplicacionContrato.findMany({ where: { liquidacionId: l.id } });
  await tx.aplicacionContrato.deleteMany({ where: { liquidacionId: l.id } });
  // FB-440: los servicios que descontaba vuelven a quedar pendientes de facturar
  const ids = ((l.detalleServicios ?? []) as { servicioId: number }[]).map((z) => z.servicioId);
  if (ids.length) await tx.servicioEgreso.updateMany({ where: { id: { in: ids }, factura: facturaDeLiquidacion(l) }, data: { factura: null, cotizacion: null, fechaFactura: null } });
  // FB-446: y las paritarias de sus CTG
  if (l.paritariaTn && aps.length) await tx.servicioEgreso.updateMany({ where: { egresoId: { in: aps.map((a) => a.egresoId) }, concepto: "PARITARIA", factura: facturaDeLiquidacion(l) }, data: { factura: null, cotizacion: null, fechaFactura: null } });
  return aps;
}

/** FB-440: el «N° de factura» de los servicios que se descuentan en una liquidación. */
export const facturaDeLiquidacion = (l: { id: number; numero: string | null }) => `Liquidación ${l.numero || `#${l.id}`}`.slice(0, 60);

export async function anularLiquidacion(id: number, motivo: string, usuarioId: number) {
  if (!motivo.trim()) return { ok: false as const, error: "Escribí el motivo", contratoId: null };
  const l = await prisma.liquidacionContrato.findUnique({ where: { id } });
  if (!l || l.anulada) return { ok: false as const, error: "Liquidación inexistente o ya anulada", contratoId: l?.contratoId ?? null };
  // FB-397: las CTG que aplicó vuelven a quedar pendientes de liquidar
  await prisma.$transaction(async (tx) => {
    const aps = await deshacerEfectosLiquidacion(tx, l);
    const g = await tx.liquidacionContrato.update({ where: { id }, data: { anulada: true, motivoAnulacion: motivo.trim().slice(0, 300) } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "planta", registroId: l.contratoId, antes: { liquidacion: l, aplicaciones: aps }, despues: { liquidacion: g } }, tx);
  });
  return { ok: true as const, contratoId: l.contratoId };
}

/** Total de gastos del comprador de cada contrato, en pesos (los de dólares con el dólar de la fecha de la liquidación). */
export async function gastosComprador(contratoIds?: number[]) {
  const [ls, tabla] = await Promise.all([
    prisma.liquidacionContrato.findMany({ where: { anulada: false, ...(contratoIds ? { contratoId: { in: contratoIds } } : {}) }, include: { gastos: true } }),
    cargarTabla(["DOLAR"]),
  ]);
  const m = new Map<number, { ars: Decimal; faltaDolar: boolean }>();
  for (const l of ls) {
    const x = m.get(l.contratoId) ?? { ars: new Decimal(0), faltaDolar: false };
    for (const g of l.gastos) {
      if (g.moneda === "ARS") x.ars = x.ars.add(d(g.importe));
      else { const dol = tabla.al("DOLAR", l.fecha)?.valor; if (dol) x.ars = x.ars.add(d(g.importe).mul(dol)); else x.faltaDolar = true; }
    }
    m.set(l.contratoId, x);
  }
  // FB-424: los servicios que el comprador cobra por cada CTG, en proporción a las t que la CTG aplicó a cada contrato
  for (const g of await serviciosPorContrato(contratoIds)) {
    const x = m.get(g.contratoId) ?? { ars: new Decimal(0), faltaDolar: false };
    if (g.moneda === "ARS") x.ars = x.ars.add(g.importe);
    else { const dol = g.cotizacion ?? tabla.al("DOLAR", g.fecha)?.valor; if (dol) x.ars = x.ars.add(g.importe.mul(dol)); else x.faltaDolar = true; } // FB-430: el dólar de su factura
    m.set(g.contratoId, x);
  }
  return m;
}

/**
 * FB-424: servicios del comprador de las CTG aplicadas a contratos, repartidos según las t que cada CTG aplicó a cada
 * contrato (sobre las t de la CTG). Lo de una CTG que todavía no se aplicó a ningún contrato no va.
 */
export async function serviciosPorContrato(contratoIds?: number[]) {
  const aps = await prisma.aplicacionContrato.findMany({
    where: { ...(contratoIds ? { contratoId: { in: contratoIds } } : {}), egreso: { anulado: false, servicios: { some: {} } } },
    select: { contratoId: true, toneladas: true, contrato: { select: { numero: true } }, egreso: { select: { id: true, numero: true, fecha: true, ctg: true, kgNetos: true, kgDescargados: true, kgAplicados: true, servicios: true } } },
  });
  return aps.flatMap((a) => {
    const t = tnEgreso(a.egreso), parte = t.gt(0) ? Decimal.min(1, d(a.toneladas).div(t)) : new Decimal(0);
    return a.egreso.servicios.map((sv) => ({ contratoId: a.contratoId, contrato: a.contrato.numero, egresoId: a.egreso.id, ctg: a.egreso.ctg, fecha: a.egreso.fecha, concepto: sv.concepto, moneda: sv.moneda, importe: r2(d(sv.importe).mul(parte)), parte, toneladas: d(a.toneladas), cotizacion: sv.cotizacion ? d(sv.cotizacion) : null }));
  }).filter((g) => g.importe.gt(0));
}

// ───────── FB-289: aplicación manual de los egresos a los contratos ─────────
/** FB-397: ya no se aplica solo al guardar el egreso con N° de contrato: se aplica al liquidar. */
const APLICAR_AL_GUARDAR = false;

/** Egresos propios con toneladas pendientes de aplicar a un contrato (y los contratos del mismo cereal con saldo). */
export async function egresosPendientes(productoId?: number) {
  const [asig, res, contratos] = await Promise.all([
    asignarEntregas(productoId),
    resumenContratos({ productoId }),
    prisma.contratoCereal.findMany({ where: { anulado: false, ...(productoId ? { productoId } : {}) }, select: { id: true, numero: true, productoId: true, compradorId: true } }),
  ]);
  const pend = [...asig.porEgreso.values()].flatMap((ps) => ps.filter((p) => p.contratoId === null && p.tn.gt(0)));
  const egresos = await prisma.egresoPlanta.findMany({
    where: { id: { in: pend.map((p) => p.egresoId) } },
    select: { id: true, numero: true, fecha: true, ctg: true, productoId: true, compradorId: true, producto: { select: { nombre: true } }, comprador: { select: { razonSocial: true } } },
  });
  const datos = new Map(contratos.map((c) => [c.id, c]));
  const conSaldo = res.filter((c) => c.estado !== "ANULADO" && c.estado !== "SALDO_CANCELADO" && c.saldo.gt(0));
  return egresos.map((e) => {
    const p = pend.find((x) => x.egresoId === e.id)!;
    const aplicadoA = (asig.porEgreso.get(e.id) ?? []).filter((x) => x.contratoId !== null).map((x) => ({ numero: datos.get(x.contratoId!)?.numero ?? "?", tn: x.tn }));
    const opciones = conSaldo.filter((c) => datos.get(c.id)?.productoId === e.productoId)
      .sort((a, b) => Number(datos.get(b.id)?.compradorId === e.compradorId) - Number(datos.get(a.id)?.compradorId === e.compradorId))
      .map((c) => ({ id: c.id, numero: c.numero, comprador: c.comprador, saldo: c.saldo, mismoComprador: datos.get(c.id)?.compradorId === e.compradorId }));
    return { id: e.id, numero: e.numero, fecha: e.fecha, ctg: e.ctg, cereal: e.producto.nombre, comprador: e.comprador?.razonSocial ?? null, pendiente: p.tn, aplicadoA, opciones };
  }).sort((a, b) => a.fecha.getTime() - b.fecha.getTime() || a.numero - b.numero);
}

const sumaTn = (xs: EntregaAsignada[], f: (x: EntregaAsignada) => boolean) => xs.filter(f).reduce((a, x) => a.add(x.tn), new Decimal(0));

/**
 * Aplica lo pendiente de un egreso a un contrato (como mucho lo que le queda al contrato, o las toneladas indicadas).
 * Lo que no entra sigue pendiente.
 */
export async function aplicarEgreso(egresoId: number, contratoId: number, usuarioId: number | null, toneladas?: Decimal | null): Promise<{ ok: true; aplicado: Decimal; pendiente: Decimal } | { ok: false; error: string }> {
  const [e, c] = await Promise.all([
    prisma.egresoPlanta.findUnique({ where: { id: egresoId }, include: { titular: true } }),
    prisma.contratoCereal.findUnique({ where: { id: contratoId } }),
  ]);
  if (!e || e.anulado) return { ok: false, error: "El egreso no existe o está anulado" };
  if (!e.titular.interno) return { ok: false, error: "Solo los egresos de cereal propio se aplican a contratos de venta" };
  if (!c || c.anulado) return { ok: false, error: "El contrato no existe o está anulado" };
  if (c.productoId !== e.productoId) return { ok: false, error: "El contrato es de otro cereal" };
  const asig = await asignarEntregas(e.productoId);
  const pendiente = sumaTn(asig.porEgreso.get(egresoId) ?? [], (x) => x.contratoId === null);
  if (pendiente.lte(0)) return { ok: false, error: "El egreso no tiene toneladas pendientes de aplicar" };
  const saldo = Decimal.max(efectivas(c).sub(sumaTn(asig.porContrato.get(contratoId) ?? [], () => true)), 0);
  if (saldo.lte(0)) return { ok: false, error: `El contrato ${c.numero} no tiene saldo` };
  let tn = Decimal.min(pendiente, saldo);
  if (toneladas && toneladas.gt(0)) tn = Decimal.min(tn, toneladas);
  tn = tn.toDecimalPlaces(3, Decimal.ROUND_DOWN);
  await prisma.aplicacionContrato.create({ data: { egresoId, contratoId, toneladas: tn.toString(), usuarioId } });
  if (usuarioId !== null) await auditar({ usuarioId, operacion: "APLICAR_CONTRATO", modulo: "planta", registroId: egresoId, despues: { contrato: c.numero, toneladas: tn.toString(), quedaPendiente: pendiente.sub(tn).toString() } });
  return { ok: true, aplicado: tn, pendiente: pendiente.sub(tn) };
}

/** Quita el egreso de un contrato (sus toneladas vuelven a quedar pendientes). */
export async function desaplicarEgreso(egresoId: number, contratoId: number, usuarioId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const aps = await prisma.aplicacionContrato.findMany({ where: { egresoId, contratoId } });
  if (!aps.length) return { ok: false, error: "El egreso no está aplicado a ese contrato" };
  if (aps.some((a) => a.liquidacionId !== null)) return { ok: false, error: "Ese egreso está liquidado en el contrato: para quitarlo, anulá la liquidación" }; // FB-397
  const [e, c] = await Promise.all([prisma.egresoPlanta.findUnique({ where: { id: egresoId } }), prisma.contratoCereal.findUnique({ where: { id: contratoId } })]);
  await prisma.aplicacionContrato.deleteMany({ where: { egresoId, contratoId } });
  // El N° de contrato cargado en el egreso, si era ese, se borra (para que no se vuelva a aplicar al editar el egreso)
  if (e && c) {
    const mismo = (n: string | null) => !!n && normNro(n) === normNro(c.numero);
    if (mismo(e.contrato) || mismo(e.contratoExcedente)) await prisma.egresoPlanta.update({ where: { id: egresoId }, data: mismo(e.contrato) ? { contrato: e.contratoExcedente, contratoExcedente: null } : { contratoExcedente: null } });
  }
  await auditar({ usuarioId, operacion: "DESAPLICAR_CONTRATO", modulo: "planta", registroId: egresoId, antes: { contrato: c?.numero, toneladas: aps.map((x) => x.toneladas.toString()) } });
  return { ok: true };
}

/**
 * Al guardar un egreso con N° de contrato (y el del excedente): si cambiaron (o es nuevo), se rehacen sus aplicaciones:
 * primero al contrato, hasta su saldo; lo que pasa, al del excedente; el resto queda pendiente.
 */
export async function aplicarSegunCampos(egresoId: number, usuarioId: number, antes: { contrato: string | null; contratoExcedente: string | null } | null) {
  if (!APLICAR_AL_GUARDAR) return; // FB-397: los egresos se aplican al liquidar el contrato (eligiendo las CTG)
  const e = await prisma.egresoPlanta.findUnique({ where: { id: egresoId }, include: { titular: true } });
  if (!e || e.anulado || !e.titular.interno) return;
  const igual = (a: string | null, b: string | null) => normNro(a) === normNro(b);
  if (antes && igual(antes.contrato, e.contrato) && igual(antes.contratoExcedente, e.contratoExcedente)) return;
  await prisma.aplicacionContrato.deleteMany({ where: { egresoId } });
  if (!e.contrato) return;
  const contratos = await prisma.contratoCereal.findMany({ where: { anulado: false, productoId: e.productoId }, orderBy: [{ fecha: "asc" }, { id: "asc" }] });
  for (const n of [e.contrato, e.contratoExcedente]) {
    const c = n ? contratos.find((x) => normNro(x.numero) === normNro(n)) : undefined;
    if (c) await aplicarEgreso(egresoId, c.id, usuarioId);
  }
}

/**
 * FB-289, pase (una sola vez): guarda como aplicaciones cómo quedaba aplicado cada egreso con la regla anterior
 * (automática), con sus toneladas, para que los saldos de los contratos no cambien. Solo para los egresos que todavía no
 * tienen aplicaciones. Devuelve cuántas se crearon y los contratos cuyo entregado no quedó igual (debería ser ninguno).
 */
export async function fijarAplicacionesAutomaticas(usuarioId: number | null) {
  const viejo = await asignarEntregasAntes();
  const yaTienen = new Set((await prisma.aplicacionContrato.findMany({ select: { egresoId: true }, distinct: ["egresoId"] })).map((x) => x.egresoId));
  const filas = [...viejo.porEgreso].filter(([id]) => !yaTienen.has(id)).flatMap(([, partes]) => partes.filter((p) => p.contratoId !== null && p.tn.gt(0)));
  if (filas.length) await prisma.aplicacionContrato.createMany({ data: filas.map((p) => ({ egresoId: p.egresoId, contratoId: p.contratoId!, toneladas: p.tn.toDecimalPlaces(3).toString(), usuarioId })) });
  const nuevo = await asignarEntregas();
  const total = (m: Map<number, EntregaAsignada[]>, id: number) => (m.get(id) ?? []).reduce((a, x) => a.add(x.tn), new Decimal(0)).toDecimalPlaces(3);
  const contratos = await prisma.contratoCereal.findMany({ where: { anulado: false }, select: { id: true, numero: true } });
  const diferencias = contratos.filter((c) => !total(viejo.porContrato, c.id).eq(total(nuevo.porContrato, c.id))).map((c) => ({ contrato: c.numero, antes: total(viejo.porContrato, c.id).toString(), ahora: total(nuevo.porContrato, c.id).toString() }));
  await auditar({ usuarioId, operacion: "PASE_APLICACION_MANUAL", modulo: "planta", despues: { aplicacionesCreadas: filas.length, diferencias } });
  return { creadas: filas.length, diferencias };
}

/** Corre el pase de FB-289 una sola vez (queda marcado en la auditoría). */
export async function paseAplicacionManualUnaVez() {
  const hecho = await prisma.auditoria.findFirst({ where: { operacion: "PASE_APLICACION_MANUAL", modulo: "planta" }, select: { id: true } });
  if (hecho) return null;
  return fijarAplicacionesAutomaticas(null);
}

// ───────── FB-290: resumen por comprador y cereal ─────────
export interface FilaCompradorCereal {
  compradorId: number | null; comprador: string; productoId: number; cereal: string;
  pactado: Decimal; entregado: Decimal; aplicado: Decimal; pendienteAplicar: Decimal; saldo: Decimal;
  liquidado: Decimal; liquidadoArs: Decimal; pendienteLiquidar: Decimal; contratos: number;
}

/**
 * Por comprador y cereal (en t): pactado (contratos no anulados, sin lo cancelado), entregado (egresos propios a ese
 * comprador: lo aplicado va al comprador de su contrato; lo pendiente, al comprador cargado en el egreso), aplicado a
 * contratos, pendiente de aplicar, saldo por entregar de los contratos, liquidado (t e importe de las liquidaciones no
 * anuladas) y pendiente de liquidar (entregado − liquidado).
 */
export async function resumenPorComprador(productoId?: number): Promise<FilaCompradorCereal[]> {
  const [asig, res, contratos, egresos, liqs, productos] = await Promise.all([
    asignarEntregas(productoId),
    resumenContratos({ productoId }),
    prisma.contratoCereal.findMany({ where: { anulado: false, ...(productoId ? { productoId } : {}) }, select: { id: true, productoId: true, compradorId: true, comprador: { select: { razonSocial: true } } } }),
    prisma.egresoPlanta.findMany({ where: { anulado: false, titular: { interno: true }, ...(productoId ? { productoId } : {}) }, select: { id: true, productoId: true, compradorId: true, comprador: { select: { razonSocial: true } } } }),
    prisma.liquidacionContrato.findMany({ where: { anulada: false, contrato: { anulado: false, ...(productoId ? { productoId } : {}) } }, select: { contratoId: true, toneladas: true, importeBruto: true } }),
    prisma.productoCarga.findMany({ select: { id: true, nombre: true } }),
  ]);
  const cereal = new Map(productos.map((p) => [p.id, p.nombre]));
  const ctr = new Map(contratos.map((c) => [c.id, c]));
  const filas = new Map<string, FilaCompradorCereal>();
  const fila = (compradorId: number | null, comprador: string | null, pid: number) => {
    const k = `${compradorId ?? 0}-${pid}`;
    if (!filas.has(k)) filas.set(k, { compradorId, comprador: comprador ?? "Sin comprador cargado", productoId: pid, cereal: cereal.get(pid) ?? "?", pactado: new Decimal(0), entregado: new Decimal(0), aplicado: new Decimal(0), pendienteAplicar: new Decimal(0), saldo: new Decimal(0), liquidado: new Decimal(0), liquidadoArs: new Decimal(0), pendienteLiquidar: new Decimal(0), contratos: 0 });
    return filas.get(k)!;
  };
  for (const r of res) {
    const c = ctr.get(r.id);
    if (!c) continue;
    const f = fila(c.compradorId, c.comprador.razonSocial, c.productoId);
    f.pactado = f.pactado.add(r.pactado); f.saldo = f.saldo.add(r.saldo); f.contratos++;
  }
  const eg = new Map(egresos.map((e) => [e.id, e]));
  for (const [id, partes] of asig.porEgreso) {
    const e = eg.get(id);
    if (!e) continue;
    for (const p of partes) {
      const c = p.contratoId ? ctr.get(p.contratoId) : undefined;
      const f = c ? fila(c.compradorId, c.comprador.razonSocial, c.productoId) : fila(e.compradorId, e.comprador?.razonSocial ?? null, e.productoId);
      f.entregado = f.entregado.add(p.tn);
      if (c) f.aplicado = f.aplicado.add(p.tn); else f.pendienteAplicar = f.pendienteAplicar.add(p.tn);
    }
  }
  for (const l of liqs) {
    const c = ctr.get(l.contratoId);
    if (!c) continue;
    const f = fila(c.compradorId, c.comprador.razonSocial, c.productoId);
    f.liquidado = f.liquidado.add(d(l.toneladas)); f.liquidadoArs = f.liquidadoArs.add(d(l.importeBruto));
  }
  for (const f of filas.values()) f.pendienteLiquidar = Decimal.max(f.entregado.sub(f.liquidado), 0);
  return [...filas.values()].sort((a, b) => a.cereal.localeCompare(b.cereal) || a.comprador.localeCompare(b.comprador));
}

/** FB-395: desaplicar de todos sus contratos varios egresos a la vez (cada uno queda pendiente de aplicar). */
export async function desaplicarEgresos(egresoIds: number[], usuarioId: number) {
  const aps = await prisma.aplicacionContrato.findMany({ where: { egresoId: { in: egresoIds }, liquidacionId: null }, select: { egresoId: true, contratoId: true } }); // FB-397: las liquidadas no
  const pares = [...new Map(aps.map((a) => [`${a.egresoId}-${a.contratoId}`, a])).values()];
  for (const a of pares) await desaplicarEgreso(a.egresoId, a.contratoId, usuarioId);
  const liquidadas = await prisma.aplicacionContrato.count({ where: { egresoId: { in: egresoIds }, liquidacionId: { not: null } } });
  return { egresos: new Set(pares.map((a) => a.egresoId)).size, aplicaciones: pares.length, liquidadas };
}

/**
 * FB-397: CTG (egresos propios) con toneladas pendientes de liquidar de un cereal: primero las entregadas al comprador
 * del contrato. Al liquidar se eligen y se aplican a ese contrato (una CTG puede quedar repartida en dos contratos).
 */
/** `liberar`: una liquidación que se está modificando (FB-460): sus CTG cuentan como no liquidadas. */
export async function ctgPendientesLiquidar(productoId: number, compradorId?: number | null, liberar?: number | null) {
  // FB-405: pendiente de liquidar = lo del egreso (aplicados → descargados → netos) menos lo ya LIQUIDADO. Lo aplicado a
  // un contrato sin liquidación (antes de FB-397) también está pendiente: al liquidarlo, esa aplicación vieja se reemplaza.
  const egs = await prisma.egresoPlanta.findMany({
    where: { anulado: false, productoId, titular: { interno: true } }, orderBy: [{ fecha: "asc" }, { numero: "asc" }],
    select: { id: true, numero: true, fecha: true, ctg: true, cartaPorte: true, destino: true, compradorId: true, comprador: { select: { razonSocial: true } }, kgNetos: true, kgDescargados: true, kgAplicados: true,
      aplicaciones: { select: { toneladas: true, liquidacionId: true, contrato: { select: { numero: true, anulado: true } } } } },
  });
  return egs.map((e) => {
    const liquidado = e.aplicaciones.filter((a) => a.liquidacionId !== null && a.liquidacionId !== liberar && !a.contrato.anulado).reduce((t, a) => t.add(d(a.toneladas)), new Decimal(0));
    return {
      id: e.id, numero: e.numero, fecha: e.fecha, ctg: e.ctg, cartaPorte: e.cartaPorte, destino: e.destino, comprador: e.comprador?.razonSocial ?? null,
      mismoComprador: !!compradorId && e.compradorId === compradorId, sinComprador: e.compradorId === null,
      kgNetos: e.kgNetos, kgDescargados: e.kgDescargados, kgAplicados: e.kgAplicados, tnEgreso: tnEgreso(e),
      pendiente: Decimal.max(tnEgreso(e).sub(liquidado), 0),
      aplicadaSinLiquidar: e.aplicaciones.filter((a) => a.liquidacionId === null && !a.contrato.anulado).map((a) => a.contrato.numero),
    };
  }).filter((e) => e.pendiente.gt(0))
    .sort((a, b) => Number(b.mismoComprador) - Number(a.mismoComprador) || Number(b.sinComprador) - Number(a.sinComprador) || a.fecha.getTime() - b.fecha.getTime() || a.numero - b.numero);
}

/** FB-407: precio promedio ponderado (en $ por t) de lo fijado en los contratos no anulados de cada cereal. */
export async function ponderadoContratos(): Promise<Map<number, Decimal>> {
  const [contratos, tabla] = await Promise.all([
    prisma.contratoCereal.findMany({ where: { anulado: false }, include: { fijaciones: { orderBy: [{ fecha: "asc" }, { id: "asc" }] } } }),
    cargarTabla(["DOLAR"]),
  ]);
  const acc = new Map<number, { tn: Decimal; ars: Decimal }>();
  for (const k of contratos) {
    let fijado = new Decimal(0);
    for (const f of k.fijaciones) {
      const dolar = tabla.al("DOLAR", f.fecha)?.valor ?? tabla.ultima("DOLAR")?.valor ?? null;
      const ars = f.moneda === "ARS" ? d(f.precio) : dolar ? d(f.precio).mul(dolar) : null;
      const tnF = Decimal.min(d(f.toneladas), Decimal.max(efectivas(k).sub(fijado), 0));
      if (tnF.lte(0) || !ars) continue;
      fijado = fijado.add(tnF);
      const x = acc.get(k.productoId) ?? { tn: new Decimal(0), ars: new Decimal(0) };
      acc.set(k.productoId, { tn: x.tn.add(tnF), ars: x.ars.add(tnF.mul(ars)) });
    }
  }
  return new Map([...acc].filter(([, x]) => x.tn.gt(0)).map(([p, x]) => [p, x.ars.div(x.tn)]));
}

/**
 * FB-407: egresos propios de esos cereales (desde una fecha por cereal) valorizados: lo liquidado, al precio de su
 * liquidación; lo pendiente de liquidar, al promedio ponderado de los contratos del cereal. Toneladas: aplicados →
 * descargados → netos.
 */
export async function egresosValorizados(desde: Map<number, Date>) {
  if (!desde.size) return [];
  const [pond, egs] = await Promise.all([
    ponderadoContratos(),
    prisma.egresoPlanta.findMany({
      where: { anulado: false, titular: { interno: true }, OR: [...desde].map(([productoId, f]) => ({ productoId, fecha: { gte: f } })) },
      orderBy: [{ fecha: "asc" }, { numero: "asc" }],
      select: { id: true, numero: true, fecha: true, ctg: true, productoId: true, producto: { select: { nombre: true } }, comprador: { select: { razonSocial: true } }, kgNetos: true, kgDescargados: true, kgAplicados: true,
        aplicaciones: { where: { liquidacionId: { not: null } }, select: { toneladas: true, contrato: { select: { id: true, numero: true } }, liquidacion: { select: { toneladas: true, importeBruto: true, anulada: true } } } } },
    }),
  ]);
  return egs.map((e) => {
    const tn = tnEgreso(e);
    const liq = e.aplicaciones.filter((a) => a.liquidacion && !a.liquidacion.anulada && a.liquidacion.toneladas && d(a.liquidacion.toneladas).gt(0) && a.liquidacion.importeBruto);
    const partes = liq.map((a) => ({ tn: d(a.toneladas), precio: d(a.liquidacion!.importeBruto).div(d(a.liquidacion!.toneladas)), origen: `Liquidado (contrato ${a.contrato.numero})`, contratoId: a.contrato.id as number | null }));
    const resto = Decimal.max(tn.sub(partes.reduce((t, p) => t.add(p.tn), new Decimal(0))), 0);
    const pp = pond.get(e.productoId) ?? null;
    if (resto.gt(0)) partes.push({ tn: resto, precio: pp ?? new Decimal(0), origen: pp ? "Pendiente de liquidar: promedio ponderado de los contratos" : "Pendiente de liquidar: sin contratos con precio", contratoId: null });
    const valor = partes.reduce((t, p) => t.add(p.tn.mul(p.precio)), new Decimal(0)).toDecimalPlaces(2);
    return { id: e.id, numero: e.numero, fecha: e.fecha, ctg: e.ctg, cereal: e.producto.nombre, comprador: e.comprador?.razonSocial ?? null, kgNetos: e.kgNetos, kgDescargados: e.kgDescargados, kgAplicados: e.kgAplicados, tn, partes, valor, precioPromedio: tn.gt(0) ? valor.div(tn) : null, sinPrecio: resto.gt(0) && !pp };
  });
}
