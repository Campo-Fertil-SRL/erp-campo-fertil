import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { guardarViaje } from "@/lib/viajes/servicio";
import { viajesFacturables } from "@/lib/finanzas/ventas";
import { limpiar, adminId } from "./helpers";

let actor = 0;
const ctx = {} as Record<string, number>;
beforeEach(async () => {
  await limpiar();
  actor = await adminId();
  ctx.cli = (await prisma.cliente.create({ data: { razonSocial: "ACA" } })).id;
  ctx.a = (await prisma.lugar.create({ data: { nombre: "Campo Norte" } })).id;
  ctx.b = (await prisma.lugar.create({ data: { nombre: "Puerto Rosario" } })).id;
});
const viaje = async (extra: Record<string, string> = {}, fecha = "2026-10-10") => {
  const r = await guardarViaje({ fecha, clienteId: String(ctx.cli), origenId: String(ctx.a), destinoId: String(ctx.b), toneladas: "30", tarifaClienteModalidad: "POR_TONELADA", tarifaClienteValor: "10000", ...extra }, null, actor);
  return r;
};
const leer = (r: unknown) => prisma.viaje.findUniqueOrThrow({ where: { id: (r as { id: number }).id } });

describe("FB-129: número de chofer", () => {
  it("cada chofer nuevo toma el número siguiente", async () => {
    const c1 = await prisma.chofer.create({ data: { apellido: "Albornoz", nombre: "J", dni: "20111222" } });
    const c2 = await prisma.chofer.create({ data: { apellido: "Benítez", nombre: "R", dni: "20333444" } });
    expect(c2.numero).toBe(c1.numero + 1);
  });
});

describe("FB-130: tarifa llena o un % al chofer/fletero", () => {
  it("llena: el chofer cobra la tarifa del cliente; con %: la parte indicada", async () => {
    const v1 = await leer(await viaje({ tarifaLlena: "SI" }));
    expect([v1.tarifaLlena, v1.tarifaChoferModalidad, v1.tarifaChoferValor?.toString(), v1.porcentajeTarifa]).toEqual([true, "POR_TONELADA", "10000", null]);
    const v2 = await leer(await viaje({ tarifaLlena: "NO", porcentajeTarifa: "85" }));
    expect([v2.tarifaLlena, v2.tarifaChoferValor?.toString(), v2.porcentajeTarifa?.toString()]).toEqual([false, "8500", "85"]);
  });
  it("sin % válido se rechaza", async () => {
    expect(await viaje({ tarifaLlena: "NO" })).toMatchObject({ ok: false, errores: { porcentajeTarifa: expect.any(String) } });
    expect(await viaje({ tarifaLlena: "NO", porcentajeTarifa: "120" })).toMatchObject({ ok: false, errores: { porcentajeTarifa: expect.any(String) } });
  });
});

describe("FB-131/132: se afora y movimiento interno", () => {
  it("RTO interno correlativo por año y no se factura", async () => {
    const v1 = await leer(await viaje({ movimientoInterno: "1", aforo: "1" }));
    const v2 = await leer(await viaje({ movimientoInterno: "1" }));
    const v3 = await leer(await viaje({ movimientoInterno: "1" }, "2027-01-05"));
    expect([v1.cartaPorte, v2.cartaPorte, v3.cartaPorte]).toEqual(["2026-01", "2026-02", "2027-01"]);
    expect([v1.aforo, v2.aforo, v1.movimientoInterno]).toEqual([true, false, true]);
    // Editar sin tocar el tilde mantiene el número
    await guardarViaje({ fecha: "2026-10-10", clienteId: String(ctx.cli), origenId: String(ctx.a), destinoId: String(ctx.b), toneladas: "31", movimientoInterno: "1" }, v1.id, actor);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: v1.id } })).cartaPorte).toBe("2026-01");
    // Un viaje común finalizado se factura; el interno no
    await prisma.viaje.updateMany({ data: { estado: "FINALIZADO" } });
    const comun = await leer(await viaje({ cartaPorte: "CTG-1" }));
    await prisma.viaje.update({ where: { id: comun.id }, data: { estado: "FINALIZADO" } });
    expect((await viajesFacturables(ctx.cli)).map((v) => v.id)).toEqual([comun.id]);
  });
});

describe("FB-134: amortización por cantidad de meses", async () => {
  const { amortizacionDelMes } = await import("@/lib/costos/resultadoCamiones");
  const m = (s: string) => new Date(`${s}-01T00:00:00Z`);
  it("rige desde el mes indicado y la cantidad de meses; sin cantidad, sigue", () => {
    const regs = [{ desde: m("2026-11"), valorMensual: "1000", cuotas: 3 }];
    expect(["2026-10", "2026-11", "2027-01", "2027-02"].map((x) => amortizacionDelMes(regs, m(x)).toNumber())).toEqual([0, 1000, 1000, 0]);
    expect(amortizacionDelMes([{ desde: m("2026-11"), valorMensual: "500", cuotas: null }], m("2030-01")).toNumber()).toBe(500);
  });
});

describe("FB-138: km del período según el filtro", async () => {
  const { parteDelMes } = await import("@/lib/costos/rentabilidad");
  it("mes completo, parte de un mes y fuera del período", () => {
    const d = (s: string) => new Date(`${s}T00:00:00Z`);
    expect(parteDelMes("2026-11", d("2026-11-01"), d("2026-11-30"))).toBe(1);
    expect(parteDelMes("2026-11", d("2026-11-01"), d("2026-11-02"))).toBeCloseTo(2 / 30);
    expect(parteDelMes("2026-10", d("2026-11-01"), d("2026-11-30"))).toBe(0);
  });
});

describe("FB-144: toneladas de aforo", () => {
  it("con «Se afora» y toneladas de aforo, cliente y chofer se calculan sobre ellas; sin tilde, sobre las reales", async () => {
    const v = await leer(await viaje({ tarifaLlena: "NO", porcentajeTarifa: "90", aforo: "1", toneladasAforo: "28", toneladasDestino: "31" }));
    expect([v.toneladasAforo?.toString(), v.importe.toString(), v.importeChofer.toString()]).toEqual(["28", "280000", "252000"]); // 28 t × 10.000 y × 9.000
    const sin = await leer(await viaje({ toneladasAforo: "28", toneladasDestino: "31" }));
    expect([sin.toneladasAforo, sin.importe.toString()]).toEqual([null, "310000"]);
    // Editar sin mandar el aforo (otra pantalla) conserva el cálculo sobre el aforo
    await guardarViaje({ fecha: "2026-10-10", clienteId: String(ctx.cli), origenId: String(ctx.a), destinoId: String(ctx.b), toneladas: "30", toneladasDestino: "31", tarifaClienteModalidad: "POR_TONELADA", tarifaClienteValor: "10000" }, v.id, actor);
    expect((await prisma.viaje.findUniqueOrThrow({ where: { id: v.id } })).importe.toString()).toBe("280000");
    expect(await viaje({ aforo: "1", toneladasAforo: "0" })).toMatchObject({ ok: false, errores: { toneladasAforo: expect.any(String) } });
  });
});
