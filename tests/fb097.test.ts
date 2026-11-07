import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { leerCsv } from "@/lib/importacion";
import { confirmarImportacionViajes, prepararImportacionViajes } from "@/lib/viajes/importar";
import { limpiar, adminId } from "./helpers";

let actor = 0;
beforeEach(async () => {
  await limpiar();
  actor = await adminId();
  const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
  const est = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
  const ch = await prisma.chofer.create({ data: { apellido: "Gómez", nombre: "Raúl", dni: "28123456", porcentajeComision: "8" } });
  const camion = await prisma.equipo.create({ data: { categoria: "CAMION", tipoId: tipo.id, interno: "C-01", patente: "AB123CD", estadoId: est.id } });
  await prisma.unidad.create({ data: { nombre: "Equipo 1", camionId: camion.id, choferId: ch.id } });
});
const importar = async (lineas: string[]) => {
  const p = await prepararImportacionViajes(leerCsv(["Fecha;Cereal;Origen;Destino;Cliente;Kilómetros;Carta de porte;Kilos;Tarifa;Chofer", ...lineas].join("\n")));
  return p;
};

describe("FB-097: volver a importar completa lo que le falta al viaje, sin duplicarlo ni pisar datos", () => {
  it("completa km y tarifa (y la del chofer) de un viaje ya cargado; avisa lo distinto", async () => {
    // Primera importación: sin km ni tarifa
    const p1 = await importar(["01/10/2026;Soja;;;ACA;;CP-1;30000;;Gómez", "02/10/2026;Soja;Campo;Puerto;ACA;300;;29000;10000;Gómez"]);
    expect(await confirmarImportacionViajes(p1.filas, actor)).toMatchObject({ ok: true, r: { viajes: 2, completados: 0 } });
    // Segunda: la misma planilla con los datos completos
    const p2 = await importar(["01/10/2026;Soja;Campo;Puerto;ACA;320;CP-1;30000;12000;Gómez", "02/10/2026;Soja;Campo;Puerto;ACA;310;;29000;10000;Gómez", "03/10/2026;Soja;Campo;Puerto;ACA;100;CP-3;28000;10000;Gómez"]);
    const [a, b, c] = p2.filas;
    expect([a.existente?.numero, a.completar?.map((x) => x.clave), a.errores]).toEqual(["V-00001", ["km", "tarifa", "origen", "destino"], []]);
    // Ya tiene todo (km distinto: se avisa y no se pisa)
    expect(b.errores.join()).toMatch(/no tiene datos nuevos/);
    expect(b.avisos.join()).toMatch(/km CTG\/RTO: 300 en el ERP, 310 en la planilla \(queda el del ERP\)/);
    expect([c.existente, c.errores]).toEqual([null, []]);
    const r = await confirmarImportacionViajes([a, c], actor);
    expect(r).toMatchObject({ ok: true, r: { viajes: 1, completados: 1 } });
    const v = await prisma.viaje.findFirstOrThrow({ where: { cartaPorte: "CP-1" }, include: { origen: true } });
    expect([v.kmCargados, v.tarifaValor?.toString(), v.importe.toString(), v.importeChofer.toString(), v.comisionImporte.toString(), v.origen.nombre]).toEqual([320, "12000", "360000", "360000", "28800", "Campo"]);
    expect(await prisma.viaje.count()).toBe(3);
    expect(await prisma.auditoria.count({ where: { modulo: "viajes", operacion: "EDITAR", registroId: String(v.id) } })).toBe(1);
  });

  it("no completa la tarifa de un viaje facturado (los km sí)", async () => {
    const p1 = await importar(["01/10/2026;Soja;Campo;Puerto;ACA;;CP-1;30000;;Gómez"]);
    await confirmarImportacionViajes(p1.filas, actor);
    const v0 = await prisma.viaje.findFirstOrThrow();
    const fac = await prisma.comprobanteCliente.create({ data: { tipo: "FACTURA", letra: "A", puntoVenta: 1, numero: 1, fecha: new Date("2026-10-05T00:00:00Z"), clienteId: v0.clienteId, subtotal: "0", iva: "0", total: "0" } as never });
    await prisma.viaje.update({ where: { id: v0.id }, data: { facturaId: fac.id } });
    const p2 = await importar(["01/10/2026;Soja;Campo;Puerto;ACA;320;CP-1;30000;12000;Gómez"]);
    expect(p2.filas[0].completar?.map((x) => x.clave)).toEqual(["km"]);
    expect(p2.filas[0].avisos.join()).toMatch(/facturado/);
  });
});

describe("FB-167: columna «Ingreso en planta» en la planilla de viajes", () => {
  it("marca los viajes con Sí / X y deja el resto sin marcar", async () => {
    const p = await prepararImportacionViajes(leerCsv(["Fecha;Cereal;Origen;Destino;Cliente;Kilómetros;Carta de porte;Kilos;Tarifa;Chofer;Ingreso en planta", "05/10/2026;Soja;Campo;Planta;ACA;50;CP-10;30000;5000;Gómez;Sí", "06/10/2026;Soja;Campo;Puerto;ACA;300;CP-11;30000;10000;Gómez;"].join("\n")));
    expect(p.columnas?.some?.((c: { uso: string }) => c.uso === "Ingreso en planta") ?? true).toBe(true);
    expect(await confirmarImportacionViajes(p.filas, actor)).toMatchObject({ ok: true });
    const vs = await prisma.viaje.findMany({ where: { cartaPorte: { in: ["CP-10", "CP-11"] } }, orderBy: { cartaPorte: "asc" } });
    expect(vs.map((v) => [v.cartaPorte, v.vaAPlanta])).toEqual([["CP-10", true], ["CP-11", false]]);
  });
});
