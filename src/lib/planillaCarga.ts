// Planilla de carga para la empresa (FB-023): un Excel con una hoja por cada dato a cargar (con los mismos títulos
// que la importación y listas desplegables con los datos reales del ERP), la hoja de campos y lotes ya completada con
// lo cargado, y una hoja con las fichas que están incompletas. Cada hoja se vuelve a subir en Importar.
import { prisma } from "./db";
import { obtenerEntidad } from "./entidades/catalogo";
import { faltantesFicha, listar, noAplicaFicha, opcionesRelaciones } from "./entidades/servicio";
import { camposImportables, camposVehiculos, textoImportable } from "./importacion";
import { fichasIncompletas } from "./flota/ficha";
import { COLUMNAS_CAMPOS, COLUMNAS_LOTES, exportarCampos, exportarLotes } from "./agro/importarCamposLotes";
import { crearXlsx, type Hoja, type ValorCelda } from "./xlsx";
import type { CampoDef, EntidadDef } from "./entidades/tipos";

/** Hojas de la planilla y la entidad que importa cada una (el nombre de la hoja es el que busca Importar). */
export const HOJAS_CARGA: { hoja: string; slug: string }[] = [
  { hoja: "Campos", slug: "campos" },
  { hoja: "Lotes por campaña", slug: "lotes" },
  { hoja: "Ingenieros agrónomos", slug: "agronomos" },
  { hoja: "Clientes", slug: "clientes" },
  { hoja: "Proveedores", slug: "proveedores" },
  { hoja: "Choferes", slug: "choferes" },
  { hoja: "Tractores y acoplados", slug: "vehiculos" },
  { hoja: "Equipos (tractor + acoplado)", slug: "unidades" },
  { hoja: "Maquinaria y otros equipos", slug: "equipos" },
  { hoja: "Orígenes y destinos", slug: "lugares" },
  { hoja: "Artículos", slug: "articulos" },
  { hoja: "Depósitos", slug: "depositos" },
  { hoja: "Cajas y bancos", slug: "cuentas-tesoreria" },
  { hoja: "Documentación", slug: "documentos" },
];

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Nombre de hoja que corresponde a una entidad al importar (o null si la planilla no tiene esa hoja). */
export function hojaDe(slug: string): string | null { return HOJAS_CARGA.find((h) => h.slug === slug)?.hoja ?? null; }
export const mismaHoja = (a: string, b: string) => norm(a) === norm(b);

function ayudaDe(c: CampoDef): string {
  if (c.tipo === "opcion") return `Elegí de la lista`;
  if (c.tipo === "relacion") return "Elegí de la lista (nombre en el ERP)";
  if (c.tipo === "fecha") return "dd/mm/aaaa";
  if (c.tipo === "booleano") return "Sí / No";
  if (["decimal", "dinero", "porcentaje", "entero"].includes(c.tipo)) return "Número";
  return c.placeholder ?? c.ayuda ?? "";
}

const LE_FALTA = "Le falta (no se importa)";

/**
 * Hoja de una entidad: títulos, fila de ayuda y TODO lo ya cargado (activo), con las celdas que faltan en amarillo
 * y una última columna con lo que le falta a cada ficha. Reimportarla no duplica: solo completa lo vacío.
 */
async function hojaEntidad(nombre: string, defs: EntidadDef[], campos: { nombre: string; etiqueta: string; requerido: boolean }[]): Promise<Hoja> {
  const rel: Record<string, { etiqueta: string }[]> = {};
  for (const d of defs) Object.assign(rel, await opcionesRelaciones(d));
  const defCampo = (n: string, d?: EntidadDef) => (d ? [d] : defs).flatMap((x) => x.campos).find((c) => c.nombre === n);
  const listas = campos.map((c, i) => {
    const dc = defCampo(c.nombre);
    const opciones = dc?.tipo === "opcion" ? dc.opciones?.map((o) => o.etiqueta) ?? [] : dc?.tipo === "relacion" ? (rel[c.nombre] ?? []).map((o) => o.etiqueta) : dc?.tipo === "booleano" ? ["Sí", "No"] : c.nombre === "__vehiculo" ? ["Tractor", "Acoplado"] : [];
    return { columna: i, opciones: [...new Set(opciones)].slice(0, 1500) };
  }).filter((l) => l.opciones.length);
  const filas: ValorCelda[][] = [
    [...campos.map((c) => `${c.etiqueta}${c.requerido ? " *" : ""}`), LE_FALTA],
    [...campos.map((c) => { const dc = defCampo(c.nombre); return `(${c.nombre === "__vehiculo" ? "Tractor o Acoplado" : dc ? ayudaDe(dc) || "texto" : "texto"}) — borrar esta fila`; }), "(lo completa el ERP)"],
  ];
  const resaltar = new Set<string>();
  for (const def of defs) {
    const regs = (await listar(def, { estado: "activos", porPagina: 5000 })).filas as Record<string, unknown>[];
    const flota = def.slug === "camiones" || def.slug === "acoplados" ? await fichasIncompletas(regs.map((r) => r.id as number)) : null;
    const importantes = new Set([...def.campos.filter((c) => c.requerido).map((c) => c.nombre), ...(def.completitud?.campos ?? [])]);
    const na = await noAplicaFicha(def, regs.map((r) => r.id as number)); // FB-221
    for (const reg of regs) {
      const fila = campos.map((c) => (c.nombre === "__vehiculo" ? (def.slug === "camiones" ? "Tractor" : "Acoplado") : (() => { const dc = defCampo(c.nombre, def); return dc ? textoImportable(dc, reg) : ""; })()));
      const noAp = na.get(reg.id as number) ?? new Set<string>();
      const falta = (c: { nombre: string }, i: number) => importantes.has(c.nombre) && !noAp.has(c.nombre) && fila[i] === "";
      const faltan = [...campos.filter(falta).map((c) => c.etiqueta.toLowerCase()), ...faltantesFicha(def, reg, noAp).map((x) => (x.startsWith("revisar") ? "revisar la ficha" : x)), ...(flota?.get(reg.id as number) ?? [])];
      campos.forEach((c, i) => { if (falta(c, i)) resaltar.add(`${filas.length},${i}`); });
      filas.push([...fila, [...new Set(faltan)].join(", ")]);
    }
  }
  return {
    nombre, titulos: true, ayuda: true, filas, resaltar,
    anchos: [...campos.map((c) => Math.min(40, Math.max(14, c.etiqueta.length + 4))), 50],
    listas,
  };
}

