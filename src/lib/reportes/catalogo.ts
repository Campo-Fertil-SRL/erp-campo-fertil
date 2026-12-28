// Reportes (Etapa 9): catálogo único. Cada reporte declara sus filtros, el permiso de su módulo y cómo se genera.
// La misma definición alimenta la vista previa en pantalla, el CSV y el PDF (los números salen de los mismos
// servicios que usan las pantallas: nunca se recalculan con otra fórmula).
import { choferesDeCamiones, nombreUnidad, unidadesDeEquipos } from "../flota/choferCamion";
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { analisisTransporte, estadoResultados } from "../costos/rentabilidad";
import { resultadosCampania } from "../agro/resultados";
import { cuentaCorrienteCliente, cuentaCorrienteProveedor, deudaClientes, deudaProveedores } from "../finanzas/cuentaCorriente";
import { TRAMOS, type TramoVencimiento } from "../finanzas/calculos";
import { infoEstado, numeroViaje } from "../viajes/calculos";
import { infoEstadoOC, numeroOrden } from "../compras/calculos";
import { pedidoPendientePorArticulo } from "../compras/ordenes";
import { ocupacionLotes } from "../agro/ocupacion";
import { camposConSuperficieRepetida } from "../agro/superficies";

export type TipoColumna = "texto" | "numero" | "pesos" | "fecha" | "toneladas" | "porcentaje";
export interface Columna { titulo: string; tipo?: TipoColumna }
export type Celda = string | number | Date | null;
/** FB-294: cómo se destaca cada fila en el PDF / Excel: resultado (fondo y línea arriba), bloque (título de un bloque, ej.
 * INDICADORES), sección (A., B., …) o total. */
export type EstiloFila = "resultado" | "bloque" | "seccion" | "total";
export interface ResultadoReporte { columnas: Columna[]; filas: Celda[][]; totales?: Celda[]; notas?: string[]; estilos?: (EstiloFila | null)[] }

export type FiltroId = "periodo" | "fecha" | "agronomo" | "campania" | "campo" | "lote" | "cultivo" | "cliente" | "proveedor" | "camion" | "chofer" | "viaje";
export interface Filtros { desde: Date; hasta: Date; fecha?: Date; agronomo?: number; campania?: number; campo?: number; lote?: number; cultivo?: number; cliente?: number; proveedor?: number; camion?: number; chofer?: number; viaje?: number }

export interface ReporteDef {
  id: string;
  nombre: string;
  descripcion: string;
  grupo: "Transporte" | "Rentabilidad" | "Agricultura" | "Flota" | "Compras y stock" | "Finanzas";
  /** Permiso del módulo (basta con uno); además se exige reportes.ver. */
  permisos: string[];
  filtros: FiltroId[];
  /** Filtros sin los cuales no se puede generar. */
  obligatorios?: FiltroId[];
  generar(f: Filtros): Promise<ResultadoReporte>;
}

