// Servicio genérico de ABM para las entidades declaradas en catalogo.ts.
// Toda escritura: valida en servidor, corre en transacción y se audita.
import { codigoDesdeNombre } from "../flota/categoriasGasto";
import { sincronizarAsignacion } from "../rentabilidadFlota/servicio";
import { intervaloSiembra, validarOcupacion } from "../agro/ocupacion";
import { prisma, type Tx } from "../db";
import { auditar, diferencias } from "../auditoria";
import type { EntidadDef } from "./tipos";
import { validarEntidad, type Errores, type Valores, type Datos } from "./validacion";

// Acceso dinámico al delegate de Prisma por nombre de modelo.
type Delegate = {
  findMany: (a: unknown) => Promise<Record<string, unknown>[]>;
  findFirst: (a: unknown) => Promise<Record<string, unknown> | null>;
  count: (a: unknown) => Promise<number>;
  create: (a: unknown) => Promise<Record<string, unknown>>;
  update: (a: unknown) => Promise<Record<string, unknown>>;
};
export const delegate = (db: Tx | typeof prisma, modelo: string) => (db as unknown as Record<string, Delegate>)[modelo];

// Todas las entidades maestras tienen columna `activo` (baja lógica).
const tieneActivo = (_def: EntidadDef) => true;

export function includeRelaciones(def: EntidadDef) {
  const inc: Record<string, true | { include: Record<string, true> }> = {};
  for (const c of def.campos) if (c.relacion) inc[c.relacion.include] = c.relacion.incluir ? { include: c.relacion.incluir } : true;
  return Object.keys(inc).length ? inc : undefined;
}

/** Etiqueta visible de un registro. Admite rutas anidadas: "campo.nombre". */
export function etiquetaDe(campos: string[], reg: Record<string, unknown> | null | undefined): string {
  if (!reg) return "—";
  const valor = (ruta: string) => ruta.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), reg);
  return campos.map(valor).filter((v) => v !== null && v !== undefined && v !== "").join(" · ") || `#${reg.id}`;
}

export interface FiltrosListado {
  q?: string;
  estado?: "activos" | "inactivos" | "todos";
  pagina?: number;
  porPagina?: number;
  extra?: Record<string, unknown>;
  desde?: string; // AAAA-MM-DD, con def.filtroFecha (FB-152)
  hasta?: string;
}

export function whereListado(def: EntidadDef, f: FiltrosListado) {
  const where: Record<string, unknown> = { ...(def.filtroBase ?? {}), ...(f.extra ?? {}) };
  if (tieneActivo(def)) {
    if ((f.estado ?? "activos") === "activos") where.activo = true;
    else if (f.estado === "inactivos") where.activo = false;
  }
  const fecha = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
  const [d, h] = [fecha(f.desde), fecha(f.hasta)];
  if (def.filtroFecha && (d || h)) where[def.filtroFecha] = { ...(d ? { gte: d } : {}), ...(h ? { lte: h } : {}) };
  const q = f.q?.trim();
  if (q) {
    where.OR = def.busqueda.map((campo) => ({ [campo]: { contains: q, mode: "insensitive" } }));
  }
  return where;
}

export async function listar(def: EntidadDef, f: FiltrosListado = {}) {
  const porPagina = Math.min(f.porPagina ?? 50, 5000);
  const pagina = Math.max(1, f.pagina ?? 1);
  const where = whereListado(def, f);
  const d = delegate(prisma, def.modelo);
  const [filas, total] = await Promise.all([
    d.findMany({ where, include: includeRelaciones(def), orderBy: def.orden, skip: (pagina - 1) * porPagina, take: porPagina }),
    d.count({ where }),
  ]);
  return { filas, total, pagina, porPagina, paginas: Math.max(1, Math.ceil(total / porPagina)) };
}

export async function obtener(def: EntidadDef, id: number) {
  return delegate(prisma, def.modelo).findFirst({ where: { id, ...(def.filtroBase ?? {}) }, include: includeRelaciones(def) });
}

