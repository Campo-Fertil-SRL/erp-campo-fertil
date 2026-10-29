import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { leerCsv } from "@/lib/importacion";
import { buscarChofer, confirmarImportacionViajes, fechaIsoImport, prepararImportacionViajes, toneladasDeKilos } from "@/lib/viajes/importar";
import { guardarViaje } from "@/lib/viajes/servicio";
import { crearLiquidacion } from "@/lib/liquidaciones";
import { limpiar, adminId } from "./helpers";

describe("FB-061: lectura de la planilla de viajes", () => {
  it("kilos de descarga → toneladas; un número chico ya son toneladas", () => {
    expect(toneladasDeKilos("30.150").tn).toBe("30.15");
    expect(toneladasDeKilos("29800").tn).toBe("29.8");
    expect(toneladasDeKilos("28,5")).toMatchObject({ tn: "28.5", aviso: expect.stringContaining("toneladas") });
    expect(toneladasDeKilos("500").error).toBeTruthy();
    expect(toneladasDeKilos("").error).toBe("faltan los kilos");
    expect(toneladasDeKilos("95000").error).toContain("más de 80 t");
  });
  it("fechas dd/mm/aaaa, ISO y número de Excel; rechaza fechas imposibles", () => {
    expect(fechaIsoImport("1/7/2026")).toBe("2026-07-01");
    expect(fechaIsoImport("2026-07-15")).toBe("2026-07-15");
    expect(fechaIsoImport("46204")).toBe("2026-07-01");
    expect(fechaIsoImport("31/02/2026")).toBeNull();
  });
  it("busca el chofer por apellido y nombre, en cualquier orden, sin tildes, o solo el apellido si no se repite", () => {
    const ch = [
      { id: 1, nombre: "Raúl", apellido: "Gómez", dni: "28123456", activo: true, modalidadLiquidacion: null },
      { id: 2, nombre: "Diego", apellido: "Sosa", dni: "33456789", activo: true, modalidadLiquidacion: null },
      { id: 3, nombre: "Ana", apellido: "Sosa", dni: "30111222", activo: true, modalidadLiquidacion: null },
    ];
    expect(buscarChofer("GOMEZ RAUL", ch).chofer?.id).toBe(1);
    expect(buscarChofer("Raul Gomez", ch).chofer?.id).toBe(1);
    expect(buscarChofer("Gómez", ch).chofer?.id).toBe(1);
    expect(buscarChofer("Sosa", ch).error).toContain("varios");
    expect(buscarChofer("Sosa Diego", ch).chofer?.id).toBe(2);
    expect(buscarChofer("Perez", ch).error).toContain("no se encontró");
  });
});