const n = (v: Decimal.Value | { toString(): string } | null | undefined): number | null => (v === null || v === undefined ? null : Number(v.toString()));
const suma = (filas: Celda[][], i: number) => Math.round(filas.reduce((a, f) => a + (typeof f[i] === "number" ? (f[i] as number) : 0), 0) * 100) / 100;
/** Fila de totales: suma las columnas indicadas; la primera celda dice "Total". */
function totales(columnas: Columna[], filas: Celda[][], sumar: number[]): Celda[] {
  return columnas.map((_, i) => (i === 0 ? `Total (${filas.length})` : sumar.includes(i) ? suma(filas, i) : null));
}
const patente = (e: { patente: string | null; interno: string } | null | undefined) => (e ? e.patente ?? e.interno : null);
const nombreChofer = (c: { apellido: string; nombre: string } | null | undefined) => (c ? `${c.apellido}, ${c.nombre}` : null);
const hoyUtc = () => new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
const fechaTexto = (d: Date) => `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Viajes de rentabilidad filtrados por cliente/camión/chofer/viaje. */
const filtrarViajes = <T extends { v: { clienteId: number; camionId: number | null; choferId: number | null; numero: number } }>(xs: T[], f: Filtros) =>
  xs.filter((x) => (!f.cliente || x.v.clienteId === f.cliente) && (!f.camion || x.v.camionId === f.camion) && (!f.chofer || x.v.choferId === f.chofer) && (!f.viaje || x.v.numero === f.viaje));

export const REPORTES: ReporteDef[] = [
  // ───────────── Transporte ─────────────
  {
    id: "viajes", nombre: "Viajes", grupo: "Transporte", permisos: ["viajes.ver"],
    descripcion: "Todos los viajes del período con cliente, recorrido, camión, chofer, toneladas e importe facturable.",
    filtros: ["periodo", "cliente", "camion", "chofer", "campo", "viaje"],
    async generar(f) {
      const viajes = await prisma.viaje.findMany({
        where: { fecha: { gte: f.desde, lte: f.hasta }, ...(f.cliente ? { clienteId: f.cliente } : {}), ...(f.camion ? { camionId: f.camion } : {}), ...(f.chofer ? { choferId: f.chofer } : {}), ...(f.campo ? { campoId: f.campo } : {}), ...(f.viaje ? { numero: f.viaje } : {}) },
        include: { cliente: true, origen: true, destino: true, producto: true, camion: true, acoplado: true, chofer: true, transportista: true, factura: true },
        orderBy: [{ fecha: "asc" }, { numero: "asc" }],
      });
      const columnas: Columna[] = [{ titulo: "Viaje" }, { titulo: "Fecha", tipo: "fecha" }, { titulo: "Estado" }, { titulo: "Cliente" }, { titulo: "Origen" }, { titulo: "Destino" }, { titulo: "Producto" }, { titulo: "Camión" }, { titulo: "Chofer / fletero" }, { titulo: "T origen", tipo: "toneladas" }, { titulo: "T destino", tipo: "toneladas" }, { titulo: "Importe", tipo: "pesos" }, { titulo: "Facturado" }];
      const filas: Celda[][] = viajes.map((v) => [numeroViaje(v.numero), v.fecha, infoEstado(v.estado).nombre, v.cliente.razonSocial, v.origen.nombre, v.destino.nombre, v.producto?.nombre ?? null,
        v.tipoTransporte === "CONTRATADO" ? "Tercero" : nombreUnidad(v.camion, v.acoplado), v.tipoTransporte === "CONTRATADO" ? v.transportista?.razonSocial ?? null : nombreChofer(v.chofer), n(v.toneladas), n(v.toneladasDestino), v.estado === "CANCELADO" ? 0 : n(v.importe), v.facturaId ? "Sí" : "No"]);
      return { columnas, filas, totales: totales(columnas, filas, [9, 10, 11]), notas: ["Los viajes cancelados figuran con importe 0."] };
    },
  },
  // ───────────── Rentabilidad ─────────────
  {
    id: "rentabilidad-camiones", nombre: "Rentabilidad por camión", grupo: "Rentabilidad", permisos: ["rentabilidad.ver"],
    descripcion: "Ingresos, cada componente de costo, margen y costo por km de cada camión propio.",
    filtros: ["periodo", "camion"],
    async generar(f) {
      const t = await analisisTransporte(f.desde, f.hasta);
      const choferCamion = await choferesDeCamiones(t.camiones.map((c) => c.equipo.id)); // FB-133: el chofer debajo del dominio
      const unidadCamion = await unidadesDeEquipos(t.camiones.map((c) => c.equipo.id)); // FB-146: tractor + acoplado
      const columnas: Columna[] = [{ titulo: "Camión" }, { titulo: "Viajes", tipo: "numero" }, { titulo: "Km", tipo: "numero" }, { titulo: "Ingresos", tipo: "pesos" }, { titulo: "Chofer", tipo: "pesos" }, { titulo: "Combustible", tipo: "pesos" }, { titulo: "Peajes y viáticos", tipo: "pesos" }, { titulo: "Mantenimiento", tipo: "pesos" }, { titulo: "Cubiertas", tipo: "pesos" }, { titulo: "Seguros e impuestos", tipo: "pesos" }, { titulo: "Otros", tipo: "pesos" }, { titulo: "Costo total", tipo: "pesos" }, { titulo: "Margen", tipo: "pesos" }, { titulo: "Costo/km", tipo: "pesos" }, { titulo: "% productivo", tipo: "porcentaje" }];
      const filas: Celda[][] = t.camiones.filter((c) => !f.camion || c.equipo.id === f.camion).map((c) => [`${unidadCamion.get(c.equipo.id) ?? patente(c.equipo)}\n${choferCamion.get(c.equipo.id) ?? "Sin chofer asignado"}`, c.viajes, c.km, n(c.comp.ingresos), n(c.comp.chofer), n(c.comp.combustible), n(c.comp.peajes.add(c.comp.viaticos).add(c.comp.gastosViaje)), n(c.comp.mantenimiento), n(c.comp.cubiertas), n(c.comp.segurosImpuestos), n(c.comp.otros), n(c.ind.costo), n(c.ind.margen), n(c.ind.costoKm), c.ind.productivoPorc]);
      return { columnas, filas, totales: totales(columnas, filas, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), notas: ["Ingresos: lo facturado (neto, sin IVA) de los viajes del camión a clientes que no son Campo Fértil, sin los movimientos internos (su costo sí cuenta).", "Km: los de «Km por mes» (Flota) según las fechas elegidas; un mes tomado en parte cuenta la parte proporcional a sus días."] };
    },
  },
  ...(["clientes", "choferes", "circuitos", "fleteros"] as const).map((vista): ReporteDef => ({
    id: `rentabilidad-${vista}`, grupo: "Rentabilidad", permisos: ["rentabilidad.ver"],
    nombre: { clientes: "Rentabilidad por cliente", choferes: "Rentabilidad por chofer", circuitos: "Rentabilidad por circuito (origen → destino)", fleteros: "Rentabilidad por fletero" }[vista],
    descripcion: "Viajes, toneladas, ingresos, costo directo, costo total (con sueldo y costos del camión repartidos) y margen.",
    filtros: vista === "clientes" ? ["periodo", "cliente"] : vista === "choferes" ? ["periodo", "chofer"] : ["periodo"],
    async generar(f) {
      const t = await analisisTransporte(f.desde, f.hasta);
      const grupos = t[vista].filter((g) => (vista !== "clientes" || !f.cliente || g.clave === String(f.cliente)) && (vista !== "choferes" || !f.chofer || g.clave === String(f.chofer)));
      const columnas: Columna[] = [{ titulo: vista === "circuitos" ? "Circuito" : "Nombre" }, { titulo: "Viajes", tipo: "numero" }, { titulo: "Toneladas", tipo: "toneladas" }, { titulo: "Ingresos", tipo: "pesos" }, { titulo: "Costo directo", tipo: "pesos" }, { titulo: "Costo total", tipo: "pesos" }, { titulo: "Margen", tipo: "pesos" }, { titulo: "Margen %", tipo: "porcentaje" }];
      const filas: Celda[][] = grupos.map((g) => [g.nombre, g.viajes, n(g.toneladas), n(g.ingreso), n(g.costoDirecto), n(g.costo), n(g.margen), g.ingreso.isZero() ? null : n(g.margen.div(g.ingreso).mul(100).toDecimalPlaces(1))]);
      return { columnas, filas, totales: totales(columnas, filas, [1, 2, 3, 4, 5, 6]) };
    },
  })),
  {
    id: "rentabilidad-viajes", nombre: "Rentabilidad por viaje", grupo: "Rentabilidad", permisos: ["rentabilidad.ver"],
    descripcion: "Cada viaje con su ingreso, costo directo, sueldo del chofer y costos del camión repartidos, y su margen.",
    filtros: ["periodo", "cliente", "camion", "chofer", "viaje"],
    async generar(f) {
      const t = await analisisTransporte(f.desde, f.hasta);
      const columnas: Columna[] = [{ titulo: "Viaje" }, { titulo: "Fecha", tipo: "fecha" }, { titulo: "Cliente" }, { titulo: "Recorrido" }, { titulo: "Camión" }, { titulo: "Ingreso", tipo: "pesos" }, { titulo: "Costo directo", tipo: "pesos" }, { titulo: "Sueldo chofer", tipo: "pesos" }, { titulo: "Costos del camión", tipo: "pesos" }, { titulo: "Costo total", tipo: "pesos" }, { titulo: "Margen", tipo: "pesos" }];
      const filas: Celda[][] = filtrarViajes(t.viajes, f).map((x) => [x.numero, x.v.fecha, x.v.cliente.razonSocial, `${x.v.origen.nombre} → ${x.v.destino.nombre}`, x.v.tipoTransporte === "CONTRATADO" ? x.v.transportista?.razonSocial ?? "Tercero" : nombreUnidad(x.v.camion, x.v.acoplado), n(x.r.ingreso), n(x.r.costoTotal), n(x.sueldo), n(x.flota), n(x.costo), n(x.margen)]);
      return { columnas, filas, totales: totales(columnas, filas, [5, 6, 7, 8, 9, 10]) };
    },
  },
  {
    id: "comparativo-mensual", nombre: "Comparativo mensual de resultados", grupo: "Rentabilidad", permisos: ["rentabilidad.ver"],
    descripcion: "Ingresos, costos y resultado de cada mes del período, por área (transporte, agricultura, estructura). Hasta 24 meses.",
    filtros: ["periodo"],
    async generar(f) {
      const meses: { desde: Date; hasta: Date }[] = [];
      for (let d = new Date(Date.UTC(f.desde.getUTCFullYear(), f.desde.getUTCMonth(), 1)); d <= f.hasta && meses.length < 24; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
        const fin = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
        meses.push({ desde: d < f.desde ? f.desde : d, hasta: fin > f.hasta ? f.hasta : fin });
      }
      const columnas: Columna[] = [{ titulo: "Mes" }, { titulo: "Ingresos", tipo: "pesos" }, { titulo: "Costos", tipo: "pesos" }, { titulo: "Resultado", tipo: "pesos" }, { titulo: "Transporte", tipo: "pesos" }, { titulo: "Agricultura", tipo: "pesos" }, { titulo: "Estructura", tipo: "pesos" }, { titulo: "Margen %", tipo: "porcentaje" }];
      const filas: Celda[][] = [];
      for (const m of meses) {
        const er = await estadoResultados(m.desde, m.hasta);
        filas.push([`${MESES[m.desde.getUTCMonth()]} ${m.desde.getUTCFullYear()}`, n(er.ingresos), n(er.costos), n(er.resultado), ...er.secciones.map((s) => n(s.resultado)), er.ingresos.isZero() ? null : n(er.resultado.div(er.ingresos).mul(100).toDecimalPlaces(1))]);
      }
      return { columnas, filas, totales: totales(columnas, filas, [1, 2, 3, 4, 5, 6]), notas: ["Mismo cálculo que Rentabilidad → Estado de resultados, mes por mes (sin duplicar fletes internos ni costos)."] };
    },
  },
  // ───────────── Agricultura ─────────────
  {
    id: "resultados-agricolas", nombre: "Resultados agrícolas por lote", grupo: "Agricultura", permisos: ["rendimientos.ver"],
    descripcion: "Por siembra (campo · lote · cultivo): hectáreas, producción, rendimiento, cada costo, costo por ha y por t, y margen.",
    filtros: ["campania", "campo", "lote", "cultivo"], obligatorios: ["campania"],
    async generar(f) {
      const filasR = (await resultadosCampania(f.campania!, { campoId: f.campo, cultivoId: f.cultivo })).filter((r) => !f.lote || r.siembra.loteId === f.lote);
      const columnas: Columna[] = [{ titulo: "Campo" }, { titulo: "Lote" }, { titulo: "Cultivo" }, { titulo: "Ha", tipo: "numero" }, { titulo: "Toneladas", tipo: "toneladas" }, { titulo: "kg/ha", tipo: "numero" }, { titulo: "Ingreso", tipo: "pesos" }, { titulo: "Insumos", tipo: "pesos" }, { titulo: "Labores", tipo: "pesos" }, { titulo: "Maquinaria", tipo: "pesos" }, { titulo: "Gastos", tipo: "pesos" }, { titulo: "Transporte", tipo: "pesos" }, { titulo: "Costo total", tipo: "pesos" }, { titulo: "Costo/ha", tipo: "pesos" }, { titulo: "Costo/t", tipo: "pesos" }, { titulo: "Margen", tipo: "pesos" }, { titulo: "Margen/ha", tipo: "pesos" }];
      const filas: Celda[][] = filasR.map((r) => [r.siembra.lote.campo.nombre, r.siembra.lote.nombre, r.siembra.cultivo.nombre, n(r.siembra.superficieSembrada), n(r.toneladas), n(r.rendimiento.kgHa), n(r.resultado.ingreso), n(r.resultado.insumos), n(r.resultado.labores), n(r.resultado.maquinaria), n(r.resultado.gastos), n(r.resultado.transporte), n(r.resultado.costoTotal), n(r.resultado.costoHa), n(r.resultado.costoTn), n(r.resultado.margen), n(r.resultado.margenHa)]);
      return { columnas, filas, totales: totales(columnas, filas, [3, 4, 6, 7, 8, 9, 10, 11, 12, 15]) };
    },
  },
  {
    id: "ocupacion-campos", nombre: "Ocupación de campos", grupo: "Agricultura", permisos: ["campos.ver"],
    descripcion: "Por campo, a una fecha: superficie, cuánto está sembrado y con ganado (ha y %), cuánto queda disponible y el ingeniero agrónomo a cargo.",
    filtros: ["fecha", "campo", "agronomo"],
    async generar(f) {
      const fecha = f.fecha ?? hoyUtc();
      const datos = await ocupacionLotes(fecha, { campoId: f.campo, agronomoId: f.agronomo });
      const columnas: Columna[] = [{ titulo: "Campo" }, { titulo: "Ubicación" }, { titulo: "Propio / arrendado" }, { titulo: "Ing. agrónomo" }, { titulo: "Lotes", tipo: "numero" }, { titulo: "Superficie (ha)", tipo: "numero" }, { titulo: "Sembrado (ha)", tipo: "numero" }, { titulo: "Sembrado %", tipo: "porcentaje" }, { titulo: "Ganado (ha)", tipo: "numero" }, { titulo: "Ganado %", tipo: "porcentaje" }, { titulo: "Ocupado %", tipo: "porcentaje" }, { titulo: "Disponible (ha)", tipo: "numero" }, { titulo: "Disponible %", tipo: "porcentaje" }, { titulo: "Lotes sin superficie", tipo: "numero" }];
      const pct = (x: number, t: number) => (t > 0 ? Math.round((x / t) * 1000) / 10 : null);
      const r2 = (x: number) => Math.round(x * 100) / 100;
      let T = { sup: 0, sem: 0, gan: 0 };
      const difieren: string[] = [];
      const filas: Celda[][] = datos.map(({ campo, lotes }) => {
        const supLotes = lotes.reduce((a, l) => a + (l.superficie ?? 0), 0);
        // Superficie: la del campo o la suma de sus lotes, la mayor (si no coinciden, se avisa para corregir la ficha)
        const cargada = campo.superficieTotal !== null ? Number(campo.superficieTotal) : null;
        const sup = Math.max(cargada ?? 0, supLotes);
        if (cargada !== null && lotes.length && Math.abs(cargada - supLotes) > 0.01) difieren.push(`${campo.nombre} (campo ${r2(cargada)} ha, lotes ${r2(supLotes)} ha)`);
        const sem = lotes.reduce((a, l) => a + l.sembrado, 0), gan = lotes.reduce((a, l) => a + l.ganado, 0);
        T = { sup: T.sup + sup, sem: T.sem + sem, gan: T.gan + gan };
        return [campo.nombre, campo.ubicacion, campo.tenencia === "ALQUILADO" ? "Arrendado" : "Propio", campo.agronomo?.nombre ?? "Sin asignar", lotes.length, r2(sup), r2(sem), pct(sem, sup), r2(gan), pct(gan, sup), pct(sem + gan, sup), r2(sup - sem - gan), pct(sup - sem - gan, sup), lotes.filter((l) => l.superficie === null).length];
      });
      const totales: Celda[] = [`Total (${filas.length})`, null, null, null, filas.reduce((a, x) => a + (x[4] as number), 0), r2(T.sup), r2(T.sem), pct(T.sem, T.sup), r2(T.gan), pct(T.gan, T.sup), pct(T.sem + T.gan, T.sup), r2(T.sup - T.sem - T.gan), pct(T.sup - T.sem - T.gan, T.sup), filas.reduce((a, x) => a + (x[13] as number), 0)];
      return { columnas, filas, totales, notas: [
        `Situación al ${fechaTexto(fecha)}: cada cultivo ocupa el lote desde la siembra hasta que lo libera (fin de cosecha o fecha estimada) y el ganado según sus fechas. La superficie es la del campo o la suma de sus lotes (la mayor). Los lotes sin superficie cargada no suman.`,
        ...(difieren.length ? [`⚠ La superficie del campo no coincide con la suma de sus lotes en: ${difieren.join("; ")}. Revisá la ficha del campo.`] : []),
        ...((await camposConSuperficieRepetida()).length ? ["⚠ Hay campos donde cada lote tiene cargado el total del campo (error de una importación anterior): corregilos en Campos y lotes → «Corregir superficies»."] : []),
      ] };
    },
  },
  {
    id: "ocupacion-lotes", nombre: "Ocupación por lote", grupo: "Agricultura", permisos: ["campos.ver"],
    descripcion: "Cada lote a una fecha: qué cultivos tiene, cuánto ganado, cuánto queda disponible y cuándo se libera.",
    filtros: ["fecha", "campo", "agronomo"],
    async generar(f) {
      const fecha = f.fecha ?? hoyUtc();
      const datos = await ocupacionLotes(fecha, { campoId: f.campo, agronomoId: f.agronomo });
      const columnas: Columna[] = [{ titulo: "Campo" }, { titulo: "Lote" }, { titulo: "Superficie (ha)", tipo: "numero" }, { titulo: "Cultivos" }, { titulo: "Sembrado (ha)", tipo: "numero" }, { titulo: "Ganado (ha)", tipo: "numero" }, { titulo: "Disponible (ha)", tipo: "numero" }, { titulo: "Ocupado %", tipo: "porcentaje" }, { titulo: "Próxima liberación", tipo: "fecha" }, { titulo: "Ing. agrónomo" }];
      const filas: Celda[][] = datos.flatMap(({ campo, lotes }) => lotes.map((l) => [
        l.campo, l.lote, l.superficie, l.cultivos.map((c) => `${c.nombre} ${String(c.ha).replace(".", ",")} ha`).join(" · ") || null,
        l.sembrado, l.ganado, l.disponible, l.superficie ? Math.round(((l.sembrado + l.ganado) / l.superficie) * 1000) / 10 : null, l.liberaEl, campo.agronomo?.nombre ?? null,
      ]));
      return { columnas, filas, totales: totales(columnas, filas, [2, 4, 5, 6]), notas: [`Situación al ${fechaTexto(fecha)}.`] };
    },
  },
  {
    id: "comparativo-campanias", nombre: "Comparativo entre campañas", grupo: "Agricultura", permisos: ["rendimientos.ver"],
    descripcion: "Una fila por campaña: hectáreas, producción, rendimiento, costo, ingreso y margen (total y por ha).",
    filtros: ["campo", "cultivo"],
    async generar(f) {
      const campanias = await prisma.campania.findMany({ where: { activo: true, siembras: { some: { activo: true } } }, orderBy: { nombre: "asc" } });
      const columnas: Columna[] = [{ titulo: "Campaña" }, { titulo: "Ha", tipo: "numero" }, { titulo: "Toneladas", tipo: "toneladas" }, { titulo: "kg/ha", tipo: "numero" }, { titulo: "Costo total", tipo: "pesos" }, { titulo: "Costo/ha", tipo: "pesos" }, { titulo: "Ingreso", tipo: "pesos" }, { titulo: "Margen", tipo: "pesos" }, { titulo: "Margen/ha", tipo: "pesos" }];
      const filas: Celda[][] = [];
      for (const c of campanias) {
        const rs = await resultadosCampania(c.id, { campoId: f.campo, cultivoId: f.cultivo });
        if (!rs.length) continue;
        const s = (g: (r: (typeof rs)[number]) => { toString(): string } | null) => rs.reduce((a, r) => a.add(g(r)?.toString() ?? 0), new Decimal(0));
        const ha = s((r) => r.siembra.superficieSembrada), haBase = s((r) => r.hectareasBase), tn = s((r) => r.toneladas), costo = s((r) => r.resultado.costoTotal), ingreso = s((r) => r.resultado.ingreso), margen = s((r) => r.resultado.margen);
        filas.push([c.nombre, n(ha), n(tn), haBase.isZero() ? null : Math.round(tn.mul(1000).div(haBase).toNumber()), n(costo), ha.isZero() ? null : n(costo.div(ha).toDecimalPlaces(2)), n(ingreso), n(margen), ha.isZero() ? null : n(margen.div(ha).toDecimalPlaces(2))]);
      }
      return { columnas, filas, totales: totales(columnas, filas, [1, 2, 4, 6, 7]) };
    },
  },
  // ───────────── Flota ─────────────
  {
    id: "combustible", nombre: "Consumo de combustible", grupo: "Flota", permisos: ["combustible.ver"],
    descripcion: "Cada carga del período: equipo, chofer, litros, precio, importe, odómetro y a qué viaje o labor se imputó.",
    filtros: ["periodo", "camion", "chofer", "viaje"],
    async generar(f) {
      const cargas = await prisma.cargaCombustible.findMany({
        where: { activo: true, fecha: { gte: f.desde, lte: f.hasta }, ...(f.camion ? { equipoId: f.camion } : {}), ...(f.chofer ? { choferId: f.chofer } : {}), ...(f.viaje ? { viaje: { numero: f.viaje } } : {}) },
        include: { equipo: true, chofer: true, proveedor: true, viaje: true, labor: { include: { tipoLabor: true } } }, orderBy: [{ fecha: "asc" }, { id: "asc" }],
      });
      const columnas: Columna[] = [{ titulo: "Fecha", tipo: "fecha" }, { titulo: "Equipo" }, { titulo: "Chofer" }, { titulo: "Proveedor" }, { titulo: "Litros", tipo: "numero" }, { titulo: "$/litro", tipo: "pesos" }, { titulo: "Importe", tipo: "pesos" }, { titulo: "Odómetro", tipo: "numero" }, { titulo: "Imputado a" }];
      const filas: Celda[][] = cargas.map((c) => [c.fecha, patente(c.equipo), nombreChofer(c.chofer), c.proveedor?.razonSocial ?? null, n(c.litros), n(c.precioLitro), n(c.importe), c.odometro, c.viaje ? `Viaje ${numeroViaje(c.viaje.numero)}` : c.labor ? `Labor: ${c.labor.tipoLabor.nombre}` : "Equipo"]);
      return { columnas, filas, totales: totales(columnas, filas, [4, 6]) };
    },
  },
  {
    id: "mantenimientos", nombre: "Mantenimientos", grupo: "Flota", permisos: ["mantenimiento.ver"],
    descripcion: "Mantenimientos preventivos y correctivos del período con taller, mano de obra, repuestos y próximo servicio.",
    filtros: ["periodo", "camion"],
    async generar(f) {
      const ms = await prisma.mantenimiento.findMany({ where: { anulado: false, fecha: { gte: f.desde, lte: f.hasta }, ...(f.camion ? { equipoId: f.camion } : {}) }, include: { equipo: true, taller: true }, orderBy: [{ fecha: "asc" }, { id: "asc" }] });
      const columnas: Columna[] = [{ titulo: "Fecha", tipo: "fecha" }, { titulo: "Equipo" }, { titulo: "Tipo" }, { titulo: "Servicio" }, { titulo: "Km", tipo: "numero" }, { titulo: "Taller" }, { titulo: "Mano de obra", tipo: "pesos" }, { titulo: "Repuestos", tipo: "pesos" }, { titulo: "Total", tipo: "pesos" }, { titulo: "Próxima fecha", tipo: "fecha" }, { titulo: "Próximos km", tipo: "numero" }];
      const filas: Celda[][] = ms.map((m) => [m.fecha, patente(m.equipo), m.tipo === "PREVENTIVO" ? "Preventivo" : "Correctivo", m.servicio, m.km, m.taller?.razonSocial ?? null, n(m.manoObra), n(m.costoRepuestos), n(m.costoTotal), m.proximaFecha, m.proximoKm]);
      return { columnas, filas, totales: totales(columnas, filas, [6, 7, 8]) };
    },
  },
  // ───────────── Compras y stock ─────────────
  {
    id: "compras", nombre: "Órdenes de compra", grupo: "Compras y stock", permisos: ["compras.ver"],
    descripcion: "Órdenes de compra del período con proveedor, estado, destino e importes.",
    filtros: ["periodo", "proveedor", "camion", "campo"],
    async generar(f) {
      const ocs = await prisma.ordenCompra.findMany({ where: { fecha: { gte: f.desde, lte: f.hasta }, ...(f.proveedor ? { proveedorId: f.proveedor } : {}), ...(f.camion ? { equipoId: f.camion } : {}), ...(f.campo ? { campoId: f.campo } : {}) }, include: { proveedor: true, deposito: true, equipo: true, campo: true }, orderBy: { numero: "asc" } });
      const columnas: Columna[] = [{ titulo: "Orden" }, { titulo: "Fecha", tipo: "fecha" }, { titulo: "Estado" }, { titulo: "Proveedor" }, { titulo: "Depósito" }, { titulo: "Imputación" }, { titulo: "Subtotal", tipo: "pesos" }, { titulo: "IVA", tipo: "pesos" }, { titulo: "Total", tipo: "pesos" }, { titulo: "Total US$", tipo: "numero" }];
      // FB-495: las órdenes en dólares van en su propia columna (no se suman con las de pesos)
      const imp = (o: (typeof ocs)[number], v: { toString(): string }, usd: boolean) => (o.estado === "CANCELADA" ? 0 : (o.moneda === "USD") === usd ? n(v) : null);
      const filas: Celda[][] = ocs.map((o) => [numeroOrden(o.numero), o.fecha, infoEstadoOC(o.estado).nombre, o.proveedor?.razonSocial ?? null, o.deposito.nombre, [o.centroCosto, patente(o.equipo), o.campo?.nombre].filter(Boolean).join(" · ") || null, imp(o, o.subtotal, false), imp(o, o.iva, false), imp(o, o.total, false), imp(o, o.total, true)]);
      return { columnas, filas, totales: totales(columnas, filas, [6, 7, 8, 9]), notas: ["Las órdenes canceladas figuran con importe 0.", "Las órdenes en dólares figuran en «Total US$» (con IVA)."] };
    },
  },
  {
    id: "stock-valorizado", nombre: "Stock valorizado", grupo: "Compras y stock", permisos: ["stock.ver"],
    descripcion: "Existencia de cada artículo por depósito, a costo promedio, con el mínimo y lo pedido en compras.",
    filtros: [],
    async generar() {
      const [stock, pedido] = await Promise.all([
        prisma.stockArticulo.findMany({ where: { cantidad: { not: 0 } }, include: { articulo: true, deposito: true }, orderBy: [{ articulo: { nombre: "asc" } }, { deposito: { nombre: "asc" } }] }),
        pedidoPendientePorArticulo(),
      ]);
      const columnas: Columna[] = [{ titulo: "Artículo" }, { titulo: "Tipo" }, { titulo: "Depósito" }, { titulo: "Cantidad", tipo: "numero" }, { titulo: "Unidad" }, { titulo: "Costo promedio", tipo: "pesos" }, { titulo: "Valor", tipo: "pesos" }, { titulo: "Mínimo", tipo: "numero" }, { titulo: "Pedido en compras", tipo: "numero" }];
      const filas: Celda[][] = stock.map((s) => [s.articulo.nombre, s.articulo.tipo, s.deposito.nombre, n(s.cantidad), s.articulo.unidad.toLowerCase(), n(s.costoPromedio), n(s.cantidad.mul(s.costoPromedio).toDecimalPlaces(2)), n(s.articulo.stockMinimo), n(pedido.get(s.articuloId))]);
      return { columnas, filas, totales: totales(columnas, filas, [6]), notas: ["Las cubiertas se controlan una por una en Flota → Cubiertas y no figuran acá."] };
    },
  },
  // ───────────── Finanzas ─────────────
  {
    id: "cuenta-corriente-cliente", nombre: "Cuenta corriente de un cliente", grupo: "Finanzas", permisos: ["cuentas_corrientes.ver"],
    descripcion: "Saldo anterior, facturas, notas y cobranzas del período con el saldo acumulado.",
    filtros: ["cliente", "periodo"], obligatorios: ["cliente"],
    async generar(f) {
      const cc = await cuentaCorrienteCliente(f.cliente!, f.desde, f.hasta);
      return ccAReporte(cc);
    },
  },
  {
    id: "cuenta-corriente-proveedor", nombre: "Cuenta corriente de un proveedor", grupo: "Finanzas", permisos: ["cuentas_corrientes.ver"],
    descripcion: "Saldo anterior, facturas, notas y pagos del período con el saldo acumulado.",
    filtros: ["proveedor", "periodo"], obligatorios: ["proveedor"],
    async generar(f) {
      const cc = await cuentaCorrienteProveedor(f.proveedor!, f.desde, f.hasta);
      return ccAReporte(cc);
    },
  },
  {
    id: "deuda-clientes", nombre: "Deuda de clientes por antigüedad", grupo: "Finanzas", permisos: ["cuentas_corrientes.ver"],
    descripcion: "Saldo de cada cliente, lo vencido y cómo se reparte por tramos de antigüedad (a hoy).",
    filtros: ["cliente"],
    async generar(f) { return deudaAReporte((await deudaClientes()).filter((d) => !f.cliente || d.id === f.cliente)); },
  },
  {
    id: "deuda-proveedores", nombre: "Deuda con proveedores por antigüedad", grupo: "Finanzas", permisos: ["cuentas_corrientes.ver"],
    descripcion: "Lo que se le debe a cada proveedor, lo vencido y por tramos de antigüedad (a hoy).",
    filtros: ["proveedor"],
    async generar(f) { return deudaAReporte((await deudaProveedores()).filter((d) => !f.proveedor || d.id === f.proveedor)); },
  },
];

function ccAReporte(cc: Awaited<ReturnType<typeof cuentaCorrienteCliente>>): ResultadoReporte {
  const columnas: Columna[] = [{ titulo: "Fecha", tipo: "fecha" }, { titulo: "Comprobante" }, { titulo: "Débito", tipo: "pesos" }, { titulo: "Crédito", tipo: "pesos" }, { titulo: "Saldo", tipo: "pesos" }];
  const filas: Celda[][] = [[null, "Saldo anterior", null, null, n(cc.anterior)], ...cc.movimientos.map((m) => [m.fecha, m.descripcion, m.debito.isZero() ? null : n(m.debito), m.credito.isZero() ? null : n(m.credito), n(m.saldo)])];
  return { columnas, filas, totales: ["Saldo actual", null, n(cc.debitos), n(cc.creditos), n(cc.actual)] };
}

function deudaAReporte(ds: Awaited<ReturnType<typeof deudaClientes>>): ResultadoReporte {
  const tramos = Object.keys(TRAMOS) as TramoVencimiento[];
  const columnas: Columna[] = [{ titulo: "Nombre" }, { titulo: "Saldo", tipo: "pesos" }, { titulo: "Vencido", tipo: "pesos" }, ...tramos.map((t) => ({ titulo: TRAMOS[t], tipo: "pesos" as const })), { titulo: "Próximo vencimiento", tipo: "fecha" }, { titulo: "Comprobantes pendientes", tipo: "numero" }];
  const filas: Celda[][] = ds.map((d) => [d.nombre, n(d.saldo), n(d.vencido), ...tramos.map((t) => n(d.porTramo[t])), d.proximoVencimiento, d.comprobantesPendientes]);
  return { columnas, filas, totales: totales(columnas, filas, [1, 2, ...tramos.map((_, i) => 3 + i), 3 + tramos.length + 1]) };
}

export const reportePorId = (id: string) => REPORTES.find((r) => r.id === id) ?? null;

/** Filtros desde los parámetros de la URL (números inválidos se ignoran). */
export function filtrosDe(sp: Record<string, string | undefined>, periodo: { desde: Date; hasta: Date }): Filtros {
  const id = (k: string) => { const v = Number(sp[k]); return Number.isInteger(v) && v > 0 ? v : undefined; };
  const f = sp.fecha && /^\d{4}-\d{2}-\d{2}$/.test(sp.fecha) ? new Date(`${sp.fecha}T00:00:00Z`) : undefined;
  return { ...periodo, fecha: f, agronomo: id("agronomo"), campania: id("campania"), campo: id("campo"), lote: id("lote"), cultivo: id("cultivo"), cliente: id("cliente"), proveedor: id("proveedor"), camion: id("camion"), chofer: id("chofer"), viaje: id("viaje") };
}

export const faltantes = (r: ReporteDef, f: Filtros) => (r.obligatorios ?? []).filter((k) => k !== "periodo" && k !== "fecha" && !f[k as Exclude<FiltroId, "periodo" | "fecha">]);

export const NOMBRES_FILTRO: Record<FiltroId, string> = { periodo: "Período", fecha: "A la fecha", agronomo: "Ingeniero agrónomo", campania: "Campaña", campo: "Campo", lote: "Lote", cultivo: "Cultivo", cliente: "Cliente", proveedor: "Proveedor", camion: "Camión / equipo", chofer: "Chofer", viaje: "N° de viaje" };