export async function opcionesRelaciones(def: EntidadDef, actual?: Record<string, unknown> | null) {
  const res: Record<string, { valor: string; etiqueta: string }[]> = {};
  for (const c of def.campos) {
    if (!c.relacion) continue;
    const r = c.relacion;
    const idActual = actual?.[c.nombre];
    // Incluye el valor actual aunque esté inactivo, para no perderlo al editar.
    const where = idActual ? { OR: [r.where ?? {}, { id: idActual }] } : (r.where ?? {});
    const filas = await delegate(prisma, r.modelo).findMany({ where, include: r.incluir, orderBy: r.orderBy ?? { [r.etiqueta[0].split(".")[0]]: "asc" }, take: 1000 });
    res[c.nombre] = filas.map((f) => ({ valor: String(f.id), etiqueta: etiquetaDe(r.etiqueta, f) }));
  }
  return res;
}

export type ResultadoGuardar = { ok: true; id: number } | { ok: false; errores: Errores; mensaje?: string };

async function validarRelaciones(def: EntidadDef, datos: Datos, actual: Record<string, unknown> | null, errores: Errores) {
  for (const c of def.campos) {
    if (!c.relacion || datos[c.nombre] === null || datos[c.nombre] === undefined) continue;
    if (actual && actual[c.nombre] === datos[c.nombre]) continue; // sin cambios
    const existe = await delegate(prisma, c.relacion.modelo).count({ where: { id: datos[c.nombre], ...(c.relacion.where ?? {}) } });
    if (!existe) errores[c.nombre] = "Opción inválida o inactiva";
  }
}

export function errorUnico(e: unknown, def: EntidadDef): Errores | null {
  const err = e as { code?: string; meta?: { target?: string[] | string; driverAdapterError?: { cause?: { table?: string; constraint?: { fields?: string[]; index?: string } } } } };
  if (err?.code !== "P2002") return null;
  const causa = err.meta?.driverAdapterError?.cause;
  // Según el adapter llegan los campos o el nombre del índice (ej. "equipos_patente_key").
  let claves: string[] = causa?.constraint?.fields ?? (Array.isArray(err.meta?.target) ? err.meta.target : []);
  if (!claves.length && causa?.constraint?.index) {
    const interno = causa.constraint.index.replace(new RegExp(`^${causa.table ?? ""}_`), "").replace(/_key$/, "");
    claves = def.campos.map((c) => snake(c.nombre)).filter((sn) => interno === sn || interno.split(/_(?=[a-z])/).length > 1 && `_${interno}_`.includes(`_${sn}_`));
  }
  const errores: Errores = {};
  for (const f of claves) {
    const limpio = f.replace(/"/g, "");
    const campo = def.campos.find((c) => c.nombre === limpio || snake(c.nombre) === limpio);
    if (campo) errores[campo.nombre] = "Ya existe un registro con este valor";
  }
  errores._ = "Ya existe un registro con esos datos";
  return errores;
}
const snake = (s: string) => s.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);

/** Qué le falta a un registro para tener la ficha completa (no bloquea: solo se avisa). */
export function faltantesFicha(def: EntidadDef, reg: Record<string, unknown>, noAplica: Set<string> = new Set()): string[] {
  if (!def.completitud) return [];
  const faltan: string[] = [];
  if (def.completitud.revisar && reg.revisar) faltan.push("revisar: se cargó con datos incompletos (desde un viaje o una importación)");
  for (const c of def.completitud.campos ?? []) {
    if (noAplica.has(c)) continue;
    const v = reg[c];
    if (v === null || v === undefined || v === "") faltan.push(def.campos.find((x) => x.nombre === c)?.etiqueta.toLowerCase() ?? c);
  }
  return faltan;
}

/**
 * FB-221: datos de la ficha que no corresponden pedir a cada registro. Un campo cuyos contratos activos son todos de
 * ganadería no necesita ingeniero agrónomo (su comisión es sobre la cosecha).
 */
