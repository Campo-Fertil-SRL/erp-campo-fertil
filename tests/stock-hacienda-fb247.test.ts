// FB-247: stock de hacienda por campo: stock inicial, partes, conteos del encargado (controla el total) y movimientos.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { guardarParte } from "@/lib/agro/partesHacienda";
import { anularMovimiento, diferenciasSinRevisar, evolucionStock, guardarMovimiento, marcarConteoRevisado, movidosSinDestino } from "@/lib/agro/stockHacienda";
import { obtenerAlertas } from "@/lib/alertas";
import { adminId, limpiar } from "./helpers";

let enc = 0, admin = 0, campo = 0, otro = 0;
const dia = (d: string) => new Date(`${d}T13:00:00Z`); // mediodía en Argentina
beforeEach(async () => {
  await limpiar();
  admin = await adminId();
  const rol = await prisma.rol.findUniqueOrThrow({ where: { codigo: "ENCARGADO_CAMPO" } });
  enc = (await prisma.usuario.create({ data: { nombre: "Ramón", email: "ramon", passwordHash: "x", rolId: rol.id } })).id;
  campo = (await prisma.campo.create({ data: { nombre: "La Elvira", encargadoId: enc, creadoEn: new Date("2026-01-01") } })).id;
  otro = (await prisma.campo.create({ data: { nombre: "El Ombú", creadoEn: new Date("2026-01-01") } })).id;
  const lote = await prisma.lote.create({ data: { campoId: campo, nombre: "Potrero 1" } });
  await prisma.usoGanadero.create({ data: { loteId: lote.id, hectareas: "50", desde: new Date("2026-01-01") } });
});

