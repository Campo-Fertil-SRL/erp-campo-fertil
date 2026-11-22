// Centro de alertas (Etapa 9): todas las alertas del sistema en un solo lugar, con categoría, nivel y enlace.
// Cada categoría se muestra solo a quien tiene el permiso del módulo correspondiente. Se calculan al momento
// (no se guardan): desaparecen solas cuando se resuelve lo que las origina.
import { prisma } from "./db";
import { tienePermiso } from "./auth-core";
import { fecha, num, pesos } from "./formato";
import { alertasTransporte, parametroNumero } from "./viajes/consultas";
import { vencimientos } from "./flota/vencimientos";
import { consumosPorEquipo } from "./flota/consultas";
import { fichasIncompletas } from "./flota/ficha";
import { CATEGORIA_A_SLUG } from "./flota/estados";
import { reposicion } from "./compras/ordenes";
import { numeroOrden } from "./compras/calculos";
import { pendientesVenta } from "./finanzas/ventas";
import { pendientesCompra } from "./finanzas/proveedores";
import { nombreComprobante } from "./finanzas/calculos";
import { estadoBackups } from "./backups";
import { ayerAr, camposSinParte } from "./agro/partesHacienda";
import { diferenciasSinRevisar } from "./agro/stockHacienda";

export type NivelAlerta = "critica" | "alta" | "media" | "info";
export const NIVELES: Record<NivelAlerta, { nombre: string; color: string; orden: number }> = {
  critica: { nombre: "Crítica", color: "red", orden: 0 },
  alta: { nombre: "Alta", color: "orange", orden: 1 },
  media: { nombre: "Media", color: "amber", orden: 2 },
  info: { nombre: "Aviso", color: "gray", orden: 3 },
};

export const CATEGORIAS = {
  VENCIMIENTOS: { nombre: "Vencimientos y documentos", permiso: "documentacion.ver" },
  MANTENIMIENTO: { nombre: "Mantenimiento", permiso: "mantenimiento.ver" },
  CUBIERTAS: { nombre: "Cubiertas", permiso: "cubiertas.ver" },
  FLOTA: { nombre: "Flota", permiso: ["unidades.ver", "camiones.ver", "combustible.ver"] },
  RETORNOS: { nombre: "Retornos", permiso: "viajes.ver" },
  LIQUIDACIONES: { nombre: "Liquidaciones", permiso: "liquidaciones.ver" },
  STOCK: { nombre: "Stock y compras", permiso: ["stock.ver", "compras.ver"] },
  COBRAR: { nombre: "Cuentas por cobrar", permiso: "cuentas_corrientes.ver" },
  PAGAR: { nombre: "Cuentas por pagar", permiso: "cuentas_corrientes.ver" },
  DATOS: { nombre: "Fichas para completar", permiso: ["clientes.ver", "lugares.ver", "camiones.ver", "campos.ver"] },
  SISTEMA: { nombre: "Sistema y backups", permiso: "configuracion.ver" },
  LOTES: { nombre: "Uso de los lotes", permiso: ["siembras.ver", "campos.ver"] },
  HACIENDA: { nombre: "Partes de hacienda", permiso: "partes_hacienda.ver" },
} as const;
export type CategoriaAlerta = keyof typeof CATEGORIAS;

export interface Alerta { categoria: CategoriaAlerta; nivel: NivelAlerta; texto: string; href: string }

const NIVEL_VENCIMIENTO: Record<string, NivelAlerta> = { VENCIDO: "critica", URGENTE: "alta", PROXIMO: "media", AVISO: "info" };
const hoyUtc = () => new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
const patente = (e: { patente?: string | null; interno: string }) => e.patente ?? e.interno;