export async function noAplicaFicha(def: EntidadDef, ids: number[]): Promise<Map<number, Set<string>>> {
  const m = new Map<number, Set<string>>();
  if (def.slug !== "campos" || !ids.length) return m;
  const ks = await prisma.contratoArrendamiento.findMany({ where: { campoId: { in: ids }, activo: true }, select: { campoId: true, uso: true } });
  for (const id of ids) {
    const deEste = ks.filter((k) => k.campoId === id);
    if (deEste.length && deEste.every((k) => k.uso === "GANADERO")) m.set(id, new Set(["agronomoId"]));
  }
  return m;
}

/** Reglas que necesitan la base y valores calculados antes de guardar. */
async function antesDeGuardar(def: EntidadDef, datos: Datos, actual: Record<string, unknown> | null, errores: Errores) {
  // FB-321: movilidades: el dominio en mayúsculas sin espacios; interno, tipo y estado se completan solos
  if (def.slug === "movilidades") {
    if (typeof datos.patente === "string") datos.patente = datos.patente.toUpperCase().replace(/[\s.-]+/g, "");
    if (!actual) {
      if (!datos.interno && datos.patente) datos.interno = datos.patente;
      if (!datos.tipoId) datos.tipoId = (await prisma.tipoEquipo.findFirst({ where: { categoria: "MOVILIDAD", activo: true }, orderBy: { id: "asc" } }))?.id ?? null;
      if (!datos.tipoId) errores.tipoId = "No hay tipos de movilidad cargados";
      if (!datos.estadoId) datos.estadoId = (await prisma.estadoEquipo.findFirst({ where: { nombre: "Disponible" } }))?.id ?? (await prisma.estadoEquipo.findFirst({ orderBy: { orden: "asc" } }))?.id ?? null;
      if (datos.interno && !errores.interno && (await prisma.equipo.findFirst({ where: { interno: String(datos.interno) } }))) errores.interno = `Ya hay un equipo con el interno ${datos.interno}`;
    } else if (datos.interno === null || datos.interno === "") delete datos.interno;
    if (datos.patente && !errores.patente && (await prisma.equipo.findFirst({ where: { patente: String(datos.patente), ...(actual ? { id: { not: actual.id as number } } : {}) } }))) errores.patente = "Ya hay un equipo con ese dominio";
  }
  // FB-150: el gasto de flota guarda también el código de su categoría (lo usan los cálculos y las importaciones);
  // la categoría nueva toma un código único a partir del nombre (no cambia aunque después se renombre)
  if (def.slug === "gastos-flota" && datos.categoriaId) {
    const c = await prisma.categoriaGastoFlota.findUnique({ where: { id: datos.categoriaId as number } });
    if (c) datos.categoria = c.codigo;
  }
  if (def.slug === "categorias-gasto-flota" && !actual && typeof datos.nombre === "string") datos.codigo = await codigoDesdeNombre(datos.nombre);
  if (def.slug === "siembras" && !errores.loteId && !errores.campaniaId && !errores.cultivoId) {
    const loteId = (datos.loteId ?? actual?.loteId) as number;
    const [lote, campania, cultivo] = await Promise.all([
      prisma.lote.findUnique({ where: { id: loteId }, include: { campo: true } }),
      prisma.campania.findUnique({ where: { id: (datos.campaniaId ?? actual?.campaniaId) as number } }),
      prisma.cultivo.findUnique({ where: { id: (datos.cultivoId ?? actual?.cultivoId) as number } }),
    ]);
    // Uso del lote por período (FB-019): en ningún momento lo sembrado + el ganado puede superar el lote.
    // Cada siembra ocupa desde la siembra hasta que libera el lote (fin de cosecha o fecha estimada).
    if (lote && campania && datos.superficieSembrada !== null && datos.superficieSembrada !== undefined) {
      const siembraId = actual?.id as number | undefined;
      const cosechas = siembraId ? await prisma.cosecha.findMany({ where: { siembraId, activo: true }, select: { fecha: true } }) : [];
      const intervalo = intervaloSiembra({
        superficieSembrada: String(datos.superficieSembrada), fechaSiembra: (datos.fechaSiembra ?? null) as Date | null, fechaFin: (datos.fechaFin ?? null) as Date | null,
        estado: String(datos.estado ?? actual?.estado ?? "PLANIFICADA"), campania, cosechas,
      });
      const err = await validarOcupacion(lote.id, { ha: Number(datos.superficieSembrada), ...intervalo, etiqueta: `${cultivo?.nombre ?? "cultivo"} ${datos.superficieSembrada} ha` }, { siembraId });
      if (err) errores.superficieSembrada = err;
    }
    if (datos.fechaSiembra instanceof Date && datos.fechaFin instanceof Date && datos.fechaFin <= datos.fechaSiembra) errores.fechaFin = "Tiene que ser posterior a la fecha de siembra";
    if (campania?.cultivoId && cultivo && campania.cultivoId !== cultivo.id) errores.cultivoId = `La campaña “${campania.nombre}” es de otro cultivo`;
    if (datos.hectareasCosechadas !== null && datos.hectareasCosechadas !== undefined && Number(datos.hectareasCosechadas) > Number(datos.superficieSembrada))
      errores.hectareasCosechadas = "No puede superar la superficie sembrada";
    if (lote && campania && cultivo) datos.nombre = `${campania.nombre} · ${lote.campo.nombre} · ${lote.nombre} · ${cultivo.nombre}`;
  }
  if (def.slug === "reglas-comision-agricola") {
    const agronomoId = (datos.agronomoId ?? null) as number | null;
    const ag = agronomoId ? await prisma.agronomo.findUnique({ where: { id: agronomoId } }) : null;
    if (ag) datos.beneficiario = ag.nombre;
    else if (!datos.beneficiario && !actual?.beneficiario) errores.beneficiario = "Elegí un ingeniero agrónomo o escribí el beneficiario";
  }
  if (def.slug === "campanias" && !errores.ciclo) {
    const cultivoId = (datos.cultivoId ?? null) as number | null;
    const cultivo = cultivoId ? await prisma.cultivo.findUnique({ where: { id: cultivoId } }) : null;
    if (!datos.nombre) datos.nombre = cultivo ? `${cultivo.nombre} ${datos.ciclo}` : String(datos.ciclo);
  }
  // FB-161: datos de depreciación completos y coherentes
  if (def.slug === "camiones" || def.slug === "acoplados") {
    if (!datos.metodoDepreciacion) datos.metodoDepreciacion = (actual?.metodoDepreciacion as string | undefined) ?? "LINEAL";
    const v = (k: string) => (datos[k] !== undefined ? datos[k] : actual?.[k]) ?? null;
    const algunos = ["fechaIncorporacion", "valorAdquisicion", "vidaUtilMeses"].filter((k) => v(k) !== null && v(k) !== "");
    if (algunos.length && algunos.length < 3) for (const k of ["fechaIncorporacion", "valorAdquisicion", "vidaUtilMeses"]) if (v(k) === null || v(k) === "") errores[k] ??= "Para depreciar hacen falta fecha de incorporación, valor de adquisición y vida útil";
    if (v("valorResidual") !== null && v("valorAdquisicion") !== null && Number(v("valorResidual")) > Number(v("valorAdquisicion"))) errores.valorResidual ??= "No puede superar el valor de adquisición";
    if (v("fechaBaja") instanceof Date && v("fechaIncorporacion") instanceof Date && (v("fechaBaja") as Date) < (v("fechaIncorporacion") as Date)) errores.fechaBaja ??= "Es anterior a la incorporación";
    if (v("motivoBaja") && !v("fechaBaja")) errores.fechaBaja ??= "Indicá la fecha de la baja";
  }
  if (def.slug === "asignaciones-equipo" && datos.hasta instanceof Date) {
    const desde = (datos.desde ?? actual?.desde) as Date | undefined;
    if (desde && datos.hasta < desde) errores.hasta = "Es anterior a «desde»";
  }
  if (def.slug === "camiones" || def.slug === "acoplados") {
    const categoria = def.slug === "camiones" ? "CAMION" : "ACOPLADO";
    // Interno y tipo son opcionales: si faltan se completan solos (el interno se conserva al editar).
    if (!datos.interno) {
      if (actual?.interno) datos.interno = actual.interno as string;
      else {
        const prefijo = categoria === "CAMION" ? "C" : "A";
        const existentes = await prisma.equipo.findMany({ where: { interno: { startsWith: `${prefijo}-` } }, select: { interno: true } });
        const n = existentes.reduce((m, e) => Math.max(m, Number(e.interno.slice(2)) || 0), 0);
        datos.interno = `${prefijo}-${String(n + 1).padStart(3, "0")}`;
      }
    }
    if (!datos.tipoId && !errores.tipoId) {
      const tipo = actual?.tipoId ? { id: actual.tipoId as number } : await prisma.tipoEquipo.findFirst({ where: { categoria, activo: true }, orderBy: { id: "asc" } });
      if (tipo) datos.tipoId = tipo.id;
      else errores.tipoId = "No hay tipos de equipo cargados para esta categoría";
    }
  }
  if (def.slug === "documentos" && !errores.tipoDocumentoId) {
    // El tipo manda: documentos de vehículo, de chofer o de la empresa.
    const tipoId = (datos.tipoDocumentoId ?? actual?.tipoDocumentoId) as number;
    const tipo = await prisma.tipoDocumento.findUnique({ where: { id: tipoId } });
    if (tipo?.aplicaA === "EQUIPO" && !datos.equipoId) errores.equipoId = `${tipo.nombre}: indicá el vehículo o equipo`;
    if (tipo?.aplicaA === "CHOFER" && !datos.choferId) errores.choferId = `${tipo.nombre}: indicá el chofer`;
    if (tipo?.aplicaA === "EQUIPO") datos.choferId = null;
    if (tipo?.aplicaA === "CHOFER") datos.equipoId = null;
    if (tipo?.aplicaA === "EMPRESA") { datos.equipoId = null; datos.choferId = null; }
  }
  if (def.slug === "centros-costo" && typeof datos.codigo === "string") {
    datos.codigo = datos.codigo.trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");
    if (!datos.codigo) errores.codigo = "Código inválido";
  }
  if (def.modelo === "articulo") {
    const tipo = (datos.tipo ?? def.datosFijos?.tipo ?? actual?.tipo) as string | undefined;
    if (actual && datos.tipo && datos.tipo !== actual.tipo) {
      const id = actual.id as number;
      const [movs, items] = await Promise.all([prisma.movimientoStock.count({ where: { articuloId: id } }), prisma.itemOrdenCompra.count({ where: { articuloId: id } })]);
      if (movs || items) errores.tipo = "No se puede cambiar el tipo: el artículo ya tiene movimientos o compras";
    }
    if (tipo === "CUBIERTA") {
      if (!String(datos.medida ?? actual?.medida ?? "").trim()) errores.medida = "Indicá la medida de la cubierta";
      datos.unidad = "UNIDAD";
    }
  }
  if (def.slug === "unidades") {
    // Un tractor o un acoplado forma parte de un solo equipo activo a la vez.
    const id = (actual?.id as number | undefined) ?? 0;
    for (const campo of ["camionId", "acopladoId"] as const) {
      const eq = (datos[campo] ?? null) as number | null;
      if (!eq || errores[campo]) continue;
      const otro = await prisma.unidad.findFirst({ where: { [campo]: eq, activo: true, id: { not: id } } });
      if (otro) errores[campo] = `Ya forma parte del equipo "${otro.nombre}"`;
    }
  }
  if (def.slug === "cosechas") {
    // FB-201: si viene de un ingreso a planta, fecha, toneladas y humedad mandan desde el ingreso
    if (actual?.ingresoPlantaId || actual?.egresoPlantaId) for (const k of ["siembraId", "fecha", "toneladas", "humedad"]) datos[k] = actual[k] as never;
    // FB-232: un precio cambiado a mano queda como manual; si no se tocó el que se puso solo, sigue siendo automático
    const igual = (x: unknown, y: unknown) => (x == null && y == null) || (x != null && y != null && Number(x) === Number(y));
    if (!actual?.precioOrigen || !igual(datos.precioTn, actual.precioTn)) { datos.precioOrigen = null as never; datos.precioDetalle = null as never; }
    const tn = datos.toneladas !== null ? Number(datos.toneladas) : 0;
    datos.ingreso = datos.precioTn !== null && datos.precioTn !== undefined ? (Math.round(tn * Number(datos.precioTn) * 100) / 100).toFixed(2) : "0";
  }
}

