// Datos DEMO ficticios y coherentes, marcados con es_demo = true.
//   Cargar:  npm run db:seed:demo
//   Borrar:  npm run db:demo:borrar   (elimina SOLO registros marcados como demo)
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const dias = (n: number) => new Date(Date.now() + n * 86400000);
const fecha = (s: string) => new Date(`${s}T00:00:00Z`);

async function borrar() {
  const equipos = await prisma.equipo.findMany({ where: { esDemo: true }, select: { id: true } });
  const ids = equipos.map((e) => e.id);
  await prisma.$transaction([
    prisma.historialEstadoEquipo.deleteMany({ where: { equipoId: { in: ids } } }),
    prisma.equipo.deleteMany({ where: { esDemo: true } }),
    prisma.chofer.deleteMany({ where: { esDemo: true } }),
    prisma.lote.deleteMany({ where: { esDemo: true } }),
    prisma.campo.deleteMany({ where: { esDemo: true } }),
    prisma.campania.deleteMany({ where: { esDemo: true } }),
    prisma.cliente.deleteMany({ where: { esDemo: true } }),
    prisma.proveedor.deleteMany({ where: { esDemo: true } }),
  ]);
  console.log("Datos demo eliminados.");
}

async function cargar() {
  if (await prisma.equipo.count({ where: { esDemo: true } })) {
    console.log("Ya hay datos demo cargados. Para recargarlos: npm run db:demo:borrar y luego npm run db:seed:demo");
    return;
  }
  const esDemo = true;
  const admin = await prisma.usuario.findFirst({ where: { rol: { codigo: "ADMINISTRADOR" } } });
  const estado = async (n: string) => (await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: n } })).id;
  const tipo = async (n: string) => (await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: n } })).id;

  await prisma.campania.createMany({
    data: [
      { nombre: "2025/2026", estado: "CERRADA", fechaInicio: fecha("2025-06-01"), fechaFin: fecha("2026-05-31"), esDemo },
      { nombre: "2026/2027", estado: "EN_CURSO", fechaInicio: fecha("2026-06-01"), fechaFin: fecha("2027-05-31"), esDemo },
    ],
  });

  const campos = [
    { nombre: "[DEMO] La Esperanza", ubicacion: "Pergamino, Buenos Aires", propietario: "Propio", superficieTotal: "850", superficieProductiva: "800", tenencia: "PROPIO", lotes: [["L1", 220], ["L2", 180], ["L3", 250], ["L4", 150]] },
    { nombre: "[DEMO] El Ombú", ubicacion: "Venado Tuerto, Santa Fe", propietario: "Familia Rossi", superficieTotal: "420", superficieProductiva: "400", tenencia: "ALQUILADO", contrato: "Contrato 2024-017", inicioContrato: fecha("2024-06-01"), vencimientoContrato: dias(25), alquilerMonto: "12", alquilerModalidad: "QQ_SOJA_HA", lotes: [["Norte", 210], ["Sur", 190]] },
    { nombre: "[DEMO] San Jorge", ubicacion: "Marcos Juárez, Córdoba", propietario: "Agro Litoral SRL", superficieTotal: "600", superficieProductiva: "560", tenencia: "ALQUILADO", contrato: "Contrato 2025-003", inicioContrato: fecha("2025-06-01"), vencimientoContrato: fecha("2028-05-31"), alquilerMonto: "350", alquilerModalidad: "USD_HA", lotes: [["A", 200], ["B", 180], ["C", 180]] },
  ] as const;
  for (const { lotes, ...c } of campos) {
    const campo = await prisma.campo.create({ data: { ...c, esDemo } });
    await prisma.lote.createMany({ data: lotes.map(([nombre, sup]) => ({ campoId: campo.id, nombre, superficie: sup, superficieProductiva: sup - 5, esDemo })) });
  }

  await prisma.cliente.createMany({
    data: [
      ["[DEMO] Acopio Pampeano SA", "30712345671", "Pergamino", "Buenos Aires"],
      ["[DEMO] Cereales del Litoral SRL", "30714567893", "Rosario", "Santa Fe"],
      ["[DEMO] Molinos Río Tercero SA", "30698765431", "Río Tercero", "Córdoba"],
      ["[DEMO] Puerto Quequén Terminal SA", "30701234565", "Necochea", "Buenos Aires"],
      ["[DEMO] Aceitera General Deheza (demo)", "30501234567", "General Deheza", "Córdoba"],
      ["[DEMO] Cooperativa Agrícola Unión", "30687654329", "Venado Tuerto", "Santa Fe"],
    ].map(([razonSocial, _cuit, localidad, provincia]) => ({ razonSocial, localidad, provincia, condicionFiscal: "RI", esDemo })),
  });
  await prisma.proveedor.createMany({
    data: [
      ["[DEMO] YPF Estación Ruta 8", "COMBUSTIBLE", "Cuenta corriente 15 días"],
      ["[DEMO] Neumáticos del Centro", "CUBIERTAS", "30 días fecha factura"],
      ["[DEMO] Repuestos Scania Norte", "REPUESTOS", "Contado"],
      ["[DEMO] Taller Hidráulica Sur", "TALLER", "30 días"],
      ["[DEMO] Agroinsumos Pergamino", "INSUMOS_AGRO", "Canje / 60 días"],
      ["[DEMO] Siembras Martínez (contratista)", "CONTRATISTA", "A cosecha"],
      ["[DEMO] La Segunda Seguros", "SEGUROS", "Débito mensual"],
    ].map(([razonSocial, rubro, condicionesPago]) => ({ razonSocial, rubro, condicionesPago, condicionFiscal: "RI", esDemo })),
  });

  const nombres: [string, string, string, number][] = [
    ["Gómez", "Raúl", "28123456", 10],
    ["Fernández", "Luis", "30234567", 45],
    ["Pereyra", "Martín", "27345678", 200],
    ["Sosa", "Diego", "33456789", -3],
    ["Acosta", "Walter", "25567890", 120],
    ["Benítez", "Hugo", "31678901", 300],
  ];
  const choferes = [];
  for (const [apellido, nombre, dni, venc] of nombres) {
    choferes.push(
      await prisma.chofer.create({
        data: { apellido, nombre, dni, telefono: "+54 9 2477 " + dni.slice(-6), licenciaCategoria: "E1", licenciaNumero: dni, licenciaVencimiento: dias(venc), fechaIngreso: fecha("2022-03-01"), estado: "ACTIVO", porcentajeComision: "8", modalidadLiquidacion: "PORCENTAJE_FACTURACION", esDemo },
      }),
    );
  }

  const camiones: [string, string, string, string, number, number, string][] = [
    ["C-01", "AD123BC", "Scania", "R450", 2019, 612000, "En viaje"],
    ["C-02", "AE456CD", "Volvo", "FH 460", 2020, 498000, "Disponible"],
    ["C-03", "AC789DE", "Mercedes-Benz", "Actros 2046", 2018, 745000, "Mantenimiento"],
    ["C-04", "AF012EF", "Iveco", "Stralis 490", 2021, 356000, "Cargando"],
    ["C-05", "AA345FG", "Scania", "G410", 2017, 890000, "Parado"],
  ];
  for (const [i, [interno, patente, marca, modelo, anio, km, est]] of camiones.entries()) {
    const estadoId = await estado(est);
    const e = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: await tipo("Camión tractor"), interno, patente, marca, modelo, anio, kilometros: km, estadoId, choferHabitualId: choferes[i].id, esDemo } });
    const inicio = est === "Parado" || est === "Mantenimiento" ? dias(-(i + 2)) : dias(-1);
    await prisma.historialEstadoEquipo.create({ data: { equipoId: e.id, estadoId, desde: inicio, motivo: "Carga inicial demo", usuarioId: admin?.id } });
  }
  const acoplados: [string, string, string, number][] = [
    ["A-01", "AB111AA", "Semirremolque tolva", 2019],
    ["A-02", "AB222BB", "Semirremolque tolva", 2020],
    ["A-03", "AB333CC", "Semirremolque batea", 2018],
    ["A-04", "AB444DD", "Semirremolque tolva", 2021],
    ["A-05", "AB555EE", "Acoplado", 2016],
  ];
  for (const [interno, patente, t, anio] of acoplados) {
    const estadoId = await estado("Disponible");
    const e = await prisma.equipo.create({ data: { categoria: "ACOPLADO", tipoId: await tipo(t), interno, patente, marca: "Helvética", anio, estadoId, esDemo } });
    await prisma.historialEstadoEquipo.create({ data: { equipoId: e.id, estadoId, desde: dias(-30), motivo: "Carga inicial demo", usuarioId: admin?.id } });
  }
  const otros: [string, string, string, string, number][] = [
    ["T-01", "Tractor", "John Deere", "7230J", 6400],
    ["T-02", "Tractor", "Pauny", "EVO 250", 3900],
    ["COS-01", "Cosechadora", "Case IH", "Axial-Flow 8250", 2100],
    ["SEM-01", "Sembradora", "Agrometal", "MXY 2", 0],
    ["PUL-01", "Pulverizadora", "Pla", "MAP II 3250", 1800],
    ["CTA-01", "Camioneta", "Toyota", "Hilux SRV", 0],
  ];
  for (const [interno, t, marca, modelo, horas] of otros) {
    const estadoId = await estado("Disponible");
    const e = await prisma.equipo.create({ data: { categoria: "OTRO", tipoId: await tipo(t), interno, marca, modelo, horas: horas || null, estadoId, esDemo } });
    await prisma.historialEstadoEquipo.create({ data: { equipoId: e.id, estadoId, desde: dias(-30), motivo: "Carga inicial demo", usuarioId: admin?.id } });
  }
  console.log("Datos demo cargados.");
}

(process.argv.includes("--borrar") ? borrar() : cargar())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
