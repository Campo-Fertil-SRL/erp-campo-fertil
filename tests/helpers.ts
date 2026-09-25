import { prisma } from "@/lib/db";

/** Limpia los datos de negocio (conserva roles, permisos, catálogos y el admin). */
export async function limpiar() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE auditoria, sesiones, gastos_viaje, historial_estados_viaje, viajes, tarifas, lugares, historial_estados_equipo, equipos, choferes, clientes, proveedores, lotes, campos, campanias RESTART IDENTITY CASCADE`,
  );
  await prisma.usuario.deleteMany({ where: { email: { not: "admin@erp.local" } } });
  await prisma.usuario.update({ where: { email: "admin@erp.local" }, data: { intentosFallidos: 0, bloqueadoHasta: null, activo: true } });
}

export async function adminId() {
  return (await prisma.usuario.findUniqueOrThrow({ where: { email: "admin@erp.local" } })).id;
}
