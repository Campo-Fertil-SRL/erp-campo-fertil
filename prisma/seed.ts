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
];

// [nombre, color, cuentaParado]
const ESTADOS_EQUIPO: [string, string, boolean][] = [
  ["Disponible", "green", false],
  ["Asignado", "blue", false],
  ["En viaje", "blue", false],
  ["Cargando", "purple", false],
  ["Descargando", "purple", false],
  ["Regresando", "blue", false],
  ["Parado", "amber", true],
  ["Mantenimiento", "orange", true],
  ["Fuera de servicio", "red", true],
];

async function main() {
  // Permisos
  for (const m of MODULOS) {
    for (const a of m.acciones) {
      const codigo = `${m.codigo}.${a}`;
      await prisma.permiso.upsert({ where: { codigo }, update: { modulo: m.codigo, accion: a }, create: { codigo, modulo: m.codigo, accion: a } });
    }
  }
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
  for (const [i, [nombre, color, cuentaParado]] of ESTADOS_EQUIPO.entries()) {
    await prisma.estadoEquipo.upsert({ where: { nombre }, update: {}, create: { nombre, color, cuentaParado, orden: (i + 1) * 10 } });
  }
  console.log("Seed base OK");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
