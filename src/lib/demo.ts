// Datos DEMO ficticios y coherentes (marcados es_demo = true), cargables y borrables desde
// Configuración o por consola (npm run db:seed:demo / db:demo:borrar).
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import { guardarViaje, cambiarEstadoViaje, marcarRetorno, agregarGasto } from "./viajes/servicio";

const dias = (n: number) => new Date(Date.now() + n * 86400000);
const fecha = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const EMAIL_CHOFER_DEMO = "chofer.demo@erp.local";

export async function hayDemo() {
  return (await prisma.equipo.count({ where: { esDemo: true } })) > 0;
}

export async function borrarDemo(): Promise<string> {
  const equipos = (await prisma.equipo.findMany({ where: { esDemo: true }, select: { id: true } })).map((e) => e.id);
  const viajes = (await prisma.viaje.findMany({ where: { esDemo: true }, select: { id: true } })).map((v) => v.id);
  try {
    await prisma.$transaction(async (tx) => {
      await tx.gastoViaje.deleteMany({ where: { viajeId: { in: viajes } } });
      await tx.historialEstadoViaje.deleteMany({ where: { viajeId: { in: viajes } } });
      await tx.viaje.updateMany({ where: { id: { in: viajes } }, data: { viajeIdaId: null } });
      await tx.viaje.deleteMany({ where: { id: { in: viajes } } });
      await tx.tarifa.deleteMany({ where: { esDemo: true } });
      await tx.lugar.deleteMany({ where: { esDemo: true } });
      await tx.historialEstadoEquipo.deleteMany({ where: { equipoId: { in: equipos } } });
      await tx.equipo.deleteMany({ where: { esDemo: true } });
      await tx.chofer.deleteMany({ where: { esDemo: true } });
      await tx.lote.deleteMany({ where: { esDemo: true } });
      await tx.campo.deleteMany({ where: { esDemo: true } });
      await tx.campania.deleteMany({ where: { esDemo: true } });
      await tx.cliente.deleteMany({ where: { esDemo: true } });
      await tx.proveedor.deleteMany({ where: { esDemo: true } });
      await tx.sesion.deleteMany({ where: { usuario: { email: EMAIL_CHOFER_DEMO } } });
      await tx.usuario.updateMany({ where: { email: EMAIL_CHOFER_DEMO }, data: { activo: false } });
    });
  } catch (e) {
    if ((e as { code?: string }).code === "P2003")
      throw new Error("Hay registros reales que usan datos demo (por ejemplo un viaje real con un camión demo). Desvinculalos o dejá los datos demo.");
    throw e;
  }
  return "Datos demo eliminados.";
}

