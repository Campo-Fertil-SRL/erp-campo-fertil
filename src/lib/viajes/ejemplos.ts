// Viajes de EJEMPLO (FB-016): usan los choferes, equipos, clientes y orígenes/destinos ya cargados para ver
// cómo se calcula la comisión de cada chofer y probar liquidaciones. Quedan marcados (esDemo + "[EJEMPLO]" en
// las observaciones) y se borran con un botón. No cambian el estado de los camiones ni tocan ningún otro dato.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { sugerirTarifas, importesViaje } from "./servicio";
import { numeroViaje } from "./calculos";

export const MARCA_EJEMPLO = "[EJEMPLO]";
const DESTINOS_PREFERIDOS = ["Rosario (puerto)", "San Lorenzo (puerto)", "Timbúes (puerto)", "Concepción del Uruguay (puerto)", "Paraná", "Gualeguaychú"];
const TARIFAS_CLIENTE = ["32000", "38500", "45000", "29000"]; // $/t de ejemplo si el cliente no tiene viajes anteriores
const VIAJES_POR_CHOFER = 4;
const MAX_CHOFERES = 8;

/** Comisión de ejemplo cuando el chofer no tiene regla, % en la ficha ni viajes anteriores: según su modalidad. */
function comisionPorModalidad(modalidad: string | null, i: number): { modalidad: string; valor: string } | null {
  switch (modalidad) {
    case "SUELDO_FIJO": return null;
    case "PORCENTAJE_FACTURACION": return { modalidad: "FACTURACION", valor: "12" };
    case "POR_TONELADA": return { modalidad: "TONELADA", valor: "3000" };
    case "POR_VIAJE": return { modalidad: "VIAJE", valor: "80000" };
    case "SUELDO_FIJO_COMISION": return { modalidad: "FACTURACION", valor: "5" };
    default: return [{ modalidad: "FACTURACION", valor: "12" }, { modalidad: "TONELADA", valor: "3000" }, { modalidad: "VIAJE", valor: "80000" }][i % 3];
  }
}
const NOMBRE_BASE: Record<string, string> = { FACTURACION: "% de la facturación", TONELADA: "$ por tonelada", VIAJE: "$ fijo por viaje", KM: "$ por km" };

export const hayViajesEjemplo = async () => (await prisma.viaje.count({ where: { esDemo: true, observaciones: { startsWith: MARCA_EJEMPLO } } })) > 0;