describe("FB-247: stock de hacienda", () => {
  it("el ejemplo: 5 vaquillitas → 3 vaquillitas + 2 vaquillas está OK; 5 + 3 alerta", async () => {
    expect(await guardarMovimiento({ tipo: "STOCK_INICIAL", campoId: String(campo), fecha: "2026-11-20", "cant__VAQUILLITA": "5" }, admin)).toMatchObject({ ok: true });
    expect(await guardarParte({ campoId: campo, fecha: "2026-11-21", conteo: { "conteo__VAQUILLITA": "3", "conteo__VAQUILLA": "2" } }, enc, dia("2026-11-21"))).toEqual({ ok: true });
    let ev = await evolucionStock(campo, "2026-11-21");
    expect(ev.pasos.at(-1)).toMatchObject({ que: "Conteo del encargado", contado: 5, esperado: 5, diferencia: 0 });
    expect(ev.stock).toEqual({ VAQUILLITA: 3, VAQUILLA: 2 });
    expect(await guardarParte({ campoId: campo, fecha: "2026-11-22", conteo: { "conteo__VAQUILLITA": "5", "conteo__VAQUILLA": "3" } }, enc, dia("2026-11-22"))).toEqual({ ok: true });
    ev = await evolucionStock(campo, "2026-11-22");
    expect(ev.pasos.at(-1)).toMatchObject({ contado: 8, esperado: 5, diferencia: 3, revisado: false });
    const difs = await diferenciasSinRevisar();
    expect(difs.map((d) => [d.campo, d.fecha, d.diferencia])).toEqual([["La Elvira", "2026-11-22", 3]]);
    expect((await obtenerAlertas({ permisos: ["partes_hacienda.ver"] })).filter((a) => a.nivel === "alta").map((a) => a.texto)).toEqual([expect.stringMatching(/La Elvira: el 22\/11\/2026 contaron 8 animales y tendría que haber 5 \(\+3\)/)]);
    // La oficina lo revisa: deja de alertar
    await marcarConteoRevisado(difs[0].parteId, admin);
    expect(await diferenciasSinRevisar()).toEqual([]);
  });

  it("nacidos, muertos y faltantes del parte; compras, ventas y traslados de la oficina; anular", async () => {
    await guardarMovimiento({ tipo: "STOCK_INICIAL", campoId: String(campo), fecha: "2026-11-01", "cant__VACA": "40", "cant__TORO": "2" }, admin);
    await guardarMovimiento({ tipo: "STOCK_INICIAL", campoId: String(otro), fecha: "2026-11-01", "cant__NOVILLO": "10" }, admin);
    await guardarParte({ campoId: campo, fecha: "2026-11-21", nacidos: "3", categorias: { "muertos__VACA": "1" } }, enc, dia("2026-11-21"));
    await guardarMovimiento({ tipo: "COMPRA", campoId: String(campo), fecha: "2026-11-21", "cant__TORO": "1" }, admin);
    const venta = await guardarMovimiento({ tipo: "VENTA", campoId: String(campo), fecha: "2026-11-21", "cant__VACA": "5" }, admin);
    await guardarMovimiento({ tipo: "TRASLADO", campoId: String(otro), campoDestinoId: String(campo), fecha: "2026-11-21", "cant__NOVILLO": "4" }, admin);
    let ev = await evolucionStock(campo, "2026-11-21");
    expect([ev.stock, ev.total]).toEqual([{ VACA: 34, TORO: 3, NACIDOS: 3, NOVILLO: 4 }, 44]);
    expect((await evolucionStock(otro, "2026-11-21")).stock).toEqual({ NOVILLO: 6 });
    // Anular la venta: vuelven las 5 vacas
    const m = await prisma.movimientoHacienda.findFirstOrThrow({ where: { tipo: "VENTA" } });
    expect(venta.ok && (await anularMovimiento(m.id, "cargada de más", admin)).ok).toBe(true);
    ev = await evolucionStock(campo, "2026-11-21");
    expect(ev.total).toBe(49);
    // Conteo que da con el total (los nacidos ya clasificados como terneros): OK
    await guardarParte({ campoId: campo, fecha: "2026-11-22", conteo: { "conteo__VACA": "39", "conteo__TORO": "3", "conteo__TERNERO": "3", "conteo__NOVILLO": "4" } }, enc, dia("2026-11-22"));
    expect((await evolucionStock(campo, "2026-11-22")).pasos.at(-1)).toMatchObject({ contado: 49, esperado: 49, diferencia: 0 });
  });

  it("valida: sin cantidades, traslado al mismo campo, fecha futura; el encargado solo avisa traslados de su campo", async () => {
    expect(await guardarMovimiento({ tipo: "COMPRA", campoId: String(campo), fecha: "2026-11-20" }, admin)).toMatchObject({ ok: false });
    expect(await guardarMovimiento({ tipo: "TRASLADO", campoId: String(campo), campoDestinoId: String(campo), fecha: "2026-11-20", "cant__VACA": "1" }, admin)).toMatchObject({ ok: false });
    expect(await guardarMovimiento({ tipo: "COMPRA", campoId: String(campo), fecha: "2099-01-01", "cant__VACA": "1" }, admin)).toMatchObject({ ok: false });
    expect(await guardarMovimiento({ tipo: "VENTA", campoId: String(campo), fecha: "2026-11-20", "cant__VACA": "1" }, enc, "ENCARGADO")).toMatchObject({ ok: false });
    expect(await guardarMovimiento({ tipo: "TRASLADO", campoId: String(otro), campoDestinoId: String(campo), fecha: "2026-11-20", "cant__VACA": "1" }, enc, "ENCARGADO")).toMatchObject({ ok: false, error: expect.stringMatching(/a tu cargo/) });
    expect(await guardarMovimiento({ tipo: "TRASLADO", campoId: String(campo), campoDestinoId: String(otro), fecha: "2026-11-20", "cant__VACA": "1" }, enc, "ENCARGADO")).toMatchObject({ ok: true });
  });

  it("FB-248: los nacidos se cargan como ternero o ternera y suman a esa categoría", async () => {
    await guardarMovimiento({ tipo: "STOCK_INICIAL", campoId: String(campo), fecha: "2026-11-20", "cant__VACA": "10" }, admin);
    expect(await guardarParte({ campoId: campo, fecha: "2026-11-21", categorias: { "nacidos__TERNERA": "2", "nacidos__TERNERO": "1", "muertos__VACA": "1" }, conteo: { "conteo__VACA": "9", "conteo__TERNERA": "2", "conteo__TERNERO": "1" } }, enc, dia("2026-11-21"))).toEqual({ ok: true });
    const p = await prisma.parteHacienda.findFirstOrThrow();
    expect([p.nacidos, p.muertos, p.detalle]).toEqual([3, 1, { nacidos: { TERNERO: 1, TERNERA: 2 }, muertos: { VACA: 1 } }]);
    const ev = await evolucionStock(campo, "2026-11-21");
    expect(ev.pasos.at(-1)).toMatchObject({ contado: 12, esperado: 12, diferencia: 0 });
    // No acepta nacidos de otra categoría
    await guardarParte({ campoId: campo, fecha: "2026-11-21", categorias: { "nacidos__TORO": "5" } }, enc, dia("2026-11-21"));
    expect((await prisma.parteHacienda.findFirstOrThrow()).nacidos).toBe(0);
  });
});

