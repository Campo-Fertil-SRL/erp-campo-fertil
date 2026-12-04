// Seed base (idempotente, seguro de correr en cada despliegue):
// - sincroniza el catálogo de permisos
// - crea los roles base (con permisos iniciales solo al crearlos)
// - ADMINISTRADOR siempre recibe todos los permisos
// - crea el usuario administrador si no existe
// - crea tipos y estados de equipo iniciales si no existen
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { PrismaClient } from "../src/generated/prisma/client";
import { MODULOS, ROLES_BASE, permisosInicialesDeRol } from "../src/lib/permisos-catalogo";
import { LUGARES_ARGENTINA } from "../src/lib/lugares-argentina";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

const TIPOS_EQUIPO: [string, string][] = [
  ["Camión tractor", "CAMION"],
  ["Camión chasis", "CAMION"],
  ["Semirremolque tolva", "ACOPLADO"],
  ["Semirremolque batea", "ACOPLADO"],
  ["Acoplado", "ACOPLADO"],
  ["Tractor", "OTRO"],
  ["Cosechadora", "OTRO"],
  ["Sembradora", "OTRO"],
  ["Pulverizadora", "OTRO"],
  ["Camioneta", "OTRO"],
  ["Tolva autodescargable", "OTRO"],
  ["Otra maquinaria", "OTRO"],
  // FB-321: movilidades
  ["Pick-up", "MOVILIDAD"],
  ["Auto", "MOVILIDAD"],
  ["Utilitario", "MOVILIDAD"],
  ["Moto", "MOVILIDAD"],
];

// [nombre, color, cuentaParado, motivo de parada (FB-161)]
const ESTADOS_EQUIPO: [string, string, boolean, string?][] = [
  // FB-172: Disponible, En viaje y Cargado los pone el viaje; Descargando y Taller (y los de parada) se ponen a mano
  ["Disponible", "green", false],
  ["En viaje", "blue", false],
  ["Cargado", "purple", false],
  ["Descargando", "purple", false],
  ["Parado", "amber", true, "OTRO"],
  ["Taller", "orange", true, "MANTENIMIENTO"],
  ["Fuera de servicio", "red", true, "OTRO"],
  ["Esperando carga", "amber", true, "ESPERA_CARGA"],
  ["Documentación", "amber", true, "DOCUMENTACION"],
];