export async function cargarViajesEjemplo(usuarioId: number): Promise<{ ok: boolean; mensaje: string }> {
  if (await hayViajesEjemplo()) return { ok: false, mensaje: "Ya hay viajes de ejemplo cargados. Eliminalos primero si querés generarlos de nuevo." };
  const [choferes, unidades, tractores, acoplados, clientes, lugares, productos] = await Promise.all([
    prisma.chofer.findMany({ where: { activo: true, estado: "ACTIVO" }, orderBy: [{ esDemo: "asc" }, { apellido: "asc" }], take: MAX_CHOFERES }),
    prisma.unidad.findMany({ where: { activo: true }, orderBy: [{ esDemo: "asc" }, { nombre: "asc" }] }),
    // Sin equipos armados se usan directamente los tractores (y acoplados) cargados
    prisma.equipo.findMany({ where: { activo: true, categoria: "CAMION" }, orderBy: [{ esDemo: "asc" }, { interno: "asc" }] }),
    prisma.equipo.findMany({ where: { activo: true, categoria: "ACOPLADO" }, orderBy: [{ esDemo: "asc" }, { interno: "asc" }] }),
    prisma.cliente.findMany({ where: { activo: true }, orderBy: [{ esDemo: "asc" }, { razonSocial: "asc" }], take: 4 }),
    prisma.lugar.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.productoCarga.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, take: 3 }),
  ]);
  const faltan = [!choferes.length && "choferes activos", !unidades.length && !tractores.length && "tractores (o equipos tractor + acoplado)", !clientes.length && "clientes", lugares.length < 2 && "al menos dos orígenes/destinos"].filter(Boolean);
  if (faltan.length) return { ok: false, mensaje: `Para generar viajes de ejemplo faltan: ${faltan.join(", ")}.` };

  const origen = lugares.find((l) => l.nombre === "Villaguay") ?? lugares[0];
  const destinos = DESTINOS_PREFERIDOS.map((n) => lugares.find((l) => l.nombre === n)).filter((l): l is (typeof lugares)[number] => !!l && l.id !== origen.id);
  if (!destinos.length) destinos.push(...lugares.filter((l) => l.id !== origen.id).slice(0, 4));

  const hoy = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const dia = (atras: number) => new Date(hoy.getTime() - atras * 86400000);
  let creados = 0;
  const resumen: string[] = [];
  await prisma.$transaction(async (tx) => {
    for (const [ci, chofer] of choferes.entries()) {
      const unidad = unidades.find((u) => u.choferId === chofer.id) ?? (unidades.length ? unidades[ci % unidades.length] : null);
      const tractor = unidad ? null : tractores.find((t) => t.choferHabitualId === chofer.id) ?? tractores[ci % tractores.length];
      const acoplado = unidad || !acoplados.length ? null : acoplados[ci % acoplados.length];
      let comisionTexto = "";
      for (let k = 0; k < VIAJES_POR_CHOFER; k++) {
        const cliente = clientes[(ci + k) % clientes.length];
        const destino = destinos[(ci + k) % destinos.length];
        const producto = productos.length ? productos[(ci + k) % productos.length] : null;
        const fecha = dia(3 + k * 9 + ci); // repartidos en los últimos ~40 días
        const sug = await sugerirTarifas({ clienteId: cliente.id, origenId: origen.id, destinoId: destino.id, productoId: producto?.id ?? null, choferId: chofer.id, fecha });
        const tarifaCliente = sug.cliente ?? { modalidad: "POR_TONELADA", valor: TARIFAS_CLIENTE[(ci + k) % TARIFAS_CLIENTE.length] };
        const origenComision = sug.chofer ? "según su regla de comisión / ficha / viajes anteriores" : "valor de ejemplo según su modalidad";
        const tarifaChofer = chofer.modalidadLiquidacion === "SUELDO_FIJO" ? null : sug.chofer ?? comisionPorModalidad(chofer.modalidadLiquidacion, ci);
        const tnOrigen = new Decimal(28 + ((ci * 3 + k * 7) % 5)).add(new Decimal((ci + k) % 10).div(10));
        const tnDestino = tnOrigen.sub(new Decimal((ci + k) % 3).div(10));
        const { importe, comision } = importesViaje({
          toneladas: tnOrigen.toString(), toneladasDestino: tnDestino.toString(),
          clienteModalidad: tarifaCliente.modalidad, clienteValor: tarifaCliente.valor,
          fleteroModalidad: null, fleteroValor: null,
          choferModalidad: tarifaChofer?.modalidad ?? null, choferValor: tarifaChofer?.valor ?? null,
        });
        const detalle = tarifaChofer ? `comisión ${NOMBRE_BASE[tarifaChofer.modalidad] ?? tarifaChofer.modalidad}: ${tarifaChofer.valor} (${origenComision})` : "chofer con sueldo fijo: sin comisión por viaje";
        const v = await tx.viaje.create({
          data: {
            fecha, estado: "FINALIZADO", clienteId: cliente.id, origenId: origen.id, destinoId: destino.id, productoId: producto?.id ?? null,
            toneladas: tnOrigen.toString(), toneladasDestino: tnDestino.toString(), unidadId: unidad?.id ?? null, camionId: unidad ? unidad.camionId : tractor!.id, acopladoId: unidad ? unidad.acopladoId : acoplado?.id ?? null, choferId: chofer.id,
            cartaPorte: `EJ-${String(1010000000 + creados + 1)}`, // CTG de ejemplo (FB-026)
            tipoTransporte: "PROPIO", tarifaModalidad: tarifaCliente.modalidad, tarifaValor: tarifaCliente.valor, importe: importe.toString(),
            comisionBase: tarifaChofer?.modalidad ?? null, comisionValor: tarifaChofer?.valor ?? null, comisionImporte: comision.toString(),
            comisionPorcentaje: tarifaChofer?.modalidad === "FACTURACION" ? tarifaChofer.valor : null,
            retornoEstado: "NO_APLICA", esDemo: true, observaciones: `${MARCA_EJEMPLO} Viaje de ejemplo para ver la comisión del chofer · ${detalle}. Se borra desde Configuración.`,
          },
        });
        await tx.historialEstadoViaje.create({ data: { viajeId: v.id, estado: "FINALIZADO", usuarioId, observacion: `${MARCA_EJEMPLO} Viaje de ejemplo (sin cambiar el estado del camión)` } });
        creados++;
        comisionTexto = detalle;
      }
      resumen.push(`${chofer.apellido}, ${chofer.nombre} (${comisionTexto})`);
    }
    await auditar({ usuarioId, operacion: "CREAR", modulo: "viajes", despues: { viajesEjemplo: creados } }, tx);
  }, { timeout: 60000 });
  return { ok: true, mensaje: `Se cargaron ${creados} viajes de ejemplo finalizados (${VIAJES_POR_CHOFER} por chofer, de los últimos 40 días): ${resumen.join("; ")}. Podés verlos en Viajes y liquidarlos en Liquidaciones → Nueva.` };
}