describe("FB-299: traslado a un tercero", () => {
  it("sale del campo y no entra en ningún otro; pide a quién", async () => {
    await guardarMovimiento({ tipo: "STOCK_INICIAL", campoId: String(campo), fecha: "2026-11-20", "cant__VACA": "10" }, admin);
    expect(await guardarMovimiento({ tipo: "TRASLADO", campoId: String(campo), campoDestinoId: "TERCERO", destinoTercero: " ", fecha: "2026-11-21", "cant__VACA": "3" }, admin)).toMatchObject({ ok: false, error: expect.stringMatching(/tercero/) });
    expect(await guardarMovimiento({ tipo: "TRASLADO", campoId: String(campo), campoDestinoId: "TERCERO", destinoTercero: "Pérez (capitalización)", fecha: "2026-11-21", "cant__VACA": "3" }, admin)).toMatchObject({ ok: true });
    const ev = await evolucionStock(campo, "2026-11-22");
    expect(ev.stock.VACA).toBe(7);
    expect(ev.pasos.at(-1)).toMatchObject({ que: "Traslado a un tercero (Pérez (capitalización))", cambio: -3 });
    expect((await evolucionStock(otro, "2026-11-22")).pasos).toEqual([]);
  });
});

describe("FB-300: lo movido en el parte descuenta del campo; la oficina indica a dónde fue", () => {
  it("descuenta con el parte, suma en el destino sin descontar dos veces, y avisa lo pendiente", async () => {
    await guardarMovimiento({ tipo: "STOCK_INICIAL", campoId: String(campo), fecha: "2026-11-20", "cant__VACA": "174", "cant__TORO": "6" }, admin);
    // Nacen 2 terneros, se mueven 2 vacas y el encargado cuenta 172 vacas + 6 toros + 2 terneros: da OK
    expect(await guardarParte({ campoId: campo, fecha: "2026-11-21", categorias: { "nacidos__TERNERO": "2", "movidos__VACA": "2" }, conteo: { "conteo__VACA": "172", "conteo__TORO": "6", "conteo__TERNERO": "2" } }, enc, dia("2026-11-21"))).toEqual({ ok: true });
    let ev = await evolucionStock(campo, "2026-11-22");
    expect(ev.pasos.find((p) => p.que === "Conteo del encargado")).toMatchObject({ esperado: 180, contado: 180, diferencia: 0 });
    expect(ev.pasos.find((p) => p.que === "Parte del encargado")).toMatchObject({ cambio: 0, detalle: "2 nacidos · 2 movidos a otro campo" });
    expect(await movidosSinDestino()).toMatchObject([{ campoId: campo, fecha: "2026-11-21", pendientes: { VACA: 2 }, total: 2 }]);
    // No se puede indicar más de lo pendiente
    expect(await guardarMovimiento({ tipo: "TRASLADO", deParte: "1", campoId: String(campo), campoDestinoId: String(otro), fecha: "2026-11-21", "cant__VACA": "3" }, admin)).toMatchObject({ ok: false });
    expect(await guardarMovimiento({ tipo: "TRASLADO", deParte: "1", campoId: String(campo), campoDestinoId: String(otro), fecha: "2026-11-21", "cant__VACA": "1" }, admin)).toMatchObject({ ok: true });
    expect(await guardarMovimiento({ tipo: "TRASLADO", deParte: "1", campoId: String(campo), campoDestinoId: "TERCERO", destinoTercero: "Gómez", fecha: "2026-11-21", "cant__VACA": "1" }, admin)).toMatchObject({ ok: true });
    expect(await movidosSinDestino()).toEqual([]);
    ev = await evolucionStock(campo, "2026-11-22");
    expect(ev.total).toBe(180); // no se descontó dos veces
    expect(ev.pasos.filter((p) => p.que.startsWith("Destino de lo movido")).map((p) => p.que)).toEqual(["Destino de lo movido: El Ombú", "Destino de lo movido: un tercero (Gómez)"]);
    expect((await evolucionStock(otro, "2026-11-22")).pasos.map((p) => [p.que, p.cambio])).toEqual([["Traslado desde La Elvira", 1]]);
    // Sin movidos ese día no deja
    expect(await guardarMovimiento({ tipo: "TRASLADO", deParte: "1", campoId: String(campo), campoDestinoId: String(otro), fecha: "2026-11-20", "cant__VACA": "1" }, admin)).toMatchObject({ ok: false });
  });
});
