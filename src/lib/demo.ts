// Datos DEMO ficticios y coherentes (marcados es_demo = true), cargables y borrables desde
// Configuración o por consola (npm run db:seed:demo / db:demo:borrar).
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { prisma } from "./db";
import { guardarViaje, cambiarEstadoViaje, marcarRetorno, agregarGasto } from "./viajes/servicio";
import { ingresarStock } from "./agro/stock";
import { crearLabor } from "./agro/labores";
import { crearGasto } from "./agro/gastos";
import { calcularComisionAgricola } from "./agro/comisiones";
import { crearAdelanto, crearLiquidacion, cambiarEstadoLiquidacion, agregarItemManual } from "./liquidaciones";
import { crearCarga } from "./flota/combustible";
import { crearMantenimiento } from "./flota/mantenimiento";
import { altaCubiertas, instalarCubierta, retirarCubierta, cambiarEstadoCubierta } from "./flota/cubiertas";
import { crearOrden, cambiarEstadoOrden, recibirOrden, type EntradaOrden } from "./compras/ordenes";
import { todosLosPermisos } from "./permisos-catalogo";
import { emitirComprobanteCliente, registrarCobranza } from "./finanzas/ventas";
import { registrarComprobanteProveedor, registrarPago } from "./finanzas/proveedores";
import { transferirEntreCuentas, registrarMovimientoDirecto } from "./finanzas/tesoreria";

const dias = (n: number) => new Date(Date.now() + n * 86400000);
const fecha = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const EMAIL_CHOFER_DEMO = "chofer.demo@erp.local";
const CUITS_DEMO = ["30-70123456-8", "30-71234567-1", "30-68765432-9", "30-70998877-4", "30-71122334-3", "30-69988776-1"];

/** Usuarios DEMO, uno por rol, para probar permisos en las pruebas online (FB-055). Dominio ficticio @demo.erp. */
export const USUARIOS_DEMO = [
  { rol: "ADMINISTRADOR", email: "administrador@demo.erp", nombre: "Demo · Administrador" },
  { rol: "ADMINISTRACION", email: "administracion@demo.erp", nombre: "Demo · Administración" },
  { rol: "LOGISTICA", email: "logistica@demo.erp", nombre: "Demo · Logística" },
  { rol: "CAMPO", email: "campo@demo.erp", nombre: "Demo · Campo" },
  { rol: "CONSULTA", email: "consulta@demo.erp", nombre: "Demo · Consulta" },
] as const;

/** Crea (o reactiva) los usuarios demo. Clave: DEMO_PASSWORD, o la inicial del administrador; si no hay ninguna, una al azar. */
export async function crearUsuariosDemo(): Promise<string> {
  const clave = process.env.DEMO_PASSWORD || process.env.SEED_ADMIN_PASSWORD || randomBytes(9).toString("base64url");
  const hash = await bcrypt.hash(clave, 11);
  for (const d of USUARIOS_DEMO) {
    const rol = await prisma.rol.findUnique({ where: { codigo: d.rol } });
    if (!rol) continue;
    await prisma.usuario.upsert({ where: { email: d.email }, update: { activo: true }, create: { nombre: d.nombre, email: d.email, rolId: rol.id, passwordHash: hash } });
  }
  const origen = process.env.DEMO_PASSWORD ? "la clave demo configurada" : process.env.SEED_ADMIN_PASSWORD ? "la misma clave inicial que el administrador" : `la clave ${clave}`;
  return `Usuarios demo (uno por rol): ${USUARIOS_DEMO.map((d) => d.email).join(", ")}, con ${origen}.`;
}

/** true si la base no tiene NINGÚN dato de negocio (ni real ni demo): solo ahí se puede cargar demo automáticamente. */
export async function baseSinDatos() {
  const [c, p, ca, ch, e, v] = await Promise.all([prisma.cliente.count(), prisma.proveedor.count(), prisma.campo.count(), prisma.chofer.count(), prisma.equipo.count(), prisma.viaje.count()]);
  return c + p + ca + ch + e + v === 0;
}

export async function hayDemo() {
  return (await prisma.equipo.count({ where: { esDemo: true } })) > 0;
}