/** FB-313: campos que no se pueden repetir (CUIT de fleteros y proveedores, CUIL de choferes), con o sin guiones. */
async function validarUnicos(def: EntidadDef, datos: Datos, actualId: number | null, errores: Errores) {
  for (const c of def.campos) {
    const v = datos[c.nombre];
    if (!c.unico || errores[c.nombre] || v === null || v === undefined || v === "") continue;
    const s = String(v), d = s.replace(/\D/g, "");
    const variantes = c.tipo === "cuit" && d.length === 11 ? [d, `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`] : [s];
    const otro = await delegate(prisma, def.modelo).findFirst({ where: { [c.nombre]: { in: variantes }, ...(actualId ? { id: { not: actualId } } : {}) } }) as Record<string, unknown> | null;
    if (otro) errores[c.nombre] = `${c.unico}${otro.razonSocial ? ` (${otro.razonSocial})` : otro.apellido ? ` (${otro.apellido}, ${otro.nombre})` : ""}`;
  }
}

export async function crear(def: EntidadDef, valores: Valores, usuarioId: number): Promise<ResultadoGuardar> {
  const { datos, errores } = validarEntidad(def, valores, "alta");
  await validarRelaciones(def, datos, null, errores);
  await validarUnicos(def, datos, null, errores);
  await antesDeGuardar(def, datos, null, errores);
  if (Object.keys(errores).length) return { ok: false, errores };
  try {
    const creado = await prisma.$transaction(async (tx) => {
      const reg = await delegate(tx, def.modelo).create({ data: { ...datos, ...(def.datosFijos ?? {}) } });
      await despuesDeCrear(def, reg, usuarioId, tx);
      await auditar({ usuarioId, operacion: "CREAR", modulo: def.slug, registroId: reg.id as number, despues: reg }, tx);
      return reg;
    });
    return { ok: true, id: creado.id as number };
  } catch (e) {
    const eu = errorUnico(e, def);
    if (eu) return { ok: false, errores: eu };
    throw e;
  }
}

