import { describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import { resolverTarifa, calcularImporte, calcularComision, puedeTransicionar, resultadoViaje, circuito, kmDe, recorridoExcesivo, numeroViaje, diferenciaToneladas, toneladasLiquidables } from "@/lib/viajes/calculos";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const base = { clienteId: null, origenId: null, destinoId: null, productoId: null, zonaId: null, vigenciaHasta: null, activo: true };
const tarifas = [
  { ...base, id: 1, modalidad: "POR_TONELADA", valor: "10000", vigenciaDesde: d("2026-01-01") }, // general
  { ...base, id: 2, modalidad: "POR_TONELADA", valor: "15000", zonaId: 3, vigenciaDesde: d("2026-01-01") }, // zona
  { ...base, id: 3, modalidad: "POR_TONELADA", valor: "18000", clienteId: 7, destinoId: 20, vigenciaDesde: d("2026-01-01"), vigenciaHasta: d("2026-06-30") },
  { ...base, id: 4, modalidad: "POR_TONELADA", valor: "21000", clienteId: 7, destinoId: 20, vigenciaDesde: d("2026-07-01") },
  { ...base, id: 5, modalidad: "POR_VIAJE", valor: "999999", clienteId: 8, vigenciaDesde: d("2026-01-01") }, // otro cliente
  { ...base, id: 6, modalidad: "POR_TONELADA", valor: "1", activo: false, clienteId: 7, destinoId: 20, productoId: 1, vigenciaDesde: d("2026-01-01") },
];
const crit = (o: Partial<Parameters<typeof resolverTarifa>[1]> = {}) => ({ clienteId: 7, origenId: 10, destinoId: 20, productoId: 1, zonaDestinoId: 3, fecha: d("2026-03-15"), ...o });

describe("resolverTarifa", () => {
  it("elige la más específica vigente a la fecha del viaje", () => {
    expect(resolverTarifa(tarifas, crit())?.id).toBe(3);
    expect(resolverTarifa(tarifas, crit({ fecha: d("2026-08-01") }))?.id).toBe(4); // la vieja venció
  });
  it("sin tarifa específica usa la de zona, y si no la general", () => {
    expect(resolverTarifa(tarifas, crit({ clienteId: 9 }))?.id).toBe(2);
    expect(resolverTarifa(tarifas, crit({ clienteId: 9, zonaDestinoId: 1 }))?.id).toBe(1);
  });
  it("ignora inactivas, futuras y de otros clientes", () => {
    expect(resolverTarifa(tarifas, crit({ fecha: d("2025-12-31") }))).toBeNull();
    expect(resolverTarifa(tarifas, crit())?.id).not.toBe(6);
    expect(resolverTarifa(tarifas, crit())?.id).not.toBe(5);
  });
});

describe("importes", () => {
  it("por tonelada, por km (cargados o estimados) y por viaje", () => {
    expect(calcularImporte("POR_TONELADA", "18000", { toneladas: "30.5" }).toString()).toBe("549000");
    expect(calcularImporte("POR_KM", "1200.5", { kmCargados: 300, kmEstimados: 280 }).toString()).toBe("360150");
    expect(calcularImporte("POR_KM", "1200", { kmCargados: null, kmEstimados: 280 }).toString()).toBe("336000");
    expect(calcularImporte("POR_VIAJE", "450000", {}).toString()).toBe("450000");
    expect(calcularImporte(null, null, {}).toString()).toBe("0");
  });
  it("comisión redondeada a centavos", () => {
    expect(calcularComision("549000", "8").toString()).toBe("43920");
    expect(calcularComision("100.01", "8.5").toString()).toBe("8.5");
    expect(calcularComision("1000", null).toString()).toBe("0");
  });
});

describe("estados", () => {
  it("solo hacia adelante o a cancelado; nunca desde cerrados", () => {
    expect(puedeTransicionar("PENDIENTE", "ASIGNADO")).toBe(true);
    expect(puedeTransicionar("ASIGNADO", "EN_VIAJE")).toBe(true); // se pueden saltear pasos
    expect(puedeTransicionar("EN_VIAJE", "CARGANDO")).toBe(false);
    expect(puedeTransicionar("EN_VIAJE", "CANCELADO")).toBe(true);
    expect(puedeTransicionar("FINALIZADO", "CANCELADO")).toBe(false);
    expect(puedeTransicionar("CANCELADO", "PENDIENTE")).toBe(false);
  });
  it("número de viaje", () => expect(numeroViaje(42)).toBe("V-00042"));
});

describe("resultado y circuito", () => {
  it("margen = facturación − comisión − gastos (sin anulados); cancelado no factura", () => {
    const gastos = [{ tipo: "PEAJE", importe: "5000", anulado: false }, { tipo: "VIATICO", importe: "8000", anulado: false }, { tipo: "PEAJE", importe: "999", anulado: true }];
    const r = resultadoViaje({ importe: "549000", comisionImporte: "43920", estado: "FINALIZADO" }, gastos);
    expect(r.margen.toString()).toBe("492080");
    expect(r.peajes.toString()).toBe("5000");
    expect(r.margenPorc?.toString()).toBe("89.63");
    expect(resultadoViaje({ importe: "549000", comisionImporte: "43920", estado: "CANCELADO" }, gastos).ingreso.toString()).toBe("0");
  });
  it("km: sin desglose todo cuenta como cargado", () => {
    expect(kmDe({ kmReales: 400, kmEstimados: 380, kmCargados: null, kmVacios: null })).toEqual({ total: 400, cargados: 400, vacios: 0 });
    expect(kmDe({ kmReales: 400, kmEstimados: null, kmCargados: null, kmVacios: 50 })).toEqual({ total: 400, cargados: 350, vacios: 50 });
  });
  it("circuito con vuelta cargada y con regreso vacío", () => {
    const ida = { kmReales: 600, kmEstimados: null, kmCargados: null, kmVacios: null, ingreso: "900000", costo: "100000" };
    const vuelta = { kmReales: 650, kmEstimados: null, kmCargados: 550, kmVacios: 100, ingreso: "700000", costo: "90000" };
    const c = circuito(ida, vuelta);
    expect([c.kmTotales, c.kmCargados, c.kmVacios, c.porcentajeProductivo]).toEqual([1250, 1150, 100, 92]);
    expect(c.margen.toString()).toBe("1410000");
    const v = circuito(ida, null, 600);
    expect([v.kmTotales, v.kmVacios, v.porcentajeProductivo]).toEqual([1200, 600, 50]);
    expect(v.ingresoVuelta.toString()).toBe("0");
  });
  it("recorridos excesivos", () => {
    expect(recorridoExcesivo({ kmEstimados: 400, kmReales: null }, 350, 20)).toMatch(/máximo/);
    expect(recorridoExcesivo({ kmEstimados: 300, kmReales: 380 }, 1000, 20)).toMatch(/20%/);
    expect(recorridoExcesivo({ kmEstimados: 300, kmReales: 350 }, 1000, 20)).toBeNull();
  });
  it("Decimal exacto (sin errores de coma flotante)", () => {
    expect(calcularImporte("POR_TONELADA", "0.1", { toneladas: "0.2" }).equals(new Decimal("0.02"))).toBe(true);
  });
});

describe("toneladas origen / destino", () => {
  it("la diferencia es destino − origen, con su porcentaje", () => {
    const d = diferenciaToneladas("30", "29.7");
    expect([d?.diferencia.toString(), d?.porcentaje?.toString()]).toEqual(["-0.3", "-1"]);
    expect(diferenciaToneladas("30", null)).toBeNull();
  });
  it("las tarifas se aplican sobre destino y, si falta, sobre origen", () => {
    expect(toneladasLiquidables("30", "29.5")).toBe("29.5");
    expect(toneladasLiquidables("30", null)).toBe("30");
    expect(toneladasLiquidables(null, null)).toBeNull();
  });
  it("el resultado descuenta al fletero", () => {
    const r = resultadoViaje({ importe: "500000", comisionImporte: "0", estado: "FINALIZADO", fleteroImporte: "420000" }, [{ tipo: "PEAJE", importe: "10000", anulado: false }]);
    expect([r.fletero.toString(), r.costoTotal.toString(), r.margen.toString()]).toEqual(["420000", "430000", "70000"]);
  });
});