export async function borrarDemo(): Promise<string> {
  const equipos = (await prisma.equipo.findMany({ where: { esDemo: true }, select: { id: true } })).map((e) => e.id);
  const viajes = (await prisma.viaje.findMany({ where: { esDemo: true }, select: { id: true } })).map((v) => v.id);
  try {
    await prisma.$transaction(async (tx) => {
      // Finanzas (Etapa 7)
      await tx.movimientoTesoreria.deleteMany({ where: { OR: [{ esDemo: true }, { cuenta: { esDemo: true } }] } });
      await tx.cobranza.deleteMany({ where: { OR: [{ esDemo: true }, { cliente: { esDemo: true } }] } });
      await tx.pago.deleteMany({ where: { OR: [{ esDemo: true }, { proveedor: { esDemo: true } }] } });
      await tx.viaje.updateMany({ where: { factura: { esDemo: true } }, data: { facturaId: null } });
      await tx.comprobanteCliente.updateMany({ where: { esDemo: true }, data: { comprobanteAsociadoId: null } });
      await tx.comprobanteCliente.deleteMany({ where: { esDemo: true } });
      await tx.comprobanteProveedor.updateMany({ where: { esDemo: true }, data: { comprobanteAsociadoId: null } });
      await tx.comprobanteProveedor.deleteMany({ where: { esDemo: true } });
      await tx.cuentaTesoreria.deleteMany({ where: { esDemo: true } });
      // Compras (Etapa 6): las recepciones borran sus ítems en cascada; los movimientos y cubiertas demo se borran abajo
      const ocs = (await tx.ordenCompra.findMany({ where: { esDemo: true }, select: { id: true } })).map((o) => o.id);
      await tx.movimientoStock.deleteMany({ where: { recepcion: { ordenId: { in: ocs } } } });
      await tx.recepcion.deleteMany({ where: { ordenId: { in: ocs } } });
      await tx.ordenCompra.deleteMany({ where: { id: { in: ocs } } });
      // Flota (Etapa 5)
      await tx.cargaCombustible.deleteMany({ where: { OR: [{ esDemo: true }, { equipoId: { in: equipos } }] } });
      await tx.movimientoStock.deleteMany({ where: { mantenimiento: { OR: [{ esDemo: true }, { equipoId: { in: equipos } }] } } });
      await tx.mantenimiento.deleteMany({ where: { OR: [{ esDemo: true }, { equipoId: { in: equipos } }] } });
      const cubs = (await tx.cubierta.findMany({ where: { esDemo: true }, select: { id: true } })).map((c) => c.id);
      await tx.eventoCubierta.deleteMany({ where: { cubiertaId: { in: cubs } } });
      await tx.instalacionCubierta.deleteMany({ where: { OR: [{ cubiertaId: { in: cubs } }, { equipoId: { in: equipos } }] } });
      await tx.cubierta.deleteMany({ where: { id: { in: cubs } } });
      await tx.documento.deleteMany({ where: { esDemo: true } });
      await tx.gastoFlota.deleteMany({ where: { esDemo: true } });
      // Agricultura
      await tx.comisionAgricola.deleteMany({ where: { siembra: { esDemo: true } } });
      await tx.reglaComisionAgricola.deleteMany({ where: { nombre: { startsWith: "[DEMO]" } } });
      await tx.gastoDistribucion.deleteMany({ where: { OR: [{ gasto: { esDemo: true } }, { siembra: { esDemo: true } }] } });
      await tx.gastoAgricola.deleteMany({ where: { esDemo: true } });
      await tx.movimientoStock.deleteMany({ where: { OR: [{ esDemo: true }, { articulo: { esDemo: true } }, { labor: { esDemo: true } }] } });
      await tx.stockArticulo.deleteMany({ where: { articulo: { esDemo: true } } });
      await tx.labor.deleteMany({ where: { esDemo: true } });
      await tx.viaje.updateMany({ where: { cosecha: { esDemo: true } }, data: { cosechaId: null } });
      await tx.cosecha.deleteMany({ where: { esDemo: true } });
      await tx.siembra.deleteMany({ where: { esDemo: true } });
      await tx.articulo.deleteMany({ where: { esDemo: true } });
      // Transporte y maestros
      // Liquidaciones
      await tx.viaje.updateMany({ where: { liquidacion: { esDemo: true } }, data: { liquidacionId: null } });
      await tx.adelantoChofer.deleteMany({ where: { esDemo: true } });
      await tx.liquidacion.deleteMany({ where: { esDemo: true } });
      await tx.viaje.updateMany({ where: { comisionRegla: { esDemo: true } }, data: { comisionReglaId: null } });
      await tx.reglaComisionChofer.deleteMany({ where: { esDemo: true } });
      await tx.gastoViaje.deleteMany({ where: { viajeId: { in: viajes } } });
      await tx.historialEstadoViaje.deleteMany({ where: { viajeId: { in: viajes } } });
      await tx.viaje.updateMany({ where: { id: { in: viajes } }, data: { viajeIdaId: null } });
      await tx.viaje.deleteMany({ where: { id: { in: viajes } } });
      await tx.tarifa.deleteMany({ where: { esDemo: true } });
      await tx.lugar.deleteMany({ where: { esDemo: true } });
      await tx.unidad.deleteMany({ where: { esDemo: true } });
      await tx.historialEstadoEquipo.deleteMany({ where: { equipoId: { in: equipos } } });
      await tx.equipo.deleteMany({ where: { esDemo: true } });
      await tx.chofer.deleteMany({ where: { esDemo: true } });
      await tx.usoGanadero.deleteMany({ where: { OR: [{ esDemo: true }, { lote: { esDemo: true } }] } });
      await tx.lote.deleteMany({ where: { esDemo: true } });
      await tx.pagoArrendamiento.deleteMany({ where: { campo: { esDemo: true } } });
      await tx.contratoArrendamiento.deleteMany({ where: { campo: { esDemo: true } } });
      await tx.campo.deleteMany({ where: { esDemo: true } });
      await tx.cotizacion.deleteMany({ where: { fuente: "DEMO" } });
      await tx.campania.deleteMany({ where: { esDemo: true } });
      await tx.cliente.deleteMany({ where: { esDemo: true } });
      await tx.proveedor.deleteMany({ where: { esDemo: true } });
      await tx.sesion.deleteMany({ where: { usuario: { email: EMAIL_CHOFER_DEMO } } });
      await tx.usuario.updateMany({ where: { email: EMAIL_CHOFER_DEMO }, data: { activo: false } });
      // Usuarios demo por rol: se desactivan (no se borran: pueden tener auditoría asociada)
      await tx.sesion.deleteMany({ where: { usuario: { email: { endsWith: "@demo.erp" } } } });
      await tx.usuario.updateMany({ where: { email: { endsWith: "@demo.erp" } }, data: { activo: false } });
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
    if (!(await prisma.campania.findUnique({ where: { nombre } }))) await prisma.campania.create({ data: { nombre, ciclo: nombre, estado: est, fechaInicio: fecha(ini), fechaFin: fecha(fin), esDemo } });
  }

  const campos = [
    { nombre: "[DEMO] La Esperanza", ubicacion: "Pergamino, Buenos Aires", propietario: "Propio", superficieTotal: "850", superficieProductiva: "800", tenencia: "PROPIO", arrendamientoForma: "GRANO_HA", arrendamientoGrano: "SOJA", arrendamientoValorHa: "10", lotes: [["L1", 220], ["L2", 180], ["L3", 250], ["L4", 150]] as [string, number][] },
    { nombre: "[DEMO] El Ombú", ubicacion: "Venado Tuerto, Santa Fe", propietario: "Familia Rossi", superficieTotal: "420", superficieProductiva: "400", tenencia: "ALQUILADO", contrato: "Contrato 2024-017", inicioContrato: fecha("2024-06-01"), vencimientoContrato: dias(25), arrendamientoForma: "GRANO_HA", arrendamientoGrano: "SOJA", arrendamientoValorHa: "12", lotes: [["Norte", 210], ["Sur", 190]] as [string, number][] },
    { nombre: "[DEMO] San Jorge", ubicacion: "Marcos Juárez, Córdoba", propietario: "Agro Litoral SRL", superficieTotal: "600", superficieProductiva: "560", tenencia: "ALQUILADO", contrato: "Contrato 2025-003", inicioContrato: fecha("2025-06-01"), vencimientoContrato: fecha("2028-05-31"), arrendamientoForma: "MONTO_HA", arrendamientoMoneda: "USD", arrendamientoValorHa: "350", lotes: [["A", 200], ["B", 180], ["C", 180]] as [string, number][] },
  ];
  for (const { lotes, arrendamientoForma, arrendamientoGrano, arrendamientoMoneda, arrendamientoValorHa, ...c } of campos as (typeof campos[number] & { arrendamientoMoneda?: string; arrendamientoGrano?: string })[]) {
    const campo = await prisma.campo.create({ data: { ...c, esDemo } });
    // FB-178: el arrendamiento va en un contrato del campo
    await prisma.contratoArrendamiento.create({ data: { campoId: campo.id, arrendador: c.tenencia === "ALQUILADO" ? c.propietario : null, forma: arrendamientoForma, grano: arrendamientoGrano ?? null, moneda: arrendamientoMoneda ?? null, valorHa: arrendamientoValorHa, referencia: "contrato" in c ? (c as { contrato?: string }).contrato ?? null : null, inicio: (c as { inicioContrato?: Date }).inicioContrato ?? null, vencimiento: (c as { vencimientoContrato?: Date }).vencimientoContrato ?? null } });
    await prisma.lote.createMany({ data: lotes.map(([nombre, sup]) => ({ campoId: campo.id, nombre, superficie: sup, superficieProductiva: sup - 5, esDemo })) });
  }
  // Cotizaciones demo (FB-080): días hábiles de los últimos 15 meses (no pisa las reales), y un pago del arrendamiento
  const hoyD = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const cotiz: { tipo: string; fecha: Date; valor: string; fuente: string }[] = [];
  const base: Record<string, [number, number]> = { DOLAR: [1000, 1450], SOJA: [290000, 335000], MAIZ: [185000, 215000], TRIGO: [195000, 225000], GIRASOL: [340000, 380000], SORGO: [160000, 185000], CARNE: [2400, 3300] };
  for (let i = 450; i >= 0; i--) {
    const f = new Date(hoyD.getTime() - i * 86400000);
    if (f.getUTCDay() === 0 || f.getUTCDay() === 6) continue;
    for (const [tipo, [ini, fin]] of Object.entries(base)) cotiz.push({ tipo, fecha: f, valor: (ini + ((fin - ini) * (450 - i)) / 450).toFixed(2), fuente: "DEMO" });
  }
  await prisma.cotizacion.createMany({ data: cotiz, skipDuplicates: true });

  const clientes: { id: number }[] = [];
  for (const [i, [razonSocial, localidad, provincia]] of [
    ["[DEMO] Acopio Pampeano SA", "Pergamino", "Buenos Aires"],
    ["[DEMO] Cereales del Litoral SRL", "Rosario", "Santa Fe"],
    ["[DEMO] Molinos Río Tercero SA", "Río Tercero", "Córdoba"],
    ["[DEMO] Terminal Puerto Quequén SA", "Necochea", "Buenos Aires"],
    ["[DEMO] Cooperativa Agrícola Unión", "Venado Tuerto", "Santa Fe"],
    ["[DEMO] Fertilizantes del Sur SA", "Bahía Blanca", "Buenos Aires"],
  ].entries()) clientes.push(await prisma.cliente.create({ data: { razonSocial, localidad, provincia, condicionFiscal: "RI", cuit: CUITS_DEMO[i], esDemo } }));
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
      data: {
        apellido, nombre, dni, telefono: `+54 9 2477 ${dni.slice(-6)}`, licenciaCategoria: "E1", licenciaNumero: dni, licenciaVencimiento: dias(venc), fechaIngreso: fecha("2022-03-01"), estado: "ACTIVO",
        porcentajeComision: "8", modalidadLiquidacion: i === 1 ? "SUELDO_FIJO_COMISION" : "PORCENTAJE_FACTURACION", sueldoFijo: i === 1 ? "650000" : null, usuarioId: i === 0 ? usuarioChofer.id : null, esDemo,
      },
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

  // Transporte: lugares, equipos completos y 30 viajes con sus tarifas y retornos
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
  // Reglas de comisión de choferes (se congelan en cada viaje al asignar el chofer)
  await prisma.reglaComisionChofer.createMany({
    data: [
      { nombre: "[DEMO] General 8 %", base: "FACTURACION", valor: "8", vigenciaDesde: desde, esDemo },
      { nombre: "[DEMO] Larga distancia 10 %", base: "FACTURACION", valor: "10", zonaId: await zona("Larga distancia"), vigenciaDesde: desde, esDemo },
      { nombre: "[DEMO] Local $ fijo por viaje", base: "VIAJE", valor: "25000", zonaId: await zona("Local"), vigenciaDesde: desde, esDemo },
    ],
  });
  // Equipos completos: cada tractor con su acoplado y su chofer habitual
  const unidades: { id: number }[] = [];
  for (let i = 0; i < 5; i++) {
    unidades.push(await prisma.unidad.create({ data: { nombre: `[DEMO] Equipo ${i + 1}`, camionId: camiones[i].id, acopladoId: acoplados[i].id, choferId: choferes[i].id, esDemo } }));
  }
  // Tarifas de referencia por destino ($/t cliente) y tarifa del chofer ($/t)
  const tarifaTn: Record<string, [string, string]> = {
    rosario: ["16500", "1300"], venado: ["14800", "1200"], quequen: ["34000", "2700"], bahia: ["39500", "3100"], tercero: ["27000", "2200"], acopio: ["9500", "800"],
  };
  const fletero = await prisma.proveedor.create({ data: { razonSocial: "[DEMO] Transportes Rivadavia (fletero)", rubro: "TRANSPORTE", condicionFiscal: "RI", condicionesPago: "15 días", esDemo } });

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
    const km = Math.abs(L[p.d].kmDesdeBase! - L[p.o].kmDesdeBase!) || 20;
    const [tCli, tCho] = tarifaTn[p.d] ?? ["12000", "1000"];
    // Cada 6 viajes, uno con equipo de tercero (fletero)
    const tercero = p.fin && n % 6 === 5;
    const tnO = Number(p.t);
    const r = await guardarViaje({
      fecha: iso(dias(p.dia)), clienteId: String(clientes[p.cli].id), origenId: String(L[p.o].id), destinoId: String(L[p.d].id), productoId: String(p.prod), toneladas: p.t,
      ...(tercero
        ? { tipoTransporte: "CONTRATADO", transportistaId: String(fletero.id), tarifaFleteroModalidad: "POR_TONELADA", tarifaFleteroValor: String(Math.round(Number(tCli) * 0.85)) }
        : { unidadId: String(unidades[p.cam].id), choferId: String(choferes[p.cam].id), tarifaChoferModalidad: "TONELADA", tarifaChoferValor: tCho }),
      tarifaClienteModalidad: "POR_TONELADA", tarifaClienteValor: tCli,
    }, null, admin.id);
    if (!r.ok) throw new Error(`Demo viaje: ${JSON.stringify(r.errores)}`);
    await prisma.viaje.update({ where: { id: r.id }, data: { esDemo } });
    creados++;
    if (km > 100) await agregarGasto(r.id, { tipo: "PEAJE", descripcion: "Peajes ruta", importe: String(Math.round(km * 45)), fecha: iso(dias(p.dia)) }, admin.id);
    if (km > 300) await agregarGasto(r.id, { tipo: "VIATICO", descripcion: "Comidas y descanso", importe: "38000", fecha: iso(dias(p.dia)) }, admin.id);
    // Con equipo y chofer (o fletero) el viaje ya queda En viaje al guardarlo (estado automático, FB-031)
    if (!p.fin) continue;
    // Merma de descarga entre 0,1 % y 0,6 % (a veces algo más, para ver la diferencia)
    const merma = (n % 7 === 3 ? 1.4 : 0.1 + (n % 6) * 0.1) / 100;
    await cambiarEstadoViaje(r.id, "FINALIZADO", admin.id, { toneladasDestino: (tnO * (1 - merma)).toFixed(3) });
    if (p.ret === "vacio") await marcarRetorno(r.id, "SIN_RETORNO", admin.id);
    if (p.ret === "vuelta" && creados < 30 && !tercero) {
      const v = await guardarViaje({
        fecha: iso(dias(p.dia + 1)), clienteId: String(clientes[5].id), origenId: String(L[p.d].id), destinoId: String(L.acopio.id), productoId: String(fert), toneladas: "27",
        unidadId: String(unidades[p.cam].id), choferId: String(choferes[p.cam].id), viajeIdaId: String(r.id),
        tarifaClienteModalidad: "POR_TONELADA", tarifaClienteValor: String(Math.round(Number(tCli) * 0.7)), tarifaChoferModalidad: "TONELADA", tarifaChoferValor: String(Math.round(Number(tCho) * 0.7)),
      }, null, admin.id);
      if (!v.ok) throw new Error(`Demo retorno: ${JSON.stringify(v.errores)}`);
      await prisma.viaje.update({ where: { id: v.id }, data: { esDemo } });
      creados++;
      await cambiarEstadoViaje(v.id, "FINALIZADO", admin.id, { toneladasDestino: "26.9" });
    }
  }
  // Un camión en mantenimiento y otro parado para ver alertas
  const { sincronizarEstadoEquipo } = await import("./flota/estados");
  await prisma.$transaction(async (tx) => {
    await sincronizarEstadoEquipo(tx, camiones[2].id, "Mantenimiento", "Service 750.000 km (demo)", admin.id);
  });
  // Adelantos y liquidaciones: el mes anterior liquidado y pagado para dos choferes; otro en borrador
  const mesPasadoDesde = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1));
  const mesPasadoHasta = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 0));
  let nLiq = 0;
  for (const [i, ch] of choferes.slice(0, 3).entries()) {
    await crearAdelanto({ choferId: ch.id, fecha: new Date(mesPasadoDesde.getTime() + 10 * 86400000), importe: "80000", concepto: "Anticipo quincena (demo)", medio: "Transferencia", esDemo }, admin.id);
    try {
      const id = await crearLiquidacion({ choferId: ch.id, desde: mesPasadoDesde, hasta: mesPasadoHasta, esDemo }, admin.id);
      nLiq++;
      if (i === 0) await agregarItemManual(id, { tipo: "ADICIONAL", descripcion: "Premio por cero incidentes", importe: "30000" }, admin.id);
      if (i < 2) {
        await cambiarEstadoLiquidacion(id, "REVISADA", admin.id);
        await cambiarEstadoLiquidacion(id, "APROBADA", admin.id);
        if (i === 0) await cambiarEstadoLiquidacion(id, "PAGADA", admin.id, { fechaPago: new Date(mesPasadoHasta.getTime() + 5 * 86400000), medioPago: "Transferencia" });
      }
    } catch { /* sin viajes en el período: queda el adelanto pendiente */ }
  }
  const agro = await cargarDemoAgro(admin.id);
  const flota = await cargarDemoFlota(admin.id, camiones, choferes);
  const compras = await cargarDemoCompras(admin.id, camiones);
  const finanzas = await cargarDemoFinanzas(admin.id);
  const usuariosDemo = await crearUsuariosDemo();
  return `${usuariosDemo} Datos demo cargados: 3 campos, 9 lotes, 6 clientes, 7 proveedores, 6 choferes, 5 equipos (tractor + acoplado), 6 máquinas, 8 lugares, 3 reglas de comisión, ${creados} viajes, ${nLiq} liquidaciones, ${agro}, flota (${flota}), ${compras} y ${finanzas}. Usuario de chofer demo: ${EMAIL_CHOFER_DEMO} (misma clave inicial que el administrador).`;
}

