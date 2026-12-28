import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { totalesOrden, estadoPorRecepcion, sugerenciaReposicion, permisoTransicion } from "@/lib/compras/calculos";
import { crearOrden, actualizarOrden, cambiarEstadoOrden, recibirOrden, reposicion, stockPorArticulo, type EntradaOrden } from "@/lib/compras/ordenes";
import { transferirStock, darDeBajaStock, ingresarStock } from "@/lib/agro/stock";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { crear, actualizar } from "@/lib/entidades/servicio";
import { todosLosPermisos } from "@/lib/permisos-catalogo";
import { limpiar, adminId } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("cálculos de compras", () => {
  it("totales por línea redondeados a centavos, IVA por alícuota", () => {
    const t = totalesOrden([{ cantidad: "3", precioUnitario: "1234.567", alicuotaIva: "21" }, { cantidad: "10", precioUnitario: "100", alicuotaIva: "10.5" }]);
    expect([t.porLinea[0].subtotal.toString(), t.subtotal.toString(), t.iva.toString(), t.total.toString()]).toEqual(["3703.7", "4703.7", "882.78", "5586.48"]);
  });
  it("estado según lo recibido, reposición y permisos por transición", () => {
    expect(estadoPorRecepcion([{ cantidad: "8", cantidadRecibida: "8" }, { cantidad: "2", cantidadRecibida: "1" }])).toBe("PARCIAL");
    expect(estadoPorRecepcion([{ cantidad: "8", cantidadRecibida: "8" }])).toBe("RECIBIDA");
    expect(sugerenciaReposicion("3", "2", "10")?.toString()).toBe("5");
    expect(sugerenciaReposicion("8", "2", "10")).toBeNull();
    expect(sugerenciaReposicion("0", "0", null)).toBeNull();
    expect([permisoTransicion("SOLICITADA", "APROBADA"), permisoTransicion("SOLICITADA", "BORRADOR"), permisoTransicion("APROBADA", "EMITIDA"), permisoTransicion("EMITIDA", "CANCELADA")]).toEqual(["compras.aprobar", "compras.aprobar", "compras.editar", "compras.anular"]);
  });
});

