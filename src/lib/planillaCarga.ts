// Planilla de carga para la empresa (FB-023): un Excel con una hoja por cada dato a cargar (con los mismos títulos
// que la importación y listas desplegables con los datos reales del ERP), la hoja de campos y lotes ya completada con
// lo cargado, y una hoja con las fichas que están incompletas. Cada hoja se vuelve a subir en Importar.
import { prisma } from "./db";
import { obtenerEntidad } from "./entidades/catalogo";
import { faltantesFicha, opcionesRelaciones } from "./entidades/servicio";
import { camposImportables, camposVehiculos } from "./importacion";
import { fichasIncompletas } from "./flota/ficha";
import { COLUMNAS_EXPORTACION, exportarCamposLotes } from "./agro/importarCampos";
import { crearXlsx, type Hoja } from "./xlsx";
import type { CampoDef, EntidadDef } from "./entidades/tipos";

/** Hojas de la planilla y la entidad que importa cada una (el nombre de la hoja es el que busca Importar). */
export const HOJAS_CARGA: { hoja: string; slug: string }[] = [
  { hoja: "Campos y lotes", slug: "campos" },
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
  { hoja: "Reglas comisión choferes", slug: "reglas-comision-chofer" },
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

async function hojaEntidad(nombre: string, def: EntidadDef, campos: { nombre: string; etiqueta: string; requerido: boolean }[], defsRel: EntidadDef[]): Promise<Hoja> {
  const rel: Record<string, { etiqueta: string }[]> = {};
  for (const d of defsRel) Object.assign(rel, await opcionesRelaciones(d));
  const defCampo = (n: string) => defsRel.flatMap((d) => d.campos).find((c) => c.nombre === n);
  const listas = campos.map((c, i) => {
    const dc = defCampo(c.nombre);
    const opciones = dc?.tipo === "opcion" ? dc.opciones?.map((o) => o.etiqueta) ?? [] : dc?.tipo === "relacion" ? (rel[c.nombre] ?? []).map((o) => o.etiqueta) : dc?.tipo === "booleano" ? ["Sí", "No"] : c.nombre === "__vehiculo" ? ["Tractor", "Acoplado"] : [];
    return { columna: i, opciones: [...new Set(opciones)].slice(0, 1500) };
  }).filter((l) => l.opciones.length);
  return {
    nombre, titulos: true, ayuda: true,
    filas: [
      campos.map((c) => `${c.etiqueta}${c.requerido ? " *" : ""}`),
      campos.map((c) => { const dc = defCampo(c.nombre); return `(${c.nombre === "__vehiculo" ? "Tractor o Acoplado" : dc ? ayudaDe(dc) || "texto" : "texto"}) — borrar esta fila`; }),
    ],
    anchos: campos.map((c) => Math.min(40, Math.max(14, c.etiqueta.length + 4))),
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
    for (const r of regs) {
      const faltan = faltantesFicha(def, r);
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
      ["1. Cada hoja es un tipo de dato (clientes, choferes, campos y lotes…). Completá solo las hojas que necesites; las demás se pueden dejar vacías."],
      ["2. Una fila por registro. Los títulos con * son obligatorios. La segunda fila (gris) es de ayuda: se puede dejar o borrar, el ERP la ignora."],
      ["3. En las columnas con lista, elegí el valor de la lista. Fechas en formato dd/mm/aaaa, números sin símbolos (ej. 1234,5)."],
      ["4. La hoja «Campos y lotes» ya trae lo cargado: agregá filas con los lotes que faltan (una por lote y cultivo). Lo existente no se duplica."],
      ["5. Si no tenés un dato, dejalo vacío: la ficha se crea igual cuando se puede y queda marcada para completar."],
      [""],
      ["Cómo importarla en el ERP"],
      ["Entrá al módulo que corresponde → Importar → subí ESTE MISMO ARCHIVO: el ERP toma solo la hoja de ese módulo (ej. en Clientes → Importar lee la hoja «Clientes»). Vas a ver una vista previa con los errores antes de guardar."],
      ["Orden recomendado: Ingenieros agrónomos → Campos y lotes → Clientes → Proveedores → Choferes → Tractores y acoplados → Equipos → el resto."],
      [""],
      ["La hoja «Fichas incompletas» lista lo que ya está cargado pero le faltan datos: eso se completa directamente en el ERP (no se importa)."],
    ],
  }];
  // Campos y lotes: con lo ya cargado (reimportarlo no duplica)
  const cultivos = (await prisma.cultivo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } })).map((c) => c.nombre);
  const agronomos = (await prisma.agronomo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } })).map((a) => a.nombre);
  const idx = (t: string) => COLUMNAS_EXPORTACION.indexOf(t);
  hojas.push({
    nombre: "Campos y lotes", titulos: true, ayuda: true, anchos: COLUMNAS_EXPORTACION.map((t) => Math.max(14, t.length + 4)),
    filas: [
      COLUMNAS_EXPORTACION,
      COLUMNAS_EXPORTACION.map((t) => `(${({ Campo: "Nombre del campo", Lote: "Número o nombre", "Hectáreas": "Ha del lote", "Propio / arrendado": "Propio o Arrendado", "Vencimiento contrato": "dd/mm/aaaa", Cultivo: "Ej. Trigo", "Ha cultivo": "Si no es todo el lote", "Campaña": "Ej. 2026/2027", "Ha ganado": "Ha con ganado", "Ganado desde": "dd/mm/aaaa" } as Record<string, string>)[t] ?? "texto"}) — borrar esta fila`),
      ...(await exportarCamposLotes(hoy)),
    ],
    listas: [
      { columna: idx("Propio / arrendado"), opciones: ["Propio", "Arrendado"] },
      { columna: idx("Cultivo"), opciones: cultivos },
      { columna: idx("Ing. agrónomo"), opciones: agronomos },
    ],
  });
  for (const { hoja, slug } of HOJAS_CARGA.slice(1)) {
    if (slug === "vehiculos") {
      const cam = obtenerEntidad("camiones")!, aco = obtenerEntidad("acoplados")!;
      hojas.push(await hojaEntidad(hoja, cam, camposVehiculos(cam, aco), [cam, aco]));
      continue;
    }
    const def = obtenerEntidad(slug);
    if (!def) continue;
    const campos = camposImportables(def).map((c) => ({ nombre: c.nombre, etiqueta: c.etiqueta, requerido: !!c.requerido }));
    hojas.push(await hojaEntidad(hoja, def, campos, [def]));
  }
  const pend = await pendientes();
  hojas.push({ nombre: "Fichas incompletas", titulos: true, anchos: [26, 40, 70], filas: [["Tipo", "Registro", "Le falta"], ...(pend.length ? pend : [["—", "No hay fichas incompletas", ""]])] });
  return crearXlsx(hojas);
}