/** Agricultura demo: siembras 2025/2026 (cosechadas) y 2026/2027 (en curso), insumos, labores, gastos, cosechas y comisiones. */
async function cargarDemoAgro(adminId: number): Promise<string> {
  const esDemo = true;
  const camp = async (n: string) => prisma.campania.findUniqueOrThrow({ where: { nombre: n } });
  const [c25, c26] = [await camp("2025/2026"), await camp("2026/2027")];
  const cultivo = async (n: string) => (await prisma.cultivo.findUniqueOrThrow({ where: { nombre: n } })).id;
  const [soja, maiz, trigo] = [await cultivo("Soja"), await cultivo("Maíz"), await cultivo("Trigo")];
  const lotes = await prisma.lote.findMany({ where: { esDemo: true }, include: { campo: true }, orderBy: { id: "asc" } });
  const dep = await prisma.deposito.findUniqueOrThrow({ where: { nombre: "Depósito principal" } });
  const tipo = async (n: string) => (await prisma.tipoLabor.findUniqueOrThrow({ where: { nombre: n } })).id;
  const proveedor = async (n: string) => (await prisma.proveedor.findFirstOrThrow({ where: { razonSocial: n } })).id;
  const categoria = async (n: string) => (await prisma.categoriaGasto.findUniqueOrThrow({ where: { nombre: n } })).id;

  // Insumos con stock inicial
  const insumos: Record<string, number> = {};
  for (const [nombre, categoriaIns, unidad, cant, costo, min] of [
    ["[DEMO] Semilla soja DM 46R18", "SEMILLA", "KG", 200000, 950, 10000],
    ["[DEMO] Semilla maíz DK 72-10 (bolsa)", "SEMILLA", "BOLSA", 3000, 210000, 150],
    ["[DEMO] Glifosato 66,2 %", "HERBICIDA", "L", 20000, 7800, 1500],
    ["[DEMO] Atrazina 90 %", "HERBICIDA", "KG", 3000, 9500, 300],
    ["[DEMO] Fosfato monoamónico (MAP)", "FERTILIZANTE", "KG", 250000, 1150, 20000],
    ["[DEMO] Urea granulada", "FERTILIZANTE", "KG", 120000, 820, 10000],
    ["[DEMO] Fungicida estrobilurina + triazol", "FUNGICIDA", "L", 1500, 42000, 100],
    ["[DEMO] Inoculante soja", "INOCULANTE", "L", 500, 18000, 30],
  ] as [string, string, string, number, number, number][]) {
    const a = await prisma.articulo.create({ data: { nombre, tipo: "INSUMO_AGRO", categoria: categoriaIns, unidad, stockMinimo: String(min), esDemo } });
    insumos[nombre] = a.id;
    await ingresarStock({ articuloId: a.id, depositoId: dep.id, cantidad: String(cant), costoUnitario: String(costo), fecha: dias(-400), proveedorId: await proveedor("[DEMO] Agroinsumos Pergamino"), comprobante: "Remito demo", esDemo }, adminId);
  }
  const ins = (n: string) => String(insumos[`[DEMO] ${n}`]);

  // Siembras: plan por lote (cultivo 25/26 y 26/27)
  const siembras: { id: number; campaniaId: number; loteId: number; ha: number; cultivoId: number; rinde: number }[] = [];
  const plan: [number, number, number][] = [[soja, maiz, 3400], [maiz, soja, 9200], [soja, soja, 3100], [trigo, maiz, 4200], [soja, maiz, 2900], [maiz, soja, 8700], [soja, trigo, 3600], [maiz, soja, 7900], [soja, maiz, 3300]];
  for (const [i, l] of lotes.entries()) {
    const [cul25, cul26, rinde] = plan[i % plan.length];
    const ha = Number(l.superficie) - 5;
    for (const [campania, cul, estado] of [[c25, cul25, "CERRADA"], [c26, cul26, "SEMBRADA"]] as const) {
      const nombreCultivo = (await prisma.cultivo.findUniqueOrThrow({ where: { id: cul } })).nombre;
      const s = await prisma.siembra.create({
        data: { nombre: `${campania.nombre} · ${l.campo.nombre} · ${l.nombre} · ${nombreCultivo}`, campaniaId: campania.id, loteId: l.id, cultivoId: cul, superficieSembrada: String(ha), fechaSiembra: campania === c25 ? fecha("2025-11-10") : dias(-20), estado, esDemo },
      });
      siembras.push({ id: s.id, campaniaId: campania.id, loteId: l.id, ha, cultivoId: cul, rinde: campania === c25 ? rinde : 0 });
    }
  }

  // Labores con consumo de insumos (dosis por ha)
  const contratista = await proveedor("[DEMO] Siembras Martínez (contratista)");
  let nLabores = 0;
  for (const s of siembras) {
    const base = s.campaniaId === c25.id ? "2025-" : "";
    const f = (mmdd: string) => (base ? `${base}${mmdd}` : iso(dias(-25)));
    const esSoja = s.cultivoId === soja, esMaiz = s.cultivoId === maiz;
    const lab = async (fechaLab: string, t: string, costoHa: number, insumosLab: [string, string][]) => {
      const r = await crearLabor({ fecha: fechaLab, campaniaId: String(s.campaniaId), loteId: String(s.loteId), siembraId: String(s.id), tipoLaborId: String(await tipo(t)), hectareas: String(s.ha), contratistaId: String(contratista), costoServicio: String(costoHa * s.ha), combustibleLitros: String(Math.round(s.ha * 6)), insumos: insumosLab.map(([n, dosis]) => ({ articuloId: ins(n), depositoId: String(dep.id), dosisHa: dosis })), esDemo }, adminId);
      if (!r.ok) throw new Error(`Demo labor: ${JSON.stringify(r.errores)}`);
      nLabores++;
    };
    await lab(f("10-20"), "Pulverización", 9000, [["Glifosato 66,2 %", "2,5"], ...(esMaiz ? [["Atrazina 90 %", "1"] as [string, string]] : [])]);
    if (s.campaniaId === c25.id || s.cultivoId !== trigo) {
      await lab(f("11-10"), "Siembra", 45000, esSoja ? [["Semilla soja DM 46R18", "70"], ["Inoculante soja", "0,1"]] : esMaiz ? [["Semilla maíz DK 72-10 (bolsa)", "1"], ["Fosfato monoamónico (MAP)", "100"]] : [["Fosfato monoamónico (MAP)", "80"]]);
    }
    if (s.campaniaId === c25.id && esMaiz) await lab("2025-12-15", "Fertilización", 12000, [["Urea granulada", "120"]]);
    if (s.campaniaId === c25.id && esSoja) await lab("2026-01-20", "Pulverización", 9000, [["Fungicida estrobilurina + triazol", "0,4"]]);
  }

  // Cosechas 2025/2026 (maíz tardío cosechado en agosto: vinculado a viajes demo)
  const precios: Record<number, number> = { [soja]: 310000, [maiz]: 165000, [trigo]: 195000 };
  let nCosechas = 0;
  for (const s of siembras.filter((x) => x.campaniaId === c25.id)) {
    const tn = Math.round((s.rinde * s.ha) / 1000);
    const f1 = s.cultivoId === maiz ? dias(-40) : s.cultivoId === trigo ? fecha("2025-12-10") : fecha("2026-04-15");
    const partes = [Math.round(tn * 0.6), tn - Math.round(tn * 0.6)];
    for (const [k, t] of partes.entries()) {
      const precio = precios[s.cultivoId];
      await prisma.cosecha.create({ data: { siembraId: s.id, fecha: new Date(f1.getTime() + k * 3 * 86400000), toneladas: String(t), humedad: s.cultivoId === maiz ? "15.5" : "13.0", precioTn: String(precio), ingreso: String(t * precio), destino: k === 0 ? "Acopio Pampeano" : "Silo bolsa en campo", esDemo } });
      nCosechas++;
    }
    await prisma.siembra.update({ where: { id: s.id }, data: { hectareasCosechadas: String(s.ha) } });
  }
  // Gastos agrícolas prorrateados
  for (const [campania, desc, cat, importe, metodo, campoNombre] of [
    [c25, "[DEMO] Alquiler El Ombú 2025/2026", "Alquiler", "52000000", "HECTAREAS", "[DEMO] El Ombú"],
    [c25, "[DEMO] Alquiler San Jorge 2025/2026", "Alquiler", "98000000", "HECTAREAS", "[DEMO] San Jorge"],
    [c25, "[DEMO] Seguro agrícola granizo", "Seguros", "18500000", "HECTAREAS", null],
    [c25, "[DEMO] Asesoramiento agronómico", "Asesoramiento técnico", "9600000", "PRODUCCION", null],
    [c26, "[DEMO] Alquiler El Ombú 2026/2027", "Alquiler", "58000000", "HECTAREAS", "[DEMO] El Ombú"],
    [c26, "[DEMO] Seguro agrícola 2026/2027", "Seguros", "21000000", "HECTAREAS", null],
  ] as [typeof c25, string, string, string, string, string | null][]) {
    const campoId = campoNombre ? (await prisma.campo.findFirstOrThrow({ where: { nombre: campoNombre } })).id : null;
    const r = await crearGasto({ fecha: iso(campania === c25 ? fecha("2025-09-01") : dias(-15)), campaniaId: String(campania.id), categoriaId: String(await categoria(cat)), descripcion: desc, importe, clase: "INDIRECTO", metodo, campoId: campoId ? String(campoId) : "", esDemo }, adminId);
    if (!r.ok) throw new Error(`Demo gasto: ${r.error}`);
  }

  // Regla de comisión y comisiones calculadas para la soja 2025/2026
  const regla = await prisma.reglaComisionAgricola.create({ data: { nombre: "[DEMO] Premio encargado soja", beneficiario: "Encargado de campo (demo)", cultivoId: soja, base: "MARGEN", escalas: "0-2800: 1\n2800-3400: 2\n3400-: 3", vigenciaDesde: fecha("2025-06-01") } });
  let nCom = 0;
  for (const s of siembras.filter((x) => x.campaniaId === c25.id && x.cultivoId === soja)) {
    await calcularComisionAgricola(s.id, regla.id, adminId);
    nCom++;
  }
  return `agricultura (${siembras.length} siembras, 8 insumos, ${nLabores} labores, ${nCosechas} cosechas, 6 gastos, ${nCom} comisiones)`;
}