export async function cargarDemo(): Promise<string> {
  if (await hayDemo()) return "Ya hay datos demo cargados.";
  const esDemo = true;
  const admin = await prisma.usuario.findFirstOrThrow({ where: { rol: { codigo: "ADMINISTRADOR" }, activo: true }, orderBy: { id: "asc" } });
  const estado = async (n: string) => (await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: n } })).id;
  const tipo = async (n: string) => (await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: n } })).id;
  const zona = async (n: string) => (await prisma.zona.findUniqueOrThrow({ where: { nombre: n } })).id;
  const producto = async (n: string) => (await prisma.productoCarga.findUniqueOrThrow({ where: { nombre: n } })).id;

  for (const [nombre, est, ini, fin] of [["2025/2026", "CERRADA", "2025-06-01", "2026-05-31"], ["2026/2027", "EN_CURSO", "2026-06-01", "2027-05-31"]]) {
    if (!(await prisma.campania.findUnique({ where: { nombre } }))) await prisma.campania.create({ data: { nombre, estado: est, fechaInicio: fecha(ini), fechaFin: fecha(fin), esDemo } });
  }

  const campos = [
    { nombre: "[DEMO] La Esperanza", ubicacion: "Pergamino, Buenos Aires", propietario: "Propio", superficieTotal: "850", superficieProductiva: "800", tenencia: "PROPIO", lotes: [["L1", 220], ["L2", 180], ["L3", 250], ["L4", 150]] as [string, number][] },
    { nombre: "[DEMO] El Ombú", ubicacion: "Venado Tuerto, Santa Fe", propietario: "Familia Rossi", superficieTotal: "420", superficieProductiva: "400", tenencia: "ALQUILADO", contrato: "Contrato 2024-017", inicioContrato: fecha("2024-06-01"), vencimientoContrato: dias(25), alquilerMonto: "12", alquilerModalidad: "QQ_SOJA_HA", lotes: [["Norte", 210], ["Sur", 190]] as [string, number][] },
    { nombre: "[DEMO] San Jorge", ubicacion: "Marcos Juárez, Córdoba", propietario: "Agro Litoral SRL", superficieTotal: "600", superficieProductiva: "560", tenencia: "ALQUILADO", contrato: "Contrato 2025-003", inicioContrato: fecha("2025-06-01"), vencimientoContrato: fecha("2028-05-31"), alquilerMonto: "350", alquilerModalidad: "USD_HA", lotes: [["A", 200], ["B", 180], ["C", 180]] as [string, number][] },
  ];
  for (const { lotes, ...c } of campos) {
    const campo = await prisma.campo.create({ data: { ...c, esDemo } });
    await prisma.lote.createMany({ data: lotes.map(([nombre, sup]) => ({ campoId: campo.id, nombre, superficie: sup, superficieProductiva: sup - 5, esDemo })) });
  }

  const clientes: { id: number }[] = [];
  for (const [razonSocial, localidad, provincia] of [
    ["[DEMO] Acopio Pampeano SA", "Pergamino", "Buenos Aires"],
    ["[DEMO] Cereales del Litoral SRL", "Rosario", "Santa Fe"],
    ["[DEMO] Molinos Río Tercero SA", "Río Tercero", "Córdoba"],
    ["[DEMO] Terminal Puerto Quequén SA", "Necochea", "Buenos Aires"],
    ["[DEMO] Cooperativa Agrícola Unión", "Venado Tuerto", "Santa Fe"],
    ["[DEMO] Fertilizantes del Sur SA", "Bahía Blanca", "Buenos Aires"],
  ]) clientes.push(await prisma.cliente.create({ data: { razonSocial, localidad, provincia, condicionFiscal: "RI", esDemo } }));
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

  // Usuario demo para la app del chofer (misma clave inicial que el administrador)
  const rolChofer = await prisma.rol.findUniqueOrThrow({ where: { codigo: "CHOFER" } });
  const passChofer = process.env.SEED_ADMIN_PASSWORD ?? "Chofer1234";
  const usuarioChofer = await prisma.usuario.upsert({
    where: { email: EMAIL_CHOFER_DEMO },
    update: { activo: true },
    create: { nombre: "Raúl Gómez (demo)", email: EMAIL_CHOFER_DEMO, rolId: rolChofer.id, passwordHash: await bcrypt.hash(passChofer, 11) },
  });

  const choferes: { id: number }[] = [];
  for (const [i, [apellido, nombre, dni, venc]] of ([
    ["Gómez", "Raúl", "28123456", 10], ["Fernández", "Luis", "30234567", 45], ["Pereyra", "Martín", "27345678", 200],
    ["Sosa", "Diego", "33456789", -3], ["Acosta", "Walter", "25567890", 120], ["Benítez", "Hugo", "31678901", 300],
  ] as [string, string, string, number][]).entries()) {
    choferes.push(await prisma.chofer.create({
      data: { apellido, nombre, dni, telefono: `+54 9 2477 ${dni.slice(-6)}`, licenciaCategoria: "E1", licenciaNumero: dni, licenciaVencimiento: dias(venc), fechaIngreso: fecha("2022-03-01"), estado: "ACTIVO", porcentajeComision: "8", modalidadLiquidacion: "PORCENTAJE_FACTURACION", usuarioId: i === 0 ? usuarioChofer.id : null, esDemo },
    }));
  }

  const disponible = await estado("Disponible");
  const camiones: { id: number }[] = [];
  for (const [i, [interno, patente, marca, modelo, anio, km]] of ([
    ["C-01", "AD123BC", "Scania", "R450", 2019, 612000], ["C-02", "AE456CD", "Volvo", "FH 460", 2020, 498000], ["C-03", "AC789DE", "Mercedes-Benz", "Actros 2046", 2018, 745000],
    ["C-04", "AF012EF", "Iveco", "Stralis 490", 2021, 356000], ["C-05", "AA345FG", "Scania", "G410", 2017, 890000],
  ] as [string, string, string, string, number, number][]).entries()) {
    const e = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: await tipo("Camión tractor"), interno, patente, marca, modelo, anio, kilometros: km, estadoId: disponible, choferHabitualId: choferes[i].id, esDemo } });
    await prisma.historialEstadoEquipo.create({ data: { equipoId: e.id, estadoId: disponible, desde: dias(-60), motivo: "Carga inicial demo", usuarioId: admin.id } });
    camiones.push(e);
  }
  const acoplados: { id: number }[] = [];
  for (const [interno, patente, t, anio] of [["A-01", "AB111AA", "Semirremolque tolva", 2019], ["A-02", "AB222BB", "Semirremolque tolva", 2020], ["A-03", "AB333CC", "Semirremolque batea", 2018], ["A-04", "AB444DD", "Semirremolque tolva", 2021], ["A-05", "AB555EE", "Acoplado", 2016]] as [string, string, string, number][]) {
    const e = await prisma.equipo.create({ data: { categoria: "ACOPLADO", tipoId: await tipo(t), interno, patente, marca: "Helvética", anio, estadoId: disponible, esDemo } });
    await prisma.historialEstadoEquipo.create({ data: { equipoId: e.id, estadoId: disponible, desde: dias(-60), motivo: "Carga inicial demo", usuarioId: admin.id } });
    acoplados.push(e);
  }
  for (const [interno, t, marca, modelo, horas] of [["T-01", "Tractor", "John Deere", "7230J", 6400], ["T-02", "Tractor", "Pauny", "EVO 250", 3900], ["COS-01", "Cosechadora", "Case IH", "Axial-Flow 8250", 2100], ["SEM-01", "Sembradora", "Agrometal", "MXY 2", 0], ["PUL-01", "Pulverizadora", "Pla", "MAP II 3250", 1800], ["CTA-01", "Camioneta", "Toyota", "Hilux SRV", 0]] as [string, string, string, string, number][]) {
    const e = await prisma.equipo.create({ data: { categoria: "OTRO", tipoId: await tipo(t), interno, marca, modelo, horas: horas || null, estadoId: disponible, esDemo } });
    await prisma.historialEstadoEquipo.create({ data: { equipoId: e.id, estadoId: disponible, desde: dias(-60), motivo: "Carga inicial demo", usuarioId: admin.id } });
  }

  // Transporte: lugares, tarifas y 30 viajes con retornos
  const lugar = async (nombre: string, localidad: string, provincia: string, z: string, km: number) =>
    prisma.lugar.create({ data: { nombre: `[DEMO] ${nombre}`, localidad, provincia, zonaId: await zona(z), kmDesdeBase: km, esDemo } });
  const L = {
    base: await lugar("Base Pergamino", "Pergamino", "Buenos Aires", "Local", 0),
    esperanza: await lugar("Campo La Esperanza", "Pergamino", "Buenos Aires", "Local", 25),
    acopio: await lugar("Acopio Pampeano", "Pergamino", "Buenos Aires", "Local", 8),
    rosario: await lugar("Terminal Rosario", "Rosario", "Santa Fe", "Regional", 180),
    venado: await lugar("Cooperativa Venado Tuerto", "Venado Tuerto", "Santa Fe", "Regional", 150),
    quequen: await lugar("Puerto Quequén", "Necochea", "Buenos Aires", "Larga distancia", 560),
    bahia: await lugar("Puerto Bahía Blanca", "Bahía Blanca", "Buenos Aires", "Larga distancia", 690),
    tercero: await lugar("Molino Río Tercero", "Río Tercero", "Córdoba", "Larga distancia", 420),
  };
  const [soja, maiz, trigo, fert] = [await producto("Soja"), await producto("Maíz"), await producto("Trigo"), await producto("Fertilizante")];
  const desde = dias(-120);
  await prisma.tarifa.createMany({
    data: [
      { nombre: "[DEMO] Soja a Rosario", modalidad: "POR_TONELADA", valor: "16500", destinoId: L.rosario.id, productoId: soja, vigenciaDesde: desde, esDemo },
      { nombre: "[DEMO] Granos a Rosario", modalidad: "POR_TONELADA", valor: "15800", destinoId: L.rosario.id, vigenciaDesde: desde, esDemo },
      { nombre: "[DEMO] Puerto Quequén", modalidad: "POR_TONELADA", valor: "34000", destinoId: L.quequen.id, vigenciaDesde: desde, esDemo },
      { nombre: "[DEMO] Bahía Blanca", modalidad: "POR_TONELADA", valor: "39500", destinoId: L.bahia.id, vigenciaDesde: desde, esDemo },
      { nombre: "[DEMO] Molino Río Tercero (cliente)", modalidad: "POR_TONELADA", valor: "27000", clienteId: clientes[2].id, destinoId: L.tercero.id, vigenciaDesde: desde, esDemo },
      { nombre: "[DEMO] Regional por km", modalidad: "POR_KM", valor: "2600", zonaId: await zona("Regional"), vigenciaDesde: desde, esDemo },
      { nombre: "[DEMO] Local por viaje", modalidad: "POR_VIAJE", valor: "210000", zonaId: await zona("Local"), vigenciaDesde: desde, esDemo },
      { nombre: "[DEMO] Larga distancia por km", modalidad: "POR_KM", valor: "2300", zonaId: await zona("Larga distancia"), vigenciaDesde: desde, esDemo },
    ],
  });

  const rutas: [keyof typeof L, keyof typeof L, number, number][] = [
    ["esperanza", "rosario", 1, soja], ["acopio", "quequen", 3, trigo], ["esperanza", "tercero", 2, maiz], ["acopio", "bahia", 0, trigo],
    ["esperanza", "venado", 4, soja], ["acopio", "rosario", 1, maiz], ["esperanza", "acopio", 0, soja],
  ];
  let creados = 0;
  // 30 viajes: idas con sus retornos; los 3 últimos quedan en curso (en camiones distintos)
  for (let n = 0, dia = -44; creados < 30; n++, dia += 2) {
    const [o, d, cli, prod] = rutas[n % rutas.length];
    const lejos = ["quequen", "bahia", "tercero"].includes(d);
    const p = { dia, cli, o, d, prod, t: String(28 + (n % 5) + 0.5), cam: creados >= 27 ? creados - 27 : n % 5, fin: creados < 27, ret: lejos ? (n % 3 === 0 ? "vacio" : n % 4 === 3 ? "pendiente" : "vuelta") : undefined };
    const cam = camiones[p.cam];
    const km = Math.abs(L[p.d].kmDesdeBase! - L[p.o].kmDesdeBase!) || 20;
    const r = await guardarViaje({
      fecha: iso(dias(p.dia)), clienteId: String(clientes[p.cli].id), origenId: String(L[p.o].id), destinoId: String(L[p.d].id), productoId: String(p.prod),
      toneladas: p.t, camionId: String(cam.id), acopladoId: String(acoplados[p.cam].id), choferId: String(choferes[p.cam].id), kmEstimados: String(km),
    }, null, admin.id);
    if (!r.ok) throw new Error(`Demo viaje: ${JSON.stringify(r.errores)}`);
    await prisma.viaje.update({ where: { id: r.id }, data: { esDemo } });
    creados++;
    if (km > 100) await agregarGasto(r.id, { tipo: "PEAJE", descripcion: "Peajes ruta", importe: String(Math.round(km * 45)), fecha: iso(dias(p.dia)) }, admin.id);
    if (km > 300) await agregarGasto(r.id, { tipo: "VIATICO", descripcion: "Comidas y descanso", importe: "38000", fecha: iso(dias(p.dia)) }, admin.id);
    if (!p.fin) {
      await cambiarEstadoViaje(r.id, p.cam % 2 ? "EN_VIAJE" : "CARGANDO", admin.id);
      continue;
    }
    await cambiarEstadoViaje(r.id, "EN_VIAJE", admin.id);
    await cambiarEstadoViaje(r.id, "FINALIZADO", admin.id, { kmReales: Math.round(km * (p.cam === 3 ? 1.3 : 1.04)) });
    if (p.ret === "vacio") await marcarRetorno(r.id, "VACIO", km, admin.id);
    if (p.ret === "vuelta" && creados < 30) {
      const v = await guardarViaje({
        fecha: iso(dias(p.dia + 1)), clienteId: String(clientes[5].id), origenId: String(L[p.d].id), destinoId: String(L.acopio.id), productoId: String(fert),
        toneladas: "27", camionId: String(cam.id), acopladoId: String(acoplados[p.cam].id), choferId: String(choferes[p.cam].id), kmEstimados: String(km), viajeIdaId: String(r.id),
      }, null, admin.id);
      if (!v.ok) throw new Error(`Demo retorno: ${JSON.stringify(v.errores)}`);
      await prisma.viaje.update({ where: { id: v.id }, data: { esDemo } });
      creados++;
      await cambiarEstadoViaje(v.id, "FINALIZADO", admin.id, { kmReales: km + 10 });
    }
  }
  // Un camión en mantenimiento y otro parado para ver alertas
  const { sincronizarEstadoEquipo } = await import("./flota");
  await prisma.$transaction(async (tx) => {
    await sincronizarEstadoEquipo(tx, camiones[2].id, "Mantenimiento", "Service 750.000 km (demo)", admin.id);
  });
  return `Datos demo cargados: 3 campos, 9 lotes, 6 clientes, 7 proveedores, 6 choferes, 5 camiones, 5 acoplados, 6 equipos, 8 lugares, 8 tarifas y ${creados} viajes. Usuario de chofer demo: ${EMAIL_CHOFER_DEMO} (misma clave inicial que el administrador).`;
}