describe("FB-061: importación de viajes ya realizados", () => {
  let actor = 0;
  beforeEach(async () => {
    await limpiar();
    actor = await adminId();
    const tipoCamion = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const gomez = await prisma.chofer.create({ data: { apellido: "Gómez", nombre: "Raúl", dni: "28123456", porcentajeComision: "8" } });
    await prisma.chofer.create({ data: { apellido: "Benítez", nombre: "Hugo", dni: "29123456", porcentajeComision: "8" } });
    const camion = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipoCamion.id, interno: "C-01", patente: "AB123CD", estadoId: disp.id } });
    await prisma.unidad.create({ data: { nombre: "Equipo 1", camionId: camion.id, choferId: gomez.id } });
    await prisma.cliente.create({ data: { razonSocial: "ACA" } });
  });

  const planilla = [
    "Fecha;Cereal;Origen;Destino;Cliente;kilometros;Carta de Porte;Kilos;TARIFA;Chofer",
    "01/07/2026;SOJA;Villaguay;Puerto Rosario;ACA;320;10101;30.150;$ 25.000;Gomez Raul",
    "02/07/2026;Maiz;;;Cargill SA;;10102;29800;24000;Benitez",
    "03/07/2026;Trigo;;;ACA;;10101;31000;25000;Perez",
    ";;;;TOTAL;;;;;",
  ].join("\n");

  it("vista previa: unidad del chofer, importe, avisos y errores por fila; las filas de total no cuentan", async () => {
    const p = await prepararImportacionViajes(leerCsv(planilla));
    expect(p.filas).toHaveLength(3);
    const [a, b, c] = p.filas;
    expect(a).toMatchObject({ fecha: "2026-07-01", toneladas: "30.15", importe: "753750", unidad: "Equipo 1", errores: [] });
    expect(b.unidad).toBeNull();
    expect(b.avisos.join(" ")).toMatch(/cliente nuevo.*Cargill SA/);
    expect(b.avisos.join(" ")).toMatch(/sin origen ni destino/);
    expect(c.errores.join(" ")).toMatch(/no se encontró el chofer/);
    expect(c.errores.join(" ")).toMatch(/repetido para el mismo cliente en la fila 2/);
  });

  it("confirma: Finalizado con unidad (listo para liquidar), Pendiente sin unidad; no duplica al reimportar", async () => {
    const p = await prepararImportacionViajes(leerCsv(planilla));
    const ok = p.filas.filter((f) => !f.errores.length);
    const r = await confirmarImportacionViajes(ok, actor);
    expect(r).toMatchObject({ ok: true, r: { viajes: 2, finalizados: 1, pendientes: 1, clientes: 1, lugares: 2 } });
    const viajes = await prisma.viaje.findMany({ orderBy: { numero: "asc" }, include: { origen: true, destino: true, cliente: true } });
    expect(viajes[0]).toMatchObject({ estado: "FINALIZADO", cartaPorte: "10101", kmCargados: 320, kmReales: null, retornoEstado: "NO_APLICA" });
    expect(viajes[0].toneladasDestino?.toString()).toBe("30.15");
    expect(viajes[0].importe.toString()).toBe("753750");
    expect(viajes[0].comisionImporte.toString()).toBe("60300"); // 8 % de la ficha sobre la misma tarifa
    expect(viajes[1]).toMatchObject({ estado: "PENDIENTE", unidadId: null });
    expect(viajes[1].origen.nombre).toBe("Origen sin especificar");
    expect(viajes[1].destino.nombre).toBe("Destino sin especificar");
    expect((await prisma.cliente.findFirstOrThrow({ where: { razonSocial: "Cargill SA" } })).revisar).toBe(true);
    // Reimportar el mismo archivo: nada se duplica
    const otra = await confirmarImportacionViajes(ok, actor);
    expect(otra.ok).toBe(false);
    expect(await prisma.viaje.count()).toBe(2);
    // El viaje pendiente se completa asignándole la unidad y se finaliza solo (origen y destino «sin especificar» se pueden dejar)
    const u = await prisma.unidad.findFirstOrThrow();
    await prisma.unidad.update({ where: { id: u.id }, data: { choferId: null } });
    const v = viajes[1];
    const g = await guardarViaje({ fecha: "2026-07-02", clienteId: String(v.clienteId), origenId: String(v.origenId), destinoId: String(v.destinoId), toneladas: "29.8", toneladasDestino: "29.8", unidadId: String(u.id), choferId: String(v.choferId), tarifaClienteModalidad: "POR_TONELADA", tarifaClienteValor: "24000", tarifaChoferModalidad: "POR_TONELADA", tarifaChoferValor: "24000", tieneRetorno: "NO" }, v.id, actor);
    expect(g.ok).toBe(true);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: v.id } })).estado).toBe("FINALIZADO");
  });

  it("los viajes importados se liquidan en el período en que se hicieron", async () => {
    const p = await prepararImportacionViajes(leerCsv(planilla));
    await confirmarImportacionViajes(p.filas.filter((f) => !f.errores.length), actor);
    const gomez = await prisma.chofer.findFirstOrThrow({ where: { apellido: "Gómez" } });
    const r = await crearLiquidacion({ choferId: gomez.id, desde: new Date("2026-07-01T00:00:00Z"), hasta: new Date("2026-07-31T00:00:00Z") }, actor);
    expect(r).toBeTruthy();
    const liq = await prisma.liquidacion.findFirstOrThrow({ where: { choferId: gomez.id } });
    expect(liq.cantidadViajes).toBe(1);
    expect(liq.comision.toString()).toBe("60300");
  });

  it("FB-062: el mismo N° de carta de porte / remito solo es duplicado con el mismo cliente", async () => {
    const p1 = await prepararImportacionViajes(leerCsv(planilla));
    await confirmarImportacionViajes(p1.filas.filter((f) => !f.errores.length), actor);
    const otra = [
      "Fecha;Cliente;Carta de Porte;Kilos;Tarifa;Chofer",
      "10/07/2026;Cargill SA;10101;30000;24000;Gomez Raul", // 10101 ya existe pero para ACA: se importa
      "11/07/2026;ACA;10101;30000;24000;Gomez Raul", // mismo cliente: error
      "12/07/2026;Bunge;555;30000;24000;Gomez Raul",
      "13/07/2026;Bunge;555;29000;24000;Gomez Raul", // repetido en el archivo con el mismo cliente: error
      "14/07/2026;Dreyfus;555;29000;24000;Gomez Raul", // mismo número, otro cliente: se importa
    ].join("\n");
    const p = await prepararImportacionViajes(leerCsv(otra));
    expect(p.filas.map((f) => f.errores.length > 0)).toEqual([false, true, false, true, false]);
    expect(p.filas[1].errores[0]).toMatch(/ya está cargado para ACA/);
    const r = await confirmarImportacionViajes(p.filas.filter((f) => !f.errores.length), actor);
    expect(r).toMatchObject({ ok: true, r: { viajes: 3 } });
    expect(await prisma.viaje.count({ where: { cartaPorte: "10101" } })).toBe(2);
  });
});