/** Borra solo los viajes de ejemplo. Si alguno está en una liquidación o factura vigente, pide anularla primero. */
export async function borrarViajesEjemplo(usuarioId: number): Promise<{ ok: boolean; mensaje: string }> {
  const viajes = await prisma.viaje.findMany({ where: { esDemo: true, observaciones: { startsWith: MARCA_EJEMPLO } }, include: { liquidacion: true, factura: true } });
  if (!viajes.length) return { ok: false, mensaje: "No hay viajes de ejemplo cargados." };
  const liqs = [...new Set(viajes.filter((v) => v.liquidacion && v.liquidacion.estado !== "ANULADA").map((v) => v.liquidacion!.numero))];
  const facts = viajes.filter((v) => v.factura && v.factura.estado !== "ANULADO").length;
  if (liqs.length || facts) {
    const partes = [liqs.length && `están en la(s) liquidación(es) N° ${liqs.join(", ")}: anulalas primero (Liquidaciones → abrir → Anular)`, facts && `${facts} están facturados: anulá esas facturas primero`].filter(Boolean);
    return { ok: false, mensaje: `No se borró nada: algunos viajes de ejemplo ${partes.join("; ")}.` };
  }
  const ids = viajes.map((v) => v.id);
  await prisma.$transaction(async (tx) => {
    // Renglones de liquidaciones ANULADAS que apuntan a estos viajes: se conservan como historia pero sin el viaje
    await tx.liquidacionItem.updateMany({ where: { viajeId: { in: ids } }, data: { viajeId: null } });
    await tx.viaje.updateMany({ where: { id: { in: ids } }, data: { liquidacionId: null, facturaId: null } });
    await tx.gastoViaje.deleteMany({ where: { viajeId: { in: ids } } });
    await tx.cargaCombustible.updateMany({ where: { viajeId: { in: ids } }, data: { viajeId: null } });
    await tx.gastoFlota.updateMany({ where: { viajeId: { in: ids } }, data: { viajeId: null } });
    await tx.historialEstadoViaje.deleteMany({ where: { viajeId: { in: ids } } });
    await tx.viaje.updateMany({ where: { viajeIdaId: { in: ids } }, data: { viajeIdaId: null } });
    await tx.viaje.deleteMany({ where: { id: { in: ids } } });
    await auditar({ usuarioId, operacion: "ELIMINAR", modulo: "viajes", despues: { viajesEjemplo: ids.length, numeros: viajes.map((v) => numeroViaje(v.numero)).join(", ") } }, tx);
  });
  return { ok: true, mensaje: `Se eliminaron los ${ids.length} viajes de ejemplo. El resto de los datos no se tocó.` };
}
