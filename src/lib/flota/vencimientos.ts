// Tablero único de vencimientos: documentos, licencias, contratos de campos, mantenimientos e insumos.
import { prisma } from "../db";
import { diasHasta, fecha } from "../formato";
import { nivelVencimiento, proximoMantenimiento, type NivelAlerta } from "./calculos";
import { ultimosPorServicio } from "./mantenimiento";
import { CATEGORIA_A_SLUG } from "./estados";
import { parametroNumero } from "../viajes/consultas";

export interface Vencimiento {
  origen: string;
  titulo: string;
  detalle: string;
  fecha: Date | null;
  dias: number | null;
  nivel: NivelAlerta;
  href: string;
}

export async function umbralesAviso(): Promise<number[]> {
  const p = await prisma.parametro.findUnique({ where: { clave: "ALERTA_VENCIMIENTO_DIAS" } });
  const v = (p?.valor ?? "30,15,7").split(",").map((x) => Number(x.trim())).filter((n) => Number.isFinite(n) && n >= 0);
  return v.length === 3 ? v : [30, 15, 7];
}

export async function vencimientos(): Promise<Vencimiento[]> {
  const umbrales = await umbralesAviso();
  const limite = new Date(Date.now() + Math.max(...umbrales) * 86400000);
  const lista: Vencimiento[] = [];
  const agregar = (v: Omit<Vencimiento, "dias" | "nivel">) => {
    const dias = diasHasta(v.fecha);
    const nivel = nivelVencimiento(dias, umbrales);
    if (nivel) lista.push({ ...v, dias, nivel });
  };
  // Documentos: solo el más reciente de cada tipo por equipo/chofer (renovar = cargar uno nuevo)
  const docs = await prisma.documento.findMany({ where: { activo: true }, include: { tipoDocumento: true, equipo: true, chofer: true }, orderBy: { vencimiento: "desc" } });
  const vistos = new Set<string>();
  for (const x of docs) {
    const k = `${x.tipoDocumentoId}|${x.equipoId}|${x.choferId}`;
    if (vistos.has(k)) continue;
    vistos.add(k);
    const quien = x.equipo ? `${x.equipo.interno}${x.equipo.patente ? ` (${x.equipo.patente})` : ""}` : x.chofer ? `${x.chofer.apellido}, ${x.chofer.nombre}` : "Empresa";
    agregar({ origen: "Documentación", titulo: `${x.tipoDocumento.nombre} · ${quien}`, detalle: `N° ${x.numero ?? "—"} · vence ${fecha(x.vencimiento)}`, fecha: x.vencimiento, href: `/documentos/${x.id}` });
  }
  for (const c of await prisma.chofer.findMany({ where: { activo: true, licenciaVencimiento: { lte: limite } } }))
    agregar({ origen: "Licencias", titulo: `Licencia de ${c.nombre} ${c.apellido}`, detalle: `Categoría ${c.licenciaCategoria ?? "—"} · vence ${fecha(c.licenciaVencimiento)}`, fecha: c.licenciaVencimiento, href: `/choferes/${c.id}` });
  // FB-181: el vencimiento está en cada contrato de arrendamiento del campo
  for (const k of await prisma.contratoArrendamiento.findMany({ where: { activo: true, vencimiento: { not: null, lte: limite }, campo: { activo: true, tenencia: "ALQUILADO" } }, include: { campo: { select: { nombre: true } } } }))
    agregar({ origen: "Contratos", titulo: `Contrato del campo ${k.campo.nombre}${k.arrendador ? ` (${k.arrendador})` : ""}`, detalle: `vence ${fecha(k.vencimiento)}`, fecha: k.vencimiento, href: `/campos/${k.campoId}#contratos` });
  for (const m of await prisma.movimientoStock.findMany({ where: { tipo: "INGRESO", vencimiento: { not: null, lte: limite }, articulo: { activo: true } }, include: { articulo: true } }))
    agregar({ origen: "Insumos", titulo: `${m.articulo.nombre}`, detalle: `lote ${m.loteProveedor ?? "—"} · vence ${fecha(m.vencimiento)}`, fecha: m.vencimiento, href: `/stock?articulo=${m.articuloId}` });
  // Mantenimientos por fecha, km u horas
  const margen = { dias: umbrales[0], km: await parametroNumero("MANTENIMIENTO_AVISO_KM", 2000), horas: 50 };
  for (const m of await ultimosPorServicio()) {
    const p = proximoMantenimiento(m, { hoy: new Date(), km: m.equipo.kilometros, horas: m.equipo.horas }, margen);
    if (!p) continue;
    // Los días solo se muestran si el aviso es por fecha (si es por km u horas, no aplican).
    const porFecha = p.motivos.some((x) => /días/.test(x.texto));
    const dias = porFecha && m.proximaFecha ? diasHasta(m.proximaFecha) : null;
    lista.push({
      origen: "Mantenimiento", titulo: `${m.servicio} · ${m.equipo.interno}`, detalle: p.motivos.map((x) => x.texto).join(" · "), fecha: m.proximaFecha, dias,
      nivel: p.vencido ? "VENCIDO" : nivelVencimiento(dias, umbrales) ?? "PROXIMO", href: `/${CATEGORIA_A_SLUG[m.equipo.categoria]}/${m.equipoId}`,
    });
  }
  const orden: Record<string, number> = { VENCIDO: 0, URGENTE: 1, PROXIMO: 2, AVISO: 3 };
  return lista.sort((a, b) => orden[a.nivel!] - orden[b.nivel!] || (a.dias ?? 9999) - (b.dias ?? 9999));
}