/** Flota (Etapa 5): combustible con un consumo anormal, services con repuestos del stock, cubiertas, documentos y gastos. */
async function cargarDemoFlota(adminId: number, camiones: { id: number }[], choferes: { id: number }[]): Promise<string> {
  const esDemo = true;
  const dep = await prisma.deposito.findUniqueOrThrow({ where: { nombre: "Depósito principal" } });
  const prov = async (n: string) => (await prisma.proveedor.findFirstOrThrow({ where: { razonSocial: n } })).id;
  const ypf = await prov("[DEMO] YPF Estación Ruta 8");
  const taller = await prov("[DEMO] Taller Hidráulica Sur");
  const gomeria = await prov("[DEMO] Neumáticos del Centro");
  const seguros = await prov("[DEMO] La Segunda Seguros");
  // Repuestos con stock
  const rep: Record<string, number> = {};
  for (const [nombre, categoria, unidad, cant, costo, min] of [
    ["[DEMO] Filtro de aceite", "FILTRO", "UNIDAD", 12, 38000, 4], ["[DEMO] Filtro de combustible", "FILTRO", "UNIDAD", 10, 42000, 4],
    ["[DEMO] Aceite motor 15W40", "LUBRICANTE", "L", 400, 9500, 100], ["[DEMO] Pastillas de freno (juego)", "FRENOS", "UNIDAD", 4, 185000, 2],
  ] as [string, string, string, number, number, number][]) {
    const a = await prisma.articulo.create({ data: { nombre, tipo: "REPUESTO", categoria, unidad, stockMinimo: String(min), esDemo } });
    await ingresarStock({ articuloId: a.id, depositoId: dep.id, cantidad: String(cant), costoUnitario: String(costo), fecha: dias(-120), proveedorId: await prov("[DEMO] Repuestos Scania Norte"), comprobante: "Factura demo", esDemo }, adminId);
    rep[nombre] = a.id;
  }
  // Combustible: cada camión carga tanque lleno cada ~4 días (≈36 l/100 km); C-03 tiene un tramo con consumo anormal
  let nCargas = 0;
  for (const [i, cam] of camiones.entries()) {
    const eq = await prisma.equipo.findUniqueOrThrow({ where: { id: cam.id } });
    const viajes = await prisma.viaje.findMany({ where: { camionId: cam.id, esDemo: true }, orderBy: { fecha: "asc" } });
    let km = (eq.kilometros ?? 0) - 12 * 500;
    for (let k = 0; k < 12; k++) {
      const tramo = 420 + ((k * 37 + i * 91) % 160);
      km += tramo;
      const l100 = i === 2 && k === 9 ? 47 : 35 + ((k + i) % 3);
      const dia = -46 + k * 4 + (i % 2);
      const viaje = viajes.find((v) => Math.abs((v.fecha.getTime() - Date.now()) / 86400000 - dia) <= 2);
      const r = await crearCarga({
        fecha: iso(dias(dia)), equipoId: String(cam.id), choferId: String(choferes[i].id), proveedorId: String(ypf), viajeId: viaje ? String(viaje.id) : undefined,
        litros: String(k === 0 ? 400 : Math.round((tramo * l100) / 100)), precioLitro: "1250", odometro: String(km), tanqueLleno: true, comprobante: `T-${1000 + nCargas}`, esDemo,
      }, adminId);
      if (!r.ok) throw new Error(`Demo combustible: ${JSON.stringify(r.errores)}`);
      nCargas++;
    }
  }
  // Mantenimientos: service con repuestos del stock; C-05 con el próximo service ya pasado; un correctivo
  let nMant = 0;
  for (const [i, cam] of camiones.entries()) {
    const eq = await prisma.equipo.findUniqueOrThrow({ where: { id: cam.id } });
    const kmService = (eq.kilometros ?? 0) - (i === 4 ? 21500 : 8000 + i * 1500);
    const r = await crearMantenimiento({
      equipoId: String(cam.id), fecha: iso(dias(-30 - i * 5)), tipo: "PREVENTIVO", servicio: "Service 20.000 km", km: String(kmService), tallerId: String(taller), manoObra: "180000",
      proximoKm: String(kmService + 20000), proximaFecha: iso(dias(150 - i * 10)),
      repuestos: [{ articuloId: String(rep["[DEMO] Filtro de aceite"]), depositoId: String(dep.id), cantidad: "1" }, { articuloId: String(rep["[DEMO] Filtro de combustible"]), depositoId: String(dep.id), cantidad: "1" }, { articuloId: String(rep["[DEMO] Aceite motor 15W40"]), depositoId: String(dep.id), cantidad: "38" }],
      esDemo,
    }, adminId);
    if (!r.ok) throw new Error(`Demo mantenimiento: ${JSON.stringify(r.errores)}`);
    nMant++;
  }
  const corr = await crearMantenimiento({ equipoId: String(camiones[2].id), fecha: iso(dias(-2)), tipo: "CORRECTIVO", servicio: "Cambio de pastillas de freno", tallerId: String(taller), manoObra: "95000", descripcion: "Ruido al frenar", repuestos: [{ articuloId: String(rep["[DEMO] Pastillas de freno (juego)"]), depositoId: String(dep.id), cantidad: "1" }], esDemo }, adminId);
  if (corr.ok) nMant++;
  // Cubiertas: 12 compradas; 6 instaladas en C-01, una ya retirada y recapada
  const codigos = await altaCubiertas({ cantidad: 12, marca: "Bridgestone", modelo: "R268", medida: "295/80 R22.5", proveedorId: gomeria, fechaCompra: dias(-200), costoUnitario: "520000", esDemo }, adminId);
  const cubs = await prisma.cubierta.findMany({ where: { codigo: { in: codigos } }, orderBy: { codigo: "asc" } });
  const c1 = await prisma.equipo.findUniqueOrThrow({ where: { id: camiones[0].id } });
  const kmC1 = c1.kilometros ?? 0;
  for (const [k, pos] of ["1DI", "1DD", "2II", "2IE", "2DI", "2DE"].entries()) await instalarCubierta(cubs[k].id, { equipoId: c1.id, posicion: pos, km: kmC1 - 45000, fecha: dias(-190) }, adminId);
  await retirarCubierta(cubs[0].id, { km: kmC1 - 5000, fecha: dias(-20), motivo: "Desgaste irregular" }, adminId);
  await cambiarEstadoCubierta(cubs[0].id, "RECAPADO", { fecha: dias(-19), detalle: "Enviada a recapar" }, adminId);
  await cambiarEstadoCubierta(cubs[0].id, "STOCK", { fecha: dias(-5), detalle: "Recapada", costo: "210000" }, adminId);
  await instalarCubierta(cubs[6].id, { equipoId: c1.id, posicion: "1DI", km: kmC1 - 5000, fecha: dias(-20) }, adminId);
  await prisma.cubierta.updateMany({ where: { codigo: { in: codigos } }, data: { esDemo } });
  // Documentos con vencimientos variados (uno vencido, uno urgente, uno próximo)
  const tipoDoc = async (n: string) => (await prisma.tipoDocumento.findUniqueOrThrow({ where: { nombre: n } })).id;
  const [seguro, vtv, ruta, linti] = [await tipoDoc("Seguro"), await tipoDoc("VTV / RTO"), await tipoDoc("RUTA (Registro Único del Transporte)"), await tipoDoc("Curso de cargas generales (LINTI)")];
  const vencSeguro = [200, 5, 160, 20, 250], vencVtv = [90, 120, -3, 300, 40];
  let nDocs = 0;
  for (const [i, cam] of camiones.entries()) {
    await prisma.documento.create({ data: { tipoDocumentoId: seguro, equipoId: cam.id, numero: `POL-${48210 + i}`, emision: dias(vencSeguro[i] - 365), vencimiento: dias(vencSeguro[i]), esDemo } });
    await prisma.documento.create({ data: { tipoDocumentoId: vtv, equipoId: cam.id, numero: `VTV-${7710 + i}`, emision: dias(vencVtv[i] - 365), vencimiento: dias(vencVtv[i]), esDemo } });
    await prisma.documento.create({ data: { tipoDocumentoId: ruta, equipoId: cam.id, numero: `RUTA-${3300 + i}`, vencimiento: dias(400 + i * 30), esDemo } });
    nDocs += 3;
  }
  for (const [i, ch] of choferes.slice(0, 4).entries()) {
    await prisma.documento.create({ data: { tipoDocumentoId: linti, choferId: ch.id, numero: `LINTI-${900 + i}`, vencimiento: dias([12, 180, 365, 60][i]), esDemo } });
    nDocs++;
  }
  // Gastos de flota: patentes y seguro del mes
  const catId = async (codigo: string) => (await prisma.categoriaGastoFlota.findUnique({ where: { codigo } }))?.id ?? null; // FB-150
  const [catSeguro, catPatente] = [await catId("SEGURO"), await catId("PATENTE")];
  for (const [i, cam] of camiones.entries()) {
    await prisma.gastoFlota.create({ data: { fecha: dias(-15), equipoId: cam.id, categoria: "SEGURO", categoriaId: catSeguro, descripcion: "Cuota mensual del seguro", proveedorId: seguros, importe: String(210000 + i * 15000), esDemo } });
    await prisma.gastoFlota.create({ data: { fecha: dias(-40), equipoId: cam.id, categoria: "PATENTE", categoriaId: catPatente, descripcion: "Patente cuota 5", importe: "145000", esDemo } });
  }
  return `${nCargas} cargas de combustible, ${nMant} mantenimientos, ${codigos.length} cubiertas, ${nDocs} documentos`;
}