/** Fichas cargadas a las que les faltan datos (para completarlas en el ERP, no se reimportan). */
async function pendientes(): Promise<(string | number)[][]> {
  const filas: (string | number)[][] = [];
  for (const slug of ["campos", "lotes", "agronomos", "clientes", "lugares", "productos-carga", "choferes"]) {
    const def = obtenerEntidad(slug);
    if (!def?.completitud) continue;
    const regs = await (prisma as unknown as Record<string, { findMany: (a: unknown) => Promise<Record<string, unknown>[]> }>)[def.modelo].findMany({ where: { activo: true, ...(def.filtroBase ?? {}) }, include: slug === "lotes" ? { campo: true } : undefined, take: 3000 });
    const na = await noAplicaFicha(def, regs.map((r) => r.id as number)); // FB-221
    for (const r of regs) {
      const faltan = faltantesFicha(def, r, na.get(r.id as number));
      if (faltan.length) filas.push([def.titulo, slug === "lotes" ? `${(r.campo as { nombre: string }).nombre} · lote ${r.nombre}` : String(r[def.etiqueta[0]] ?? r.id), faltan.join(", ")]);
    }
  }
  const vehiculos = await prisma.equipo.findMany({ where: { activo: true, categoria: { in: ["CAMION", "ACOPLADO"] } }, select: { id: true, patente: true, interno: true, categoria: true } });
  const inc = await fichasIncompletas(vehiculos.map((v) => v.id));
  for (const v of vehiculos) { const f = inc.get(v.id); if (f?.length) filas.push([v.categoria === "CAMION" ? "Tractores" : "Acoplados", v.patente ?? v.interno, f.join(", ")]); }
  return filas;
}