/** Alertas visibles para un usuario (según sus permisos), de la más grave a la más leve. */
export async function obtenerAlertas(u: { permisos: string[] }): Promise<Alerta[]> {
  const puede = (c: CategoriaAlerta) => tienePermiso(u, CATEGORIAS[c].permiso as string | string[]);
  const lista: Alerta[] = [];
  const hoy = hoyUtc();
  const tareas: Promise<void>[] = [];
  const agregar = (f: () => Promise<void>) => tareas.push(f());

  // Vencimientos (documentos, licencias, contratos, insumos) y mantenimientos por fecha/km/horas
  if (puede("VENCIMIENTOS") || puede("MANTENIMIENTO")) agregar(async () => {
    for (const v of await vencimientos()) {
      const cat: CategoriaAlerta = v.origen === "Mantenimiento" ? "MANTENIMIENTO" : v.origen === "Insumos" ? "STOCK" : "VENCIMIENTOS";
      if (!puede(cat) || !v.nivel) continue;
      lista.push({ categoria: cat, nivel: NIVEL_VENCIMIENTO[v.nivel] ?? "info", texto: `${v.origen === "Mantenimiento" ? "Service" : v.origen}: ${v.titulo} — ${v.detalle}`, href: v.href });
    }
  });

  // Flota: equipos parados, consumo anormal, fichas incompletas
  if (puede("FLOTA")) agregar(async () => {
    const [diasAlerta, parados, consumos, incompletas] = await Promise.all([
      parametroNumero("DIAS_PARADO_ALERTA", 2),
      prisma.historialEstadoEquipo.findMany({ where: { hasta: null, estado: { cuentaParado: true }, equipo: { activo: true } }, include: { equipo: true, estado: true } }),
      consumosPorEquipo(),
      fichasIncompletas(),
    ]);
    for (const h of parados) {
      const dias = Math.floor((Date.now() - h.desde.getTime()) / 86400000);
      if (dias < diasAlerta) continue;
      lista.push({ categoria: "FLOTA", nivel: dias >= diasAlerta * 2 ? "alta" : "media", texto: `${patente(h.equipo)} lleva ${dias} día${dias === 1 ? "" : "s"} en estado “${h.estado.nombre}”`, href: `/${CATEGORIA_A_SLUG[h.equipo.categoria]}/${h.equipo.id}` });
    }
    const hace60 = Date.now() - 60 * 86400000;
    for (const c of consumos) for (const a of c.anormales.filter((x) => x.fecha.getTime() >= hace60))
      lista.push({ categoria: "FLOTA", nivel: "media", texto: `Consumo anormal de ${patente(c.equipo)}: ${num(a.litrosCada100.toString())} l/100 km (${num(a.desvioPorc.toString())} % sobre su promedio)`, href: `/flota/combustible?equipo=${c.equipo.id}` });
    if (incompletas.size) lista.push({ categoria: "DATOS", nivel: "info", texto: `${incompletas.size} tractor(es)/acoplado(s) con la ficha incompleta (chofer, km, equipo o documentos)`, href: "/flota?solapa=vehiculos" });
  });

  // Cubiertas: muchos km desde que se instaló, o retiradas / en reparación sin volver
  if (puede("CUBIERTAS")) agregar(async () => {
    const kmRevision = await parametroNumero("CUBIERTA_KM_REVISION", 80000);
    const [instaladas, fuera] = await Promise.all([
      prisma.cubierta.findMany({ where: { estado: "INSTALADA" }, include: { equipo: true, instalaciones: { where: { fechaRetiro: null }, orderBy: { id: "desc" }, take: 1 } } }),
      prisma.cubierta.findMany({ where: { estado: { in: ["RETIRADA", "REPARACION", "RECAPADO"] } }, include: { eventos: { orderBy: { fecha: "desc" }, take: 1 } } }),
    ]);
    for (const c of instaladas) {
      const inst = c.instalaciones[0];
      if (!inst || !c.equipo?.kilometros) continue;
      const km = c.kmAcumulados + (c.equipo.kilometros - inst.kmInstalacion);
      if (km >= kmRevision) lista.push({ categoria: "CUBIERTAS", nivel: km >= kmRevision * 1.2 ? "alta" : "media", texto: `Cubierta ${c.codigo} (${patente(c.equipo)} · ${c.posicion}) requiere revisión: ${num(km)} km recorridos`, href: `/flota/cubiertas?cubierta=${c.id}` });
    }
    for (const c of fuera) {
      const desde = c.eventos[0]?.fecha;
      const dias = desde ? Math.floor((hoy.getTime() - desde.getTime()) / 86400000) : 0;
      const limite = c.estado === "RETIRADA" ? 15 : 30;
      if (dias >= limite) lista.push({ categoria: "CUBIERTAS", nivel: "media", texto: `Cubierta ${c.codigo} lleva ${dias} días ${c.estado === "RETIRADA" ? "retirada sin destino (instalar, reparar, recapar o dar de baja)" : c.estado === "REPARACION" ? "en reparación" : "en recapado"}`, href: `/flota/cubiertas?cubierta=${c.id}` });
    }
  });

  // Retornos pendientes (equipos propios)
  if (puede("RETORNOS")) agregar(async () => {
    const t = await alertasTransporte();
    for (const a of t.sinRetorno) lista.push({ categoria: "RETORNOS", nivel: "alta", texto: a.texto, href: `/viajes/${a.id}` });
  });

  // Liquidaciones: choferes con viajes finalizados sin liquidar
  if (puede("LIQUIDACIONES")) agregar(async () => {
    const sin = await prisma.viaje.groupBy({ by: ["choferId"], where: { estado: "FINALIZADO", tipoTransporte: "PROPIO", liquidacionId: null, choferId: { not: null } }, _count: true });
    const nombres = await prisma.chofer.findMany({ where: { id: { in: sin.map((x) => x.choferId!) } } });
    for (const x of sin.filter((s) => s._count >= 3)) {
      const c = nombres.find((y) => y.id === x.choferId);
      lista.push({ categoria: "LIQUIDACIONES", nivel: "media", texto: `${c?.nombre} ${c?.apellido} tiene ${x._count} viajes pendientes de liquidar`, href: "/liquidaciones/nueva" });
    }
    // Revisadas que esperan la aprobación (FB-040): solo a quien puede aprobarlas
    const revisadas = tienePermiso(u, "liquidaciones.aprobar") ? await prisma.liquidacion.count({ where: { estado: "REVISADA" } }) : 0;
    if (revisadas) lista.push({ categoria: "LIQUIDACIONES", nivel: "media", texto: `${revisadas} liquidación(es) revisada(s) esperando aprobación`, href: "/liquidaciones?estado=REVISADA" });
  });

  // Stock y compras: qué comprar, órdenes para aprobar, entregas atrasadas
  if (puede("STOCK")) agregar(async () => {
    const [aComprar, solicitadas, atrasadas] = await Promise.all([
      reposicion(),
      prisma.ordenCompra.count({ where: { estado: "SOLICITADA" } }),
      prisma.ordenCompra.findMany({ where: { estado: { in: ["EMITIDA", "PARCIAL"] }, fechaEntrega: { lt: hoy } }, include: { proveedor: true }, take: 20 }),
    ]);
    for (const x of aComprar) lista.push({ categoria: "STOCK", nivel: x.stock.lte(0) ? "alta" : "media", texto: `Stock de ${x.articulo.nombre} debajo del mínimo: ${num(x.stock.toString())} ${x.articulo.unidad.toLowerCase()}${x.pedido.gt(0) ? ` + ${num(x.pedido.toString())} pedido` : ""} (mínimo ${num(x.minimo.toString())})`, href: "/compras" });
    if (solicitadas && tienePermiso(u, "compras.aprobar")) lista.push({ categoria: "STOCK", nivel: "media", texto: `${solicitadas} orden(es) de compra esperando aprobación`, href: "/compras?estado=SOLICITADA" });
    for (const o of atrasadas) lista.push({ categoria: "STOCK", nivel: "media", texto: `${numeroOrden(o.numero)} de ${o.proveedor?.razonSocial ?? "—"}: entrega atrasada (prevista ${fecha(o.fechaEntrega)})`, href: `/compras/${o.id}` });
  });

  // Cobrar: clientes con facturas vencidas (una alerta por cliente)
  if (puede("COBRAR")) agregar(async () => {
    const vencidas = (await pendientesVenta({})).filter((p) => p.pendiente.gt(0) && p.comprobante.vencimiento && p.comprobante.vencimiento < hoy);
    const porCliente = new Map<number, typeof vencidas>();
    for (const p of vencidas) porCliente.set(p.comprobante.clienteId, [...(porCliente.get(p.comprobante.clienteId) ?? []), p]);
    for (const [id, ps] of porCliente) {
      const total = ps.reduce((a, p) => a + Number(p.pendiente), 0);
      const dias = Math.max(...ps.map((p) => Math.floor((hoy.getTime() - p.comprobante.vencimiento!.getTime()) / 86400000)));
      lista.push({ categoria: "COBRAR", nivel: dias > 30 ? "alta" : "media", texto: `${ps[0].comprobante.cliente.razonSocial} tiene ${ps.length} factura(s) vencida(s) por ${pesos(total)} (la más atrasada, ${dias} días)`, href: `/cuentas-corrientes/clientes/${id}` });
    }
  });

  // Pagar: facturas de proveedores vencidas o que vencen en los próximos 3 días
  if (puede("PAGAR")) agregar(async () => {
    const limite = new Date(hoy.getTime() + 3 * 86400000);
    for (const p of (await pendientesCompra({})).filter((x) => x.pendiente.gt(0) && x.comprobante.vencimiento && x.comprobante.vencimiento <= limite)) {
      const dias = Math.round((p.comprobante.vencimiento!.getTime() - hoy.getTime()) / 86400000);
      const cuando = dias < 0 ? `venció hace ${-dias} día${dias === -1 ? "" : "s"}` : dias === 0 ? "vence hoy" : dias === 1 ? "vence mañana" : `vence en ${dias} días`;
      lista.push({ categoria: "PAGAR", nivel: dias < 0 ? "critica" : dias <= 1 ? "alta" : "media", texto: `${p.comprobante.proveedor.razonSocial}: ${nombreComprobante(p.comprobante)} por ${pesos(p.pendiente.toString())} ${cuando}`, href: `/facturas-proveedores/${p.comprobante.id}` });
    }
  });

  // Fichas creadas desde un viaje que hay que completar
  if (puede("DATOS")) agregar(async () => {
    const [cli, prod, lug] = await Promise.all([
      prisma.cliente.count({ where: { revisar: true, activo: true } }),
      prisma.productoCarga.count({ where: { revisar: true, activo: true } }),
      prisma.lugar.count({ where: { revisar: true, activo: true } }),
    ]);
    for (const [n, txt, href] of [[cli, "cliente(s)", "/clientes"], [prod, "producto(s) transportado(s)", "/productos-carga"], [lug, "origen(es)/destino(s)", "/lugares"]] as const)
      if (n > 0) lista.push({ categoria: "DATOS", nivel: "info", texto: `${n} ${txt} creado(s) desde un viaje con la ficha para completar`, href });
    // Campos, lotes y agrónomos importados con datos incompletos (FB-017)
    if (tienePermiso(u, "campos.ver")) {
      const [campos, lotes, agr] = await Promise.all([
        prisma.campo.count({ where: { revisar: true, activo: true } }),
        prisma.lote.count({ where: { revisar: true, activo: true } }),
        prisma.agronomo.count({ where: { revisar: true, activo: true } }),
      ]);
      for (const [n, txt, href] of [[campos, "campo(s) (falta superficie o ingeniero agrónomo)", "/campos"], [lotes, "lote(s) sin hectáreas", "/lotes"], [agr, "ingeniero(s) agrónomo(s) sin datos de contacto", "/agronomos"]] as const)
        if (n > 0) lista.push({ categoria: "DATOS", nivel: "info", texto: `${n} ${txt} para completar`, href });
    }
  });

  // Uso de los lotes (FB-019): ganado que terminó sin cultivo cargado después, siembras planificadas con fecha pasada
  if (puede("LOTES")) agregar(async () => {
    const hace60 = new Date(hoy.getTime() - 60 * 86400000);
    const [terminados, planificadas] = await Promise.all([
      prisma.usoGanadero.findMany({ where: { activo: true, hasta: { gte: hace60, lte: hoy }, lote: { activo: true } }, include: { lote: { include: { campo: true, siembras: { where: { activo: true }, select: { fechaSiembra: true, fechaFin: true } }, usosGanaderos: { where: { activo: true }, select: { desde: true } } } } } }),
      prisma.siembra.findMany({ where: { activo: true, estado: "PLANIFICADA", fechaSiembra: { lt: hoy } }, include: { lote: { include: { campo: true } } }, take: 50 }),
    ]);
    for (const u of terminados) {
      const siguiente = u.lote.siembras.some((x) => x.fechaSiembra && x.fechaSiembra >= u.hasta!) || u.lote.usosGanaderos.some((x) => x.desde >= u.hasta!);
      if (!siguiente) lista.push({ categoria: "LOTES", nivel: "info", texto: `${u.lote.campo.nombre} · lote ${u.lote.nombre}: el ganado (${num(u.hectareas.toString())} ha) terminó el ${fecha(u.hasta)} y no hay un cultivo cargado después`, href: `/campos/${u.lote.campoId}` });
    }
    for (const x of planificadas) lista.push({ categoria: "LOTES", nivel: "media", texto: `${x.nombre}: planificada para el ${fecha(x.fechaSiembra)} y sigue como “Planificada” (¿ya se sembró?)`, href: `/siembras/${x.id}` });
  });

  // Backups: sin backup reciente o con el automático fallando (solo donde la carpeta de backups está disponible)
  if (puede("SISTEMA")) agregar(async () => {
    const b = await estadoBackups();
    if (!b.disponible) return;
    for (const p of b.problemas) lista.push({ categoria: "SISTEMA", nivel: p.nivel, texto: `Backups: ${p.texto}`, href: "/configuracion/backups" });
  });

  // FB-239: campos con encargado que ayer no mandaron el parte de hacienda
  if (puede("HACIENDA")) agregar(async () => {
    const ayer = ayerAr();
    // FB-247: conteos del encargado que no dan con el stock calculado (hasta que la oficina los marque como revisados)
    for (const d of await diferenciasSinRevisar()) lista.push({ categoria: "HACIENDA", nivel: "alta", texto: `${d.campo}: el ${d.fecha.split("-").reverse().join("/")} contaron ${d.contado} animales y tendría que haber ${d.esperado} (${d.diferencia > 0 ? "+" : ""}${d.diferencia}): revisar qué pasó`, href: `/ganaderia/stock?campo=${d.campoId}` });
    for (const c of await camposSinParte(ayer)) lista.push({ categoria: "HACIENDA", nivel: "media", texto: `${c.nombre}: ${c.encargado?.nombre ?? "el encargado"} no mandó el parte de hacienda de ayer (${ayer.split("-").reverse().join("/")})`, href: `/ganaderia/partes?campo=${c.id}` });
  });

  await Promise.all(tareas);
  return lista.sort((a, b) => NIVELES[a.nivel].orden - NIVELES[b.nivel].orden);
}