/** Compras demo: órdenes en distintos estados; una recibida, una con entrega parcial de cubiertas (individualizadas). */
async function cargarDemoCompras(adminId: number, camiones: { id: number }[]): Promise<string> {
  const esDemo = true;
  const permisos = todosLosPermisos();
  const dep = await prisma.deposito.findUniqueOrThrow({ where: { nombre: "Depósito principal" } });
  const prov = async (n: string) => String((await prisma.proveedor.findFirstOrThrow({ where: { razonSocial: n } })).id);
  const art = async (n: string) => String((await prisma.articulo.findFirstOrThrow({ where: { nombre: n } })).id);
  const cubierta = await prisma.articulo.create({ data: { nombre: "[DEMO] Cubierta 295/80 R22.5 Bridgestone R268", tipo: "CUBIERTA", categoria: "Tracción", unidad: "UNIDAD", medida: "295/80 R22.5", stockMinimo: "16", esDemo } });
  const base = (o: Partial<EntradaOrden>): EntradaOrden => ({ fecha: iso(dias(-20)), proveedorId: "", depositoId: String(dep.id), centroCosto: "FLOTA", equipoId: "", campoId: "", fechaEntrega: "", condicionPago: "30 días", observaciones: "", ...o, lineas: (o.lineas ?? []).map((l) => ({ moneda: "ARS", ...l })) });
  const crear = async (o: EntradaOrden, estados: string[]) => {
    const r = await crearOrden(o, adminId, esDemo);
    if (!r.ok) throw new Error(`Demo compras: ${JSON.stringify(r.errores)}`);
    for (const e of estados) {
      const c = await cambiarEstadoOrden(r.id, e as never, adminId, permisos, e === "CANCELADA" ? "Se consiguió mejor precio" : undefined);
      if (!c.ok) throw new Error(`Demo compras: ${c.error}`);
    }
    return r.id;
  };
  const recibir = async (id: number, fecha: number, cant: (i: { cantidad: { toString(): string } }) => string, remito: string) => {
    const items = await prisma.itemOrdenCompra.findMany({ where: { ordenId: id } });
    const r = await recibirOrden(id, { fecha: iso(dias(fecha)), depositoId: String(dep.id), remito, observaciones: "", lineas: items.map((i) => ({ itemId: String(i.id), cantidad: cant(i) })) }, adminId, esDemo);
    if (!r.ok) throw new Error(`Demo recepción: ${JSON.stringify(r.errores)}`);
  };
  // 1) Repuestos: recibida completa
  const oc1 = await crear(base({ fecha: iso(dias(-18)), proveedorId: await prov("[DEMO] Repuestos Scania Norte"), fechaEntrega: iso(dias(-12)), lineas: [
    { articuloId: await art("[DEMO] Filtro de aceite"), cantidad: "10", precioUnitario: "39500", alicuotaIva: "21" },
    { articuloId: await art("[DEMO] Aceite motor 15W40"), cantidad: "200", precioUnitario: "9800", alicuotaIva: "21" },
  ] }), ["SOLICITADA", "APROBADA", "EMITIDA"]);
  await recibir(oc1, -12, (i) => i.cantidad.toString(), "0003-00045123");
  // 2) Cubiertas para un tractor: llegaron 4 de 8 (cada una con su código)
  const oc2 = await crear(base({ fecha: iso(dias(-10)), proveedorId: await prov("[DEMO] Neumáticos del Centro"), equipoId: String(camiones[1].id), fechaEntrega: iso(dias(-2)), lineas: [
    { articuloId: String(cubierta.id), cantidad: "8", precioUnitario: "585000", alicuotaIva: "21" },
  ] }), ["SOLICITADA", "APROBADA", "EMITIDA"]);
  await recibir(oc2, -4, () => "4", "0001-00009876");
  // 3) Insumos agrícolas esperando aprobación
  await crear(base({ fecha: iso(dias(-2)), proveedorId: await prov("[DEMO] Agroinsumos Pergamino"), centroCosto: "AGRICULTURA", condicionPago: "Canje / 60 días", lineas: [
    { articuloId: await art("[DEMO] Glifosato 66,2 %"), cantidad: "2000", precioUnitario: "7950", alicuotaIva: "10.5" },
    { articuloId: await art("[DEMO] Urea granulada"), cantidad: "30000", precioUnitario: "845", alicuotaIva: "10.5" },
  ] }), ["SOLICITADA"]);
  // 4) Borrador (necesidad del taller, sin proveedor todavía) y 5) una cancelada
  await crear(base({ fecha: iso(dias(-1)), observaciones: "Pedido del taller", lineas: [{ articuloId: await art("[DEMO] Pastillas de freno (juego)"), cantidad: "4", precioUnitario: "190000", alicuotaIva: "21" }] }), []);
  await crear(base({ fecha: iso(dias(-25)), proveedorId: await prov("[DEMO] Repuestos Scania Norte"), lineas: [{ articuloId: await art("[DEMO] Filtro de combustible"), cantidad: "6", precioUnitario: "47000", alicuotaIva: "21" }] }), ["CANCELADA"]);
  return "5 órdenes de compra (una recibida, una con entrega parcial de cubiertas, una para aprobar)";
}