export async function actualizar(def: EntidadDef, id: number, valores: Valores, usuarioId: number): Promise<ResultadoGuardar> {
  const actual = await delegate(prisma, def.modelo).findFirst({ where: { id, ...(def.filtroBase ?? {}) } });
  if (!actual) return { ok: false, errores: { _: "Registro inexistente" } };
  const { datos, errores } = validarEntidad(def, valores, "edicion");
  // Un valor de lista que ya estaba guardado (importado o de una versión anterior) no impide editar el resto de la ficha.
  for (const c of def.campos) if (c.tipo === "opcion" && errores[c.nombre] === "Opción inválida" && valores[c.nombre] === actual[c.nombre]) delete errores[c.nombre];
  await validarRelaciones(def, datos, actual, errores);
  await validarUnicos(def, datos, id, errores);
  await antesDeGuardar(def, datos, actual, errores);
  if (Object.keys(errores).length) return { ok: false, errores };
  // Guardar la ficha desde su maestro la da por revisada (alta rápida desde un viaje).
  if (def.completitud?.revisar) datos.revisar = false;
  try {
    await prisma.$transaction(async (tx) => {
      const nuevo = await delegate(tx, def.modelo).update({ where: { id }, data: datos });
      const dif = diferencias(actual, nuevo);
      if (dif.hayCambios) await auditar({ usuarioId, operacion: "EDITAR", modulo: def.slug, registroId: id, antes: dif.antes, despues: dif.despues }, tx);
      if (def.slug === "unidades") await sincronizarAsignacion(tx, actual as never, nuevo as never, usuarioId); // FB-161
    });
    return { ok: true, id };
  } catch (e) {
    const eu = errorUnico(e, def);
    if (eu) return { ok: false, errores: eu };
    throw e;
  }
}

