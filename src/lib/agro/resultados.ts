// Resultado real de cada siembra con su composición (trazabilidad: cada número se puede abrir).
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { rendimiento, resultadoSiembra } from "./calculos";
import { costoMaquinaPorHa } from "../costos/maquinaria";
import { enMoneda, type TablaCotizaciones } from "../cotizaciones";

const d = (v: Decimal.Value | null | undefined) => new Decimal(v ?? 0);

export async function resultadoDeSiembra(siembraId: number, cacheMaquinas: Map<string, Decimal> = new Map()) {
  const s = await prisma.siembra.findUniqueOrThrow({
    where: { id: siembraId },
    include: {
      campania: true, cultivo: true, lote: { include: { campo: true } },
      cosechas: { where: { activo: true }, orderBy: { fecha: "asc" }, include: { viajes: { where: { estado: { not: "CANCELADO" } }, include: { gastos: { where: { anulado: false } }, camion: true, cargasCombustible: { where: { activo: true } } } } } },
      labores: { where: { anulada: false }, orderBy: { fecha: "asc" }, include: { tipoLabor: true, contratista: true, equipo: true, consumos: { include: { articulo: true } }, insumosManuales: true, cargasCombustible: { where: { activo: true } } } },
      distribuciones: { where: { gasto: { anulado: false } }, include: { gasto: { include: { categoria: true } } } },
    },
  });
  const toneladas = s.cosechas.reduce((a, c) => a.add(d(c.toneladas.toString())), new Decimal(0));
  const ingreso = s.cosechas.reduce((a, c) => a.add(d(c.ingreso.toString())), new Decimal(0));
  const insumos = s.labores.reduce((a, l) => a.add(d(l.costoInsumos.toString())), new Decimal(0));
  // Labores: servicio (contratista o costo propio) + combustible cargado a la labor (Etapa 5)
  const labores = s.labores.reduce((a, l) => a.add(d(l.costoServicio.toString())).add(l.cargasCombustible.reduce((x, c) => x.add(d(c.importe.toString())), new Decimal(0))), new Decimal(0));
  // Maquinaria propia: costo del equipo en la campaña (mantenimiento, cubiertas, gastos y combustible no cargado a labores) por ha trabajada.
  let maquinaria = new Decimal(0);
  for (const l of s.labores) {
    if (!l.equipoId || l.contratistaId || l.equipo?.categoria !== "OTRO") continue;
    const porHa = await costoMaquinaPorHa(l.equipoId, s.campaniaId, cacheMaquinas);
    maquinaria = maquinaria.add(porHa.mul(d(l.hectareas.toString())).toDecimalPlaces(2));
  }
  const gastos = s.distribuciones.reduce((a, g) => a.add(d(g.importe.toString())), new Decimal(0));
  const viajes = s.cosechas.flatMap((c) => c.viajes);
  // Transporte propio: costo real (chofer + gastos del viaje + combustible cargado al viaje).
  // Equipo de tercero: lo pagado al fletero (más los gastos del viaje, si se cargaron).
  const costoViaje = (v: (typeof viajes)[number]) =>
    (v.tipoTransporte === "CONTRATADO" ? d(v.fleteroImporte.toString()) : d(v.comisionImporte.toString()))
      .add(v.gastos.reduce((a, g) => a.add(d(g.importe.toString())), new Decimal(0)))
      .add(v.cargasCombustible.reduce((a, c) => a.add(d(c.importe.toString())), new Decimal(0)));
  const transporte = viajes.reduce((a, v) => a.add(costoViaje(v)), new Decimal(0));
  const ha = s.hectareasCosechadas ?? s.superficieSembrada;
  return {
    siembra: s,
    toneladas,
    hectareasBase: d(ha.toString()),
    rendimiento: rendimiento(toneladas.toString(), ha.toString()),
    resultado: resultadoSiembra(s.superficieSembrada.toString(), toneladas.toString(), ingreso.toString(), { insumos: insumos.toString(), labores: labores.toString(), gastos: gastos.toString(), maquinaria: maquinaria.toString(), transporte: transporte.toString() }),
    detalle: { viajes: viajes.map((v) => ({ ...v, costo: costoViaje(v) })) },
  };
}

export async function resultadosCampania(campaniaId: number, filtros: { campoId?: number; cultivoId?: number } = {}) {
  const siembras = await prisma.siembra.findMany({
    where: { campaniaId, activo: true, ...(filtros.cultivoId ? { cultivoId: filtros.cultivoId } : {}), ...(filtros.campoId ? { lote: { campoId: filtros.campoId } } : {}) },
    orderBy: { nombre: "asc" },
    select: { id: true },
  });
  // Todas las siembras a la vez (en el mismo orden): el caché de máquinas solo guarda valores ya calculados.
  const cache = new Map<string, Decimal>();
  return Promise.all(siembras.map((s) => resultadoDeSiembra(s.id, cache)));
}

type ResSiembra = Awaited<ReturnType<typeof resultadoDeSiembra>>;
/**
 * FB-276: el resultado de una siembra en dólares: cada movimiento con el dólar de su fecha; lo que se cargó con dólar
 * divisa (servicio por ha, insumos a mano, gastos en US$) usa ese importe en dólares. faltaDolar: alguna fecha sin dólar.
 */
export function resultadoEnDolares(r: ResSiembra, tabla: TablaCotizaciones) {
  let falta = false;
  const usd = (ars: Decimal.Value, fecha: Date) => { const v = new Decimal(ars); if (v.isZero()) return v; const x = enMoneda(v, fecha, "USD", tabla); if (x === null) { falta = true; return new Decimal(0); } return x; };
  const s = r.siembra;
  let insumos = new Decimal(0), labores = new Decimal(0), gastos = new Decimal(0), transporte = new Decimal(0), ingreso = new Decimal(0);
  for (const l of s.labores) {
    const manualArs = l.insumosManuales.reduce((a, m) => a.add(d(m.importe.toString())), new Decimal(0));
    insumos = insumos.add(usd(d(l.costoInsumos.toString()).sub(manualArs), l.fecha));
    for (const m of l.insumosManuales) insumos = insumos.add(m.importeUsd ? d(m.importeUsd.toString()) : usd(m.importe.toString(), l.fecha));
    labores = labores.add(l.costoServicioUsd ? d(l.costoServicioUsd.toString()) : usd(l.costoServicio.toString(), l.fecha));
    for (const c of l.cargasCombustible) labores = labores.add(usd(c.importe.toString(), c.fecha));
  }
  for (const g of s.distribuciones) {
    const gi = d(g.gasto.importe.toString());
    gastos = gastos.add(g.gasto.importeUsd && !gi.isZero() ? d(g.gasto.importeUsd.toString()).mul(d(g.importe.toString())).div(gi) : usd(g.importe.toString(), g.gasto.fecha));
  }
  for (const v of r.detalle.viajes) transporte = transporte.add(usd(v.costo, v.fecha));
  for (const c of s.cosechas) ingreso = ingreso.add(usd(c.ingreso.toString(), c.fecha));
  const maquinaria = r.resultado.maquinaria.gt(0) ? usd(r.resultado.maquinaria, s.labores.at(-1)?.fecha ?? new Date()) : new Decimal(0);
  const resultado = resultadoSiembra(s.superficieSembrada.toString(), r.toneladas.toString(), ingreso.toString(), { insumos: insumos.toString(), labores: labores.toString(), gastos: gastos.toString(), maquinaria: maquinaria.toString(), transporte: transporte.toString() });
  return { ...r, resultado, faltaDolar: falta };
}