async function main() {
  // Permisos (los que se crean por primera vez se asignan a los roles base existentes según sus
  // permisos iniciales; nunca se tocan los permisos ya existentes que se hayan editado desde la app)
  const nuevos: string[] = [];
  for (const m of MODULOS) {
    for (const a of m.acciones) {
      const codigo = `${m.codigo}.${a}`;
      if (!(await prisma.permiso.findUnique({ where: { codigo } }))) nuevos.push(codigo);
      await prisma.permiso.upsert({ where: { codigo }, update: { modulo: m.codigo, accion: a }, create: { codigo, modulo: m.codigo, accion: a } });
    }
  }
  // Permisos que ya no existen en el catálogo se eliminan (con sus asignaciones)
  const vigentes = MODULOS.flatMap((m) => m.acciones.map((a) => `${m.codigo}.${a}`));
  const obsoletos = await prisma.permiso.deleteMany({ where: { codigo: { notIn: vigentes } } });
  if (obsoletos.count) console.log(`Permisos obsoletos eliminados: ${obsoletos.count}`);
  const permisos = await prisma.permiso.findMany();
  const idDe = new Map(permisos.map((p) => [p.codigo, p.id]));

  // Roles
  for (const r of ROLES_BASE) {
    const existente = await prisma.rol.findUnique({ where: { codigo: r.codigo } });
    if (!existente) {
      const rol = await prisma.rol.create({ data: { ...r, sistema: true } });
      const ids = permisosInicialesDeRol(r.codigo).map((c) => idDe.get(c)).filter((x): x is number => !!x);
      await prisma.rolPermiso.createMany({ data: ids.map((permisoId) => ({ rolId: rol.id, permisoId })), skipDuplicates: true });
      console.log(`Rol creado: ${r.nombre}`);
    }
  }
  if (nuevos.length) {
    for (const r of ROLES_BASE) {
      const rol = await prisma.rol.findUnique({ where: { codigo: r.codigo } });
      if (!rol) continue;
      const aAgregar = permisosInicialesDeRol(r.codigo).filter((c) => nuevos.includes(c)).map((c) => idDe.get(c)).filter((x): x is number => !!x);
      await prisma.rolPermiso.createMany({ data: aAgregar.map((permisoId) => ({ rolId: rol.id, permisoId })), skipDuplicates: true });
    }
    console.log(`Permisos nuevos: ${nuevos.length}`);
  }
  const admin = await prisma.rol.findUniqueOrThrow({ where: { codigo: "ADMINISTRADOR" } });
  await prisma.rolPermiso.createMany({ data: permisos.map((p) => ({ rolId: admin.id, permisoId: p.id })), skipDuplicates: true });

  // Usuario administrador
  const email = (process.env.SEED_ADMIN_EMAIL ?? "admin@erp.local").toLowerCase();
  if (!(await prisma.usuario.findUnique({ where: { email } }))) {
    const pass = process.env.SEED_ADMIN_PASSWORD;
    if (!pass) throw new Error("Definí SEED_ADMIN_PASSWORD para crear el usuario administrador");
    await prisma.usuario.create({ data: { nombre: "Administrador", email, passwordHash: await bcrypt.hash(pass, 11), rolId: admin.id } });
    console.log(`Usuario administrador creado: ${email}`);
  }

  // Catálogos de flota
  for (const [nombre, categoria] of TIPOS_EQUIPO) {
    await prisma.tipoEquipo.upsert({ where: { nombre }, update: {}, create: { nombre, categoria } });
  }
  for (const [i, [nombre, color, cuentaParado, motivoParada]] of ESTADOS_EQUIPO.entries()) {
    await prisma.estadoEquipo.upsert({ where: { nombre }, update: {}, create: { nombre, color, cuentaParado, motivoParada: motivoParada ?? null, orden: (i + 1) * 10 } });
  }
  // Parámetros configurables
  const PARAMETROS: [string, string, string, string][] = [
    ["DIAS_PARADO_ALERTA", "Días parado para alertar", "2", "Se alerta cuando un equipo lleva este número de días o más en un estado que cuenta como parado"],
    ["ALERTA_VENCIMIENTO_DIAS", "Avisos de vencimiento (días)", "30,15,7", "Tres umbrales separados por coma: aviso, próximo y urgente (documentos, licencias, mantenimientos)"],
    ["CONSUMO_DESVIO_PORC", "Desvío de consumo para alertar (%)", "15", "Se alerta si un tramo de tanque lleno a tanque lleno consume más de este % sobre el promedio del equipo"],
    ["MANTENIMIENTO_AVISO_KM", "Aviso de mantenimiento (km antes)", "2000", "Se avisa cuando faltan estos km o menos para el próximo service"],
    ["CUBIERTA_KM_REVISION", "Km para revisar una cubierta", "80000", "Se alerta cuando una cubierta instalada supera estos km recorridos en total"],
    ["PUNTO_VENTA", "Punto de venta de facturación", "1", "Punto de venta que se propone al emitir comprobantes de venta"],
    ["DIAS_VENCIMIENTO_FACTURA", "Vencimiento de facturas (días)", "30", "Días que se suman a la fecha de la factura para proponer su vencimiento"],
    ["IVA_FLETES", "Alícuota de IVA de fletes (%)", "21", "Alícuota que se propone al facturar viajes"],
    ["RENTAB_PORC_INGRESO_ACOPLADO", "Rentabilidad de flota: % del flete que gana el acoplado", "0", "Parte del ingreso de cada viaje que se asigna al acoplado en el estado de resultados por acoplado (0 = todo el ingreso es del tractor y el acoplado es un centro de costo). No cambia el resultado del conjunto ni el de la flota"],
  ];
  for (const [clave, nombre, valor, descripcion] of PARAMETROS) {
    await prisma.parametro.upsert({ where: { clave }, update: { nombre, descripcion }, create: { clave, nombre, valor, descripcion } });
  }
  // Catálogos de transporte
  for (const [nombre, tipo, kmMaximo, requiereRetorno] of [
    ["Local", "LOCAL", 80, false],
    ["Regional", "REGIONAL", 350, false],
    ["Larga distancia", "LARGA_DISTANCIA", 1500, true],
  ] as [string, string, number, boolean][]) {
    await prisma.zona.upsert({ where: { nombre }, update: {}, create: { nombre, tipo, kmMaximo, requiereRetorno } });
  }
  // Tipos de documento con vencimiento
  for (const [nombre, aplicaA] of [
    ["Seguro", "EQUIPO"], ["VTV / RTO", "EQUIPO"], ["RUTA (Registro Único del Transporte)", "EQUIPO"], ["Habilitación SENASA", "EQUIPO"], ["Patente", "EQUIPO"],
    ["Curso de cargas generales (LINTI)", "CHOFER"], ["Libreta sanitaria / apto médico", "CHOFER"], ["ART", "EMPRESA"], ["Habilitación municipal", "EMPRESA"],
  ] as [string, string][]) {
    await prisma.tipoDocumento.upsert({ where: { nombre }, update: {}, create: { nombre, aplicaA } });
  }
  // Orígenes y destinos: ciudades y puertos cerealeros de Argentina (solo los que falten)
  // Centros de costo base (configurables desde Configuración)
  for (const [codigo, nombre, area] of [["TRANSPORTE", "Transporte", "TRANSPORTE"], ["FLOTA", "Flota / mantenimiento", "FLOTA"], ["AGRICULTURA", "Agricultura", "AGRICULTURA"], ["ADMINISTRACION", "Administración", "ADMINISTRACION"]] as const)
    await prisma.centroCosto.upsert({ where: { codigo }, update: {}, create: { codigo, nombre, area } });
  await prisma.lugar.createMany({ data: LUGARES_ARGENTINA.map(([nombre, localidad, provincia]) => ({ nombre, localidad, provincia })), skipDuplicates: true });
  for (const nombre of ["Soja", "Maíz", "Trigo", "Girasol", "Sorgo", "Fertilizante", "Semilla", "Otros"]) {
    await prisma.productoCarga.upsert({ where: { nombre }, update: {}, create: { nombre } });
  }
  // Catálogos de agricultura
  const productoDe = async (n: string) => (await prisma.productoCarga.findUnique({ where: { nombre: n } }))?.id ?? null;
  for (const nombre of ["Soja", "Maíz", "Trigo", "Girasol", "Sorgo"]) {
    await prisma.cultivo.upsert({ where: { nombre }, update: {}, create: { nombre, productoCargaId: await productoDe(nombre) } });
  }
  for (const nombre of ["Siembra", "Pulverización", "Fertilización", "Cosecha", "Labranza", "Monitoreo", "Aplicación con drones", "Otra"]) {
    await prisma.tipoLabor.upsert({ where: { nombre }, update: {}, create: { nombre } });
  }
  for (const nombre of ["Alquiler", "Seguros", "Asesoramiento técnico", "Impuestos y tasas", "Mano de obra", "Mantenimiento de caminos", "Otros"]) {
    await prisma.categoriaGasto.upsert({ where: { nombre }, update: {}, create: { nombre } });
  }
  await prisma.deposito.upsert({ where: { nombre: "Depósito principal" }, update: {}, create: { nombre: "Depósito principal" } });
  // FB-292: una sola vez, el permiso de encargado general (parte de todos los campos) al usuario «ENCARGADOCAMPO» (por
  // nombre o por el email antes de la @, sin espacios ni signos). Después se maneja desde Usuarios → Permisos.
  if (!(await prisma.auditoria.findFirst({ where: { operacion: "PERMISO_ENCARGADO_GENERAL" }, select: { id: true } }))) {
    const perm = await prisma.permiso.findUnique({ where: { codigo: "partes_hacienda_todos.crear" } });
    const clave = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z]/g, "");
    const us = (await prisma.usuario.findMany({ select: { id: true, nombre: true, email: true } })).filter((u) => clave(u.nombre) === "ENCARGADOCAMPO" || clave(u.email.split("@")[0]) === "ENCARGADOCAMPO");
    if (perm) {
      for (const u of us) await prisma.usuarioPermiso.upsert({ where: { usuarioId_permisoId: { usuarioId: u.id, permisoId: perm.id } }, update: { tipo: "CONCEDER" }, create: { usuarioId: u.id, permisoId: perm.id, tipo: "CONCEDER" } });
      if (us.length) {
        await prisma.auditoria.create({ data: { operacion: "PERMISO_ENCARGADO_GENERAL", modulo: "usuarios", despues: { usuarios: us.map((u) => u.nombre) } } });
        console.log(`Permiso de encargado general dado a: ${us.map((u) => u.nombre).join(", ")}`);
      }
    }
  }
  // FB-289: los egresos sin contrato dejan de aplicarse solos. Una sola vez, a los que hoy figuran aplicados se les graba
  // el contrato, para que los saldos no cambien. Si falla, se avisa y el sistema arranca igual (se reintenta la próxima vez).
  try {
    const { paseAplicacionManualUnaVez, revalorizarCosechas } = await import("../src/lib/planta/contratos");
    const r = await paseAplicacionManualUnaVez();
    if (r) await revalorizarCosechas(); // FB-293: la cosecha se valoriza otra vez con las entregas ya aplicadas
    if (r) console.log(`Pase a aplicación manual de egresos: ${r.creadas} aplicación(es) guardadas${r.diferencias.length ? `; revisar contratos: ${r.diferencias.map((x) => x.contrato).join(", ")}` : ""}`);
  } catch (e) {
    console.error("AVISO: no se pudo hacer el pase a aplicación manual de egresos (se reintenta en el próximo arranque):", e);
  }
  console.log("Seed base OK");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