/**
 * Completa SOLO los campos indicados que siguen vacíos en la base (importación sobre registros ya cargados).
 * Lo que ya tiene valor nunca se pisa; los datos viejos del resto de la ficha no se revalidan.
 */
export async function completarVacios(def: EntidadDef, id: number, valores: Valores, campos: string[], usuarioId: number): Promise<ResultadoGuardar & { completados?: string[] }> {
  const actual = await delegate(prisma, def.modelo).findFirst({ where: { id, ...(def.filtroBase ?? {}) } });
  if (!actual) return { ok: false, errores: { _: "Registro inexistente" } };
  const vacios = campos.filter((c) => actual[c] === null || actual[c] === undefined || actual[c] === "");
  const { datos: todos, errores: todosErr } = validarEntidad(def, valores, "edicion");
  const datos: Datos = {}, errores: Errores = {};
  for (const c of vacios) {
    if (todosErr[c]) errores[c] = todosErr[c];
    else if (todos[c] !== undefined && todos[c] !== null) datos[c] = todos[c];
  }
  await validarRelaciones(def, datos, actual, errores);
  if (Object.keys(errores).length) return { ok: false, errores };
  if (!Object.keys(datos).length) return { ok: true, id, completados: [] };
  try {
    await prisma.$transaction(async (tx) => {
      const nuevo = await delegate(tx, def.modelo).update({ where: { id }, data: datos });
      const dif = diferencias(actual, nuevo);
      if (dif.hayCambios) await auditar({ usuarioId, operacion: "EDITAR", modulo: def.slug, registroId: id, antes: dif.antes, despues: dif.despues }, tx);
    });
    return { ok: true, id, completados: Object.keys(datos) };
  } catch (e) {
    const eu = errorUnico(e, def);
    if (eu) return { ok: false, errores: eu };
    throw e;
  }
}