/** Finanzas demo: caja y banco, facturas de viajes (una cobrada, una parcial, una vencida), factura de proveedor pagada en parte. */
async function cargarDemoFinanzas(adminId: number): Promise<string> {
  const esDemo = true;
  const caja = await prisma.cuentaTesoreria.create({ data: { nombre: "[DEMO] Caja administración", tipo: "CAJA", saldoInicial: "850000", fechaSaldoInicial: dias(-90), esDemo } });
  const banco = await prisma.cuentaTesoreria.create({ data: { nombre: "[DEMO] Banco Nación cta. cte.", tipo: "BANCO", banco: "Banco de la Nación Argentina", numero: "1234/5", saldoInicial: "12500000", fechaSaldoInicial: dias(-90), esDemo } });
  const f = (o: Record<string, unknown>) => ({ tipo: "FACTURA", letra: "A", puntoVenta: "3", numero: "", fecha: iso(dias(-30)), vencimiento: "", clienteId: "", concepto: "", otrosImpuestos: "", comprobanteAsociadoId: "", viajeIds: [] as string[], alicuotaViajes: "21", lineas: [], ...o });
  // Viajes finalizados de clientes demo, sin facturar: se facturan agrupados por cliente (quedan algunos sin facturar).
  const viajes = await prisma.viaje.findMany({ where: { esDemo: true, estado: "FINALIZADO", facturaId: null, importe: { gt: 0 } }, orderBy: { fecha: "asc" } });
  const porCliente = new Map<number, typeof viajes>();
  for (const v of viajes) porCliente.set(v.clienteId, [...(porCliente.get(v.clienteId) ?? []), v]);
  const facturas: { id: number; clienteId: number }[] = [];
  let k = 0;
  for (const [clienteId, vs] of porCliente) {
    const aFacturar = vs.slice(0, Math.max(1, vs.length - 1)); // el último de cada cliente queda sin facturar
    const r = await emitirComprobanteCliente(f({ clienteId: String(clienteId), fecha: iso(dias(-60 + k * 12)), vencimiento: iso(dias(-30 + k * 12)), concepto: "Fletes", viajeIds: aFacturar.map((v) => String(v.id)) }) as never, adminId, esDemo);
    if (!r.ok) throw new Error(`Demo facturación: ${JSON.stringify(r.errores)}`);
    facturas.push({ id: r.id, clienteId });
    k++;
    if (k >= 4) break;
  }
  // Cobranzas: la primera factura cobrada completa (transferencia + retención), la segunda en parte (cheque a 30 días)
  const total = async (id: number) => Number((await prisma.comprobanteCliente.findUniqueOrThrow({ where: { id } })).total);
  let nCob = 0;
  if (facturas[0]) {
    const t = await total(facturas[0].id);
    const ret = Math.round(t * 0.02 * 100) / 100;
    const r = await registrarCobranza({ fecha: iso(dias(-25)), clienteId: String(facturas[0].clienteId), observaciones: "", medios: [{ medio: "TRANSFERENCIA", importe: String(Math.round((t - ret) * 100) / 100), cuentaId: String(banco.id) }, { medio: "RETENCION", importe: String(ret), cuentaId: "", referencia: "Cert. IIBB 000123" }], imputaciones: [{ comprobanteId: String(facturas[0].id), importe: String(t) }] }, adminId, esDemo);
    if (r.ok) nCob++;
  }
  if (facturas[1]) {
    const t = await total(facturas[1].id);
    const parte = Math.round(t * 0.5 * 100) / 100;
    const r = await registrarCobranza({ fecha: iso(dias(-5)), clienteId: String(facturas[1].clienteId), observaciones: "Pago parcial", medios: [{ medio: "CHEQUE", importe: String(parte), cuentaId: String(banco.id), referencia: "Cheque 4567890", fechaDiferida: iso(dias(25)) }], imputaciones: [{ comprobanteId: String(facturas[1].id), importe: String(parte) }] }, adminId, esDemo);
    if (r.ok) nCob++;
  }
  // Proveedor: factura de la orden de compra recibida, pagada en parte; otra de combustible sin orden, por vencer
  let nProv = 0;
  const oc = await prisma.ordenCompra.findFirst({ where: { esDemo: true, estado: "RECIBIDA" }, include: { proveedor: true } });
  if (oc?.proveedorId) {
    const r = await registrarComprobanteProveedor({ tipo: "FACTURA", letra: "A", puntoVenta: "12", numero: "8841", fecha: iso(dias(-11)), vencimiento: iso(dias(19)), proveedorId: String(oc.proveedorId), ordenCompraId: String(oc.id), concepto: "Repuestos según orden", centroCosto: "FLOTA", neto: oc.subtotal.toString(), iva: oc.iva.toString(), otrosImpuestos: "0", comprobanteAsociadoId: "" }, adminId, esDemo);
    if (r.ok) {
      nProv++;
      await registrarPago({ fecha: iso(dias(-3)), proveedorId: String(oc.proveedorId), observaciones: "", medios: [{ medio: "TRANSFERENCIA", importe: "1000000", cuentaId: String(banco.id) }], imputaciones: [{ comprobanteId: String(r.id), importe: "1000000" }] }, adminId, esDemo);
    }
  }
  const ypf = await prisma.proveedor.findFirst({ where: { razonSocial: "[DEMO] YPF Estación Ruta 8" } });
  if (ypf) {
    const r = await registrarComprobanteProveedor({ tipo: "FACTURA", letra: "A", puntoVenta: "7", numero: "30211", fecha: iso(dias(-2)), vencimiento: iso(dias(5)), proveedorId: String(ypf.id), ordenCompraId: "", concepto: "Combustible de la quincena (cuenta corriente)", centroCosto: "TRANSPORTE", neto: "9500000", iva: "1995000", otrosImpuestos: "285000", comprobanteAsociadoId: "" }, adminId, esDemo);
    if (r.ok) nProv++;
  }
  await transferirEntreCuentas({ fecha: iso(dias(-20)), desdeId: String(caja.id), haciaId: String(banco.id), importe: "400000", descripcion: "Depósito de efectivo" }, adminId, esDemo);
  await registrarMovimientoDirecto({ fecha: iso(dias(-15)), cuentaId: String(banco.id), tipo: "GASTO", categoria: "COMISION_BANCARIA", importe: "38500", descripcion: "Mantenimiento de cuenta y comisiones", centroCosto: "ADMINISTRACION" }, adminId, esDemo);
  await registrarMovimientoDirecto({ fecha: iso(dias(-15)), cuentaId: String(banco.id), tipo: "GASTO", categoria: "IMPUESTO", importe: "126300", descripcion: "Impuesto a los débitos y créditos", centroCosto: "ADMINISTRACION" }, adminId, esDemo);
  // Gasto de estructura: honorarios del estudio contable (no lo registra ningún otro módulo)
  const estudio = await prisma.proveedor.create({ data: { razonSocial: "[DEMO] Estudio Contable Villaguay", rubro: "SERVICIOS", condicionesPago: "10 días", esDemo } });
  const hon = await registrarComprobanteProveedor({ tipo: "FACTURA", letra: "A", puntoVenta: "2", numero: "455", fecha: iso(dias(-8)), vencimiento: iso(dias(2)), proveedorId: String(estudio.id), ordenCompraId: "", concepto: "Honorarios contables del mes", centroCosto: "ADMINISTRACION", neto: "420000", iva: "88200", otrosImpuestos: "0", comprobanteAsociadoId: "", esGasto: "1" }, adminId, esDemo);
  if (hon.ok) nProv++;
  return `finanzas (${facturas.length} facturas, ${nCob} cobranzas, ${nProv} facturas de proveedores, caja y banco)`;
}