describe("órdenes de compra, recepción y stock", () => {
  let actor = 0;
  const todos = todosLosPermisos();
  const ctx = {} as Record<string, number>;
  const orden = (o: Partial<EntradaOrden> = {}): EntradaOrden => ({
    fecha: "2026-09-20", proveedorId: String(ctx.prov), depositoId: String(ctx.dep), centroCosto: "FLOTA", equipoId: "", campoId: "", fechaEntrega: "", condicionPago: "30 días", observaciones: "",
    ...o,
    lineas: (o.lineas ?? [
      { articuloId: String(ctx.filtro), cantidad: "10", precioUnitario: "15.000,50", alicuotaIva: "21" },
      { articuloId: String(ctx.cub), cantidad: "8", precioUnitario: "850000", alicuotaIva: "21" },
    ]).map((l) => ({ moneda: "ARS", ...l })),
  });
  const hasta = async (id: number, estados: string[]) => {
    for (const e of estados) { const r = await cambiarEstadoOrden(id, e as never, actor, todos, e === "CANCELADA" ? "motivo" : undefined); if (!r.ok) throw new Error(r.error); }
  };

  beforeEach(async () => {
    await limpiar();
    actor = await adminId();
    ctx.dep = (await prisma.deposito.findUniqueOrThrow({ where: { nombre: "Depósito principal" } })).id;
    ctx.dep2 = (await prisma.deposito.upsert({ where: { nombre: "Taller" }, update: { activo: true }, create: { nombre: "Taller" } })).id;
    ctx.prov = (await prisma.proveedor.create({ data: { razonSocial: "Repuestos del Litoral SA" } })).id;
    ctx.filtro = (await prisma.articulo.create({ data: { nombre: "Filtro de aceite", tipo: "REPUESTO", unidad: "UNIDAD", stockMinimo: 12 } })).id;
    ctx.cub = (await prisma.articulo.create({ data: { nombre: "Cubierta 295/80 Bridgestone", tipo: "CUBIERTA", unidad: "UNIDAD", medida: "295/80 R22.5", stockMinimo: 4 } })).id;
  });

  it("crea la orden con totales calculados en el servidor y solo la edita en borrador", async () => {
    const r = await crearOrden(orden(), actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const oc = await prisma.ordenCompra.findUniqueOrThrow({ where: { id: r.id }, include: { items: true } });
    expect([oc.estado, oc.subtotal.toString(), oc.iva.toString(), oc.total.toString(), oc.items.length]).toEqual(["BORRADOR", "6950005", "1459501.05", "8409506.05", 2]);
    expect((await actualizarOrden(r.id, orden({ lineas: [{ articuloId: String(ctx.filtro), cantidad: "5", precioUnitario: "100", alicuotaIva: "21" }] }), actor)).ok).toBe(true);
    await hasta(r.id, ["SOLICITADA"]);
    const bloqueada = await actualizarOrden(r.id, orden(), actor);
    expect(bloqueada.ok).toBe(false);
  });

  it("valida líneas: cubiertas en unidades enteras, precio y cantidad", async () => {
    const r = await crearOrden(orden({ lineas: [{ articuloId: String(ctx.cub), cantidad: "2,5", precioUnitario: "1", alicuotaIva: "21" }, { articuloId: String(ctx.filtro), cantidad: "0", precioUnitario: "1", alicuotaIva: "21" }] }), actor);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errores).sort()).toEqual(["linea0", "linea1"]);
    expect((await crearOrden(orden({ lineas: [] }), actor)).ok).toBe(false);
  });

  it("circuito de estados con permisos: sin permiso de aprobar no se aprueba; emitir exige proveedor", async () => {
    const sinProv = await crearOrden(orden({ proveedorId: "" }), actor);
    if (!sinProv.ok) throw new Error();
    await hasta(sinProv.id, ["SOLICITADA"]);
    const noPuede = await cambiarEstadoOrden(sinProv.id, "APROBADA", actor, todos.filter((p) => p !== "compras.aprobar"));
    expect(noPuede).toEqual({ ok: false, error: "No tenés permiso para esta acción" });
    await hasta(sinProv.id, ["APROBADA"]);
    const emitir = await cambiarEstadoOrden(sinProv.id, "EMITIDA", actor, todos);
    expect(emitir.ok).toBe(false);
    const salto = await cambiarEstadoOrden(sinProv.id, "RECIBIDA", actor, todos);
    expect(salto.ok).toBe(false);
    const hist = await prisma.historialOrdenCompra.findMany({ where: { ordenId: sinProv.id }, orderBy: { id: "asc" } });
    expect(hist.map((h) => h.hacia)).toEqual(["BORRADOR", "SOLICITADA", "APROBADA"]);
  });

  it("no sube el stock hasta recibir; recepción parcial y luego total; no se recibe de más", async () => {
    const r = await crearOrden(orden(), actor);
    if (!r.ok) throw new Error();
    const items = await prisma.itemOrdenCompra.findMany({ where: { ordenId: r.id }, orderBy: { id: "asc" } });
    await hasta(r.id, ["SOLICITADA", "APROBADA"]);
    const antes = await recibirOrden(r.id, { fecha: "2026-09-22", depositoId: String(ctx.dep), remito: "", observaciones: "", lineas: [{ itemId: String(items[0].id), cantidad: "4" }] }, actor);
    expect(antes.ok).toBe(false); // aprobada pero no emitida
    await hasta(r.id, ["EMITIDA"]);
    expect((await stockPorArticulo()).get(ctx.filtro)?.toString() ?? "0").toBe("0");

    const r1 = await recibirOrden(r.id, { fecha: "2026-09-22", depositoId: String(ctx.dep), remito: "0001-00012345", observaciones: "", lineas: [{ itemId: String(items[0].id), cantidad: "4" }, { itemId: String(items[1].id), cantidad: "3" }] }, actor);
    if (!r1.ok) throw new Error(JSON.stringify(r1.errores));
    expect(r1.codigosCubiertas).toEqual(["CUB-0001", "CUB-0002", "CUB-0003"]);
    let oc = await prisma.ordenCompra.findUniqueOrThrow({ where: { id: r.id } });
    expect(oc.estado).toBe("PARCIAL");
    const saldo = await prisma.stockArticulo.findUniqueOrThrow({ where: { articuloId_depositoId: { articuloId: ctx.filtro, depositoId: ctx.dep } } });
    expect([saldo.cantidad.toString(), saldo.costoPromedio.toString()]).toEqual(["4", "15000.5"]);
    const mov = await prisma.movimientoStock.findFirstOrThrow({ where: { articuloId: ctx.filtro } });
    expect([mov.tipo, mov.recepcionId, mov.proveedorId, mov.comprobante]).toEqual(["INGRESO", r1.id, ctx.prov, "OC-00001 · remito 0001-00012345"]);
    // Las cubiertas no pasan por el saldo de stock (se individualizan): nada de doble conteo.
    expect(await prisma.stockArticulo.count({ where: { articuloId: ctx.cub } })).toBe(0);
    const cubs = await prisma.cubierta.findMany({ orderBy: { codigo: "asc" } });
    expect(cubs.map((c) => [c.estado, c.costoCompra.toString(), c.medida, c.articuloId, c.recepcionId, c.proveedorId])).toEqual(Array(3).fill(["STOCK", "850000", "295/80 R22.5", ctx.cub, r1.id, ctx.prov]));
    expect((await stockPorArticulo()).get(ctx.cub)?.toString()).toBe("3");

    const deMas = await recibirOrden(r.id, { fecha: "2026-09-23", depositoId: String(ctx.dep), remito: "", observaciones: "", lineas: [{ itemId: String(items[0].id), cantidad: "7" }] }, actor);
    expect(deMas.ok).toBe(false);
    if (!deMas.ok) expect(deMas.errores[`item${items[0].id}`]).toContain("quedan 6 pendientes");

    const r2 = await recibirOrden(r.id, { fecha: "2026-09-25", depositoId: String(ctx.dep2), remito: "", observaciones: "", lineas: [{ itemId: String(items[0].id), cantidad: "6" }, { itemId: String(items[1].id), cantidad: "5" }] }, actor);
    if (!r2.ok) throw new Error(JSON.stringify(r2.errores));
    expect(r2.codigosCubiertas.at(-1)).toBe("CUB-0008");
    oc = await prisma.ordenCompra.findUniqueOrThrow({ where: { id: r.id } });
    expect(oc.estado).toBe("RECIBIDA");
    expect((await cambiarEstadoOrden(r.id, "CANCELADA", actor, todos, "x")).ok).toBe(false);
  });

  it("precio histórico: la recepción usa el precio de la orden aunque después se compre más caro", async () => {
    await ingresarStock({ articuloId: ctx.filtro, depositoId: ctx.dep, cantidad: "10", costoUnitario: "10000", fecha: d("2026-09-01") }, actor);
    const r = await crearOrden(orden({ lineas: [{ articuloId: String(ctx.filtro), cantidad: "10", precioUnitario: "20000", alicuotaIva: "21" }] }), actor);
    if (!r.ok) throw new Error();
    await hasta(r.id, ["SOLICITADA", "APROBADA", "EMITIDA"]);
    const item = await prisma.itemOrdenCompra.findFirstOrThrow({ where: { ordenId: r.id } });
    const r2 = await crearOrden(orden({ lineas: [{ articuloId: String(ctx.filtro), cantidad: "1", precioUnitario: "99999", alicuotaIva: "21" }] }), actor);
    if (!r2.ok) throw new Error();
    const rec = await recibirOrden(r.id, { fecha: "2026-09-22", depositoId: String(ctx.dep), remito: "", observaciones: "", lineas: [{ itemId: String(item.id), cantidad: "10" }] }, actor);
    if (!rec.ok) throw new Error();
    const saldo = await prisma.stockArticulo.findUniqueOrThrow({ where: { articuloId_depositoId: { articuloId: ctx.filtro, depositoId: ctx.dep } } });
    expect([saldo.cantidad.toString(), saldo.costoPromedio.toString()]).toEqual(["20", "15000"]);
  });

  it("cerrar con lo recibido y cancelar (con motivo; no si ya se recibió algo)", async () => {
    const r = await crearOrden(orden(), actor);
    if (!r.ok) throw new Error();
    await hasta(r.id, ["SOLICITADA", "APROBADA", "EMITIDA"]);
    const items = await prisma.itemOrdenCompra.findMany({ where: { ordenId: r.id }, orderBy: { id: "asc" } });
    await recibirOrden(r.id, { fecha: "2026-09-22", depositoId: String(ctx.dep), remito: "", observaciones: "", lineas: [{ itemId: String(items[0].id), cantidad: "10" }] }, actor);
    expect((await cambiarEstadoOrden(r.id, "RECIBIDA", actor, todos)).ok).toBe(true);
    const otra = await crearOrden(orden(), actor);
    if (!otra.ok) throw new Error();
    expect((await cambiarEstadoOrden(otra.id, "CANCELADA", actor, todos)).ok).toBe(false); // sin motivo
    expect((await cambiarEstadoOrden(otra.id, "CANCELADA", actor, todos, "Se consiguió en otro lado")).ok).toBe(true);
  });

  it("qué comprar: descuenta lo ya pedido y cuenta las cubiertas en stock", async () => {
    await ingresarStock({ articuloId: ctx.filtro, depositoId: ctx.dep, cantidad: "5", costoUnitario: "100", fecha: d("2026-09-01") }, actor);
    let rep = await reposicion();
    expect(rep.map((x) => [x.articulo.nombre, x.stock.toString(), x.pedido.toString(), x.sugerido.toString()])).toEqual([["Cubierta 295/80 Bridgestone", "0", "0", "4"], ["Filtro de aceite", "5", "0", "7"]]);
    const r = await crearOrden(orden({ lineas: [{ articuloId: String(ctx.filtro), cantidad: "3", precioUnitario: "100", alicuotaIva: "21" }] }), actor);
    if (!r.ok) throw new Error();
    rep = await reposicion();
    expect(rep.find((x) => x.articulo.id === ctx.filtro)?.sugerido.toString()).toBe("7"); // borrador no cuenta como pedido
    await hasta(r.id, ["SOLICITADA"]);
    rep = await reposicion();
    expect(rep.find((x) => x.articulo.id === ctx.filtro)?.sugerido.toString()).toBe("4");
  });

  it("transferencia entre depósitos al costo promedio y baja con motivo", async () => {
    await ingresarStock({ articuloId: ctx.filtro, depositoId: ctx.dep, cantidad: "10", costoUnitario: "100", fecha: d("2026-09-01") }, actor);
    await ingresarStock({ articuloId: ctx.filtro, depositoId: ctx.dep2, cantidad: "10", costoUnitario: "200", fecha: d("2026-09-01") }, actor);
    const t = await transferirStock({ articuloId: ctx.filtro, desdeId: ctx.dep, haciaId: ctx.dep2, cantidad: "10", fecha: d("2026-09-02") }, actor);
    const [o, dd] = await Promise.all([ctx.dep, ctx.dep2].map((dep) => prisma.stockArticulo.findUniqueOrThrow({ where: { articuloId_depositoId: { articuloId: ctx.filtro, depositoId: dep } } })));
    expect([o.cantidad.toString(), dd.cantidad.toString(), dd.costoPromedio.toString()]).toEqual(["0", "20", "150"]);
    const movs = await prisma.movimientoStock.findMany({ where: { transferenciaId: t.transferenciaId } });
    expect(movs.map((m) => m.cantidad.toString()).sort()).toEqual(["-10", "10"]);
    await expect(transferirStock({ articuloId: ctx.filtro, desdeId: ctx.dep, haciaId: ctx.dep2, cantidad: "1", fecha: d("2026-09-02") }, actor)).rejects.toThrow("Stock insuficiente");
    await expect(darDeBajaStock({ articuloId: ctx.filtro, depositoId: ctx.dep2, cantidad: "2", motivo: " ", fecha: d("2026-09-03") }, actor)).rejects.toThrow("motivo");
    const b = await darDeBajaStock({ articuloId: ctx.filtro, depositoId: ctx.dep2, cantidad: "2", motivo: "Rotos", fecha: d("2026-09-03") }, actor);
    expect([b.tipo, b.cantidad.toString(), b.costoTotal.toString()]).toEqual(["BAJA", "-2", "300"]);
  });

  it("FB-495: la moneda se elige en cada renglón; los en dólares, al recibir, entran al stock en pesos con el dólar divisa del día", async () => {
    const sin = await crearOrden(orden({ lineas: [{ articuloId: String(ctx.filtro), cantidad: "1", precioUnitario: "10", alicuotaIva: "21", moneda: "" }] }), actor);
    expect(sin.ok ? null : sin.errores.linea0).toMatch(/elegí si el precio es en pesos o en dólares/);
    const r = await crearOrden(orden({ lineas: [
      { articuloId: String(ctx.filtro), cantidad: "10", precioUnitario: "12,50", alicuotaIva: "21", moneda: "USD" },
      { articuloId: String(ctx.cub), cantidad: "2", precioUnitario: "1000", alicuotaIva: "21", moneda: "ARS" },
    ] }), actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const oc = await prisma.ordenCompra.findUniqueOrThrow({ where: { id: r.id }, include: { items: { orderBy: { id: "asc" } } } });
    expect([oc.items.map((i) => i.moneda), oc.total.toString(), oc.totalUsd.toString()]).toEqual([["USD", "ARS"], "2420", "151.25"]);
    await hasta(r.id, ["SOLICITADA", "APROBADA", "EMITIDA"]);
    const recibir = (lineas: { itemId: string; cantidad: string }[]) => recibirOrden(r.id, { fecha: "2026-09-22", depositoId: String(ctx.dep), remito: "", observaciones: "", lineas }, actor);
    // Solo lo que está en pesos: no hace falta el dólar
    const soloPesos = await recibir([{ itemId: String(oc.items[1].id), cantidad: "1" }]);
    expect(soloPesos.ok).toBe(true);
    const sinDolar = await recibir([{ itemId: String(oc.items[0].id), cantidad: "4" }]);
    expect(sinDolar.ok ? null : sinDolar.errores.general).toMatch(/no hay dólar divisa/);
    await prisma.cotizacion.create({ data: { tipo: "DOLAR_DIVISA", fecha: d("2026-09-21"), valor: "1450", fuente: "MANUAL" } });
    const ok = await recibir([{ itemId: String(oc.items[0].id), cantidad: "4" }]); // el 22 no hay dólar: toma el del 21
    if (!ok.ok) throw new Error(JSON.stringify(ok.errores));
    const saldo = await prisma.stockArticulo.findUniqueOrThrow({ where: { articuloId_depositoId: { articuloId: ctx.filtro, depositoId: ctx.dep } } });
    expect([saldo.cantidad.toString(), saldo.costoPromedio.toString()]).toEqual(["4", "18125"]); // US$ 12,50 × 1.450
    expect((await prisma.recepcion.findUniqueOrThrow({ where: { id: ok.id } })).cotizacion?.toString()).toBe("1450");
  });

  it("artículos: la cubierta exige medida y va por unidad; el tipo no cambia si ya tiene compras", async () => {
    const def = obtenerEntidad("articulos")!;
    const sinMedida = await crear(def, { nombre: "Cubierta X", tipo: "CUBIERTA", unidad: "KG" }, actor);
    expect(sinMedida.ok).toBe(false);
    const ok = await crear(def, { nombre: "Cubierta X", tipo: "CUBIERTA", unidad: "KG", medida: "11R22.5" }, actor);
    if (!ok.ok) throw new Error(JSON.stringify(ok.errores));
    expect((await prisma.articulo.findUniqueOrThrow({ where: { id: ok.id } })).unidad).toBe("UNIDAD");
    await crearOrden(orden({ lineas: [{ articuloId: String(ctx.filtro), cantidad: "1", precioUnitario: "1", alicuotaIva: "21" }] }), actor);
    const cambio = await actualizar(def, ctx.filtro, { nombre: "Filtro de aceite", tipo: "OTRO", unidad: "UNIDAD" }, actor);
    expect(cambio.ok).toBe(false);
  });
});