/** Baja/alta lógica. Nunca se borra físicamente. */
export async function cambiarActivo(def: EntidadDef, id: number, activo: boolean, usuarioId: number) {
  const actual = await delegate(prisma, def.modelo).findFirst({ where: { id, ...(def.filtroBase ?? {}) } });
  if (!actual) throw new Error("Registro inexistente");
  if (actual.activo === activo) return;
  await prisma.$transaction(async (tx) => {
    const nuevo = await delegate(tx, def.modelo).update({ where: { id }, data: { activo } });
    await auditar({ usuarioId, operacion: activo ? "ACTIVAR" : "DESACTIVAR", modulo: def.slug, registroId: id, antes: { activo: !activo }, despues: { activo } }, tx);
    if (def.slug === "unidades") await sincronizarAsignacion(tx, actual as never, nuevo as never, usuarioId); // FB-161
  });
}

async function despuesDeCrear(def: EntidadDef, reg: Record<string, unknown>, usuarioId: number, tx: Tx) {
  // FB-161: historial de qué acoplado lleva cada tractor
  if (def.slug === "unidades") await sincronizarAsignacion(tx, null, reg as never, usuarioId);
  if (def.modelo === "equipo") {
    await tx.historialEstadoEquipo.create({
      data: { equipoId: reg.id as number, estadoId: reg.estadoId as number, desde: new Date(), motivo: "Alta del equipo", usuarioId },
    });
  }
}