export async function planillaDeCarga(hoy = new Date()): Promise<Buffer> {
  const hojas: Hoja[] = [{
    nombre: "Instrucciones", ajustarTexto: true, anchos: [110],
    filas: [
      ["PLANILLA DE CARGA — Campo Fértil"],
      [`Generada el ${hoy.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })} desde el ERP. Las listas desplegables tienen los datos cargados en el ERP a esa fecha.`],
      [""],
      ["Cómo completarla"],
      ["1. Cada hoja es un tipo de dato (clientes, choferes, campos y lotes…) y ya trae TODO lo que está cargado en el ERP. Las celdas en AMARILLO son datos que faltan, y la última columna «Le falta» resume lo pendiente de cada ficha."],
      ["2. Completá las celdas vacías y agregá abajo, una fila por registro, lo que todavía no está cargado. Los títulos con * son obligatorios. La segunda fila (gris) es de ayuda: se puede dejar o borrar, el ERP la ignora."],
      ["   Importante: al importar, lo ya cargado NO se pisa. Solo se completan los datos vacíos. Para corregir un dato que ya tiene valor, hacelo en la ficha del ERP (el ERP avisa cuando el archivo trae un valor distinto)."],
      ["3. En las columnas con lista, elegí el valor de la lista. Fechas en formato dd/mm/aaaa, números sin símbolos (ej. 1234,5)."],
      ["4. Campos: la hoja «Campos» es solo el campo con su arrendamiento (en un campo propio, el valor estimado). La hoja «Lotes por campaña» lleva una fila por lote y campaña (Agricultura con su cultivo, o Ganadería). Lo existente no se duplica: se actualiza con lo del archivo."],
      ["5. Si no tenés un dato, dejalo vacío: la ficha se crea igual cuando se puede y queda marcada para completar. Los registros se reconocen por patente, CUIT/CUIL o nombre: no cambies esos datos en las filas ya cargadas."],
      [""],
      ["Cómo importarla en el ERP"],
      ["Entrá al módulo que corresponde → Importar → subí ESTE MISMO ARCHIVO: el ERP toma solo la hoja de ese módulo (ej. en Clientes → Importar lee la hoja «Clientes»). Vas a ver una vista previa que dice, fila por fila, si es nuevo, qué datos completa o si no cambia nada, y los errores antes de guardar."],
      ["Orden recomendado: Ingenieros agrónomos → Campos → Lotes por campaña → Clientes → Proveedores → Choferes → Tractores y acoplados → Equipos → el resto."],
      [""],
      ["La hoja «Fichas incompletas» lista lo que ya está cargado pero le faltan datos: eso se completa directamente en el ERP (no se importa)."],
    ],
  }];
  // Campos (con su arrendamiento) y lotes por campaña, con lo ya cargado (reimportarlos no duplica) (FB-080)
  const cultivos = (await prisma.cultivo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } })).map((c) => c.nombre);
  const agronomos = (await prisma.agronomo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } })).map((a) => a.nombre);
  const ayudaCampos: Record<string, string> = { Campo: "Nombre del campo", "Hectáreas totales": "Total del campo", Tenencia: "Propio o Alquilado", "Inicio contrato": "dd/mm/aaaa", "Vencimiento contrato": "dd/mm/aaaa", "Forma del arrendamiento": "Monto, grano o carne por ha", Moneda: "Solo monto por ha", "Valor por ha": "Monto, quintales o kg por ha", Grano: "Solo grano por ha" };
  hojas.push({
    nombre: "Campos", titulos: true, ayuda: true, anchos: COLUMNAS_CAMPOS.map((t) => Math.max(14, t.length + 4)),
    filas: [COLUMNAS_CAMPOS, COLUMNAS_CAMPOS.map((t) => `(${ayudaCampos[t] ?? "texto"}) — borrar esta fila`), ...(await exportarCampos())],
    listas: [
      { columna: COLUMNAS_CAMPOS.indexOf("Tenencia"), opciones: ["Propio", "Alquilado"] },
      { columna: COLUMNAS_CAMPOS.indexOf("Forma del arrendamiento"), opciones: ["Monto por ha", "Grano por ha", "Kilos de carne por ha"] },
      { columna: COLUMNAS_CAMPOS.indexOf("Moneda"), opciones: ["Pesos", "USD"] },
      { columna: COLUMNAS_CAMPOS.indexOf("Grano"), opciones: ["Soja", "Maíz", "Trigo", "Girasol", "Sorgo"] },
      { columna: COLUMNAS_CAMPOS.indexOf("Ingeniero agrónomo"), opciones: agronomos },
    ],
  });
  const ayudaLotes: Record<string, string> = { "Campaña": "Ej. 2026/2027", Campo: "Tiene que estar en «Campos»", Lote: "Número o nombre", "Hectáreas": "Del uso en esa campaña", Uso: "Agricultura o Ganadería", Cultivo: "Solo agricultura" };
  hojas.push({
    nombre: "Lotes por campaña", titulos: true, ayuda: true, anchos: COLUMNAS_LOTES.map((t) => Math.max(14, t.length + 4)),
    filas: [COLUMNAS_LOTES, COLUMNAS_LOTES.map((t) => `(${ayudaLotes[t] ?? "texto"}) — borrar esta fila`), ...(await exportarLotes())],
    listas: [
      { columna: COLUMNAS_LOTES.indexOf("Uso"), opciones: ["Agricultura", "Ganadería"] },
      { columna: COLUMNAS_LOTES.indexOf("Cultivo"), opciones: cultivos },
    ],
  });
  for (const { hoja, slug } of HOJAS_CARGA.slice(2)) {
    if (slug === "vehiculos") {
      const cam = obtenerEntidad("camiones")!, aco = obtenerEntidad("acoplados")!;
      hojas.push(await hojaEntidad(hoja, [cam, aco], camposVehiculos(cam, aco)));
      continue;
    }
    const def = obtenerEntidad(slug);
    if (!def) continue;
    const campos = camposImportables(def).map((c) => ({ nombre: c.nombre, etiqueta: c.etiqueta, requerido: !!c.requerido }));
    hojas.push(await hojaEntidad(hoja, [def], campos));
  }
  const pend = await pendientes();
  hojas.push({ nombre: "Fichas incompletas", titulos: true, anchos: [26, 40, 70], filas: [["Tipo", "Registro", "Le falta"], ...(pend.length ? pend : [["—", "No hay fichas incompletas", ""]])] });
  return crearXlsx(hojas);
}
