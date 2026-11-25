import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { permisosEfectivos } from "@/lib/auth-core";
import { crearUsuario, guardarSeccionesUsuario, seccionesUsuario } from "@/lib/usuarios";
import { cambiarTarifasViaje } from "@/lib/viajes/servicio";
import { ganaderiaCampania } from "@/lib/agro/arrendamiento";
import { NAVEGACION } from "@/lib/nav";
import { limpiar, adminId } from "./helpers";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const s = (x: { toString(): string } | null | undefined) => x?.toString() ?? null;
let actor = 0;
beforeEach(async () => { await limpiar(); actor = await adminId(); });

describe("FB-077: cambiar tarifas de un viaje finalizado", () => {
  const crear = async (extra: Record<string, unknown> = {}) => {
    const cli = await prisma.cliente.create({ data: { razonSocial: "Acopio SA" } });
    const o = await prisma.lugar.create({ data: { nombre: "A" } }), dst = await prisma.lugar.create({ data: { nombre: "B" } });
    const ch = await prisma.chofer.create({ data: { nombre: "Juan", apellido: "Pérez", dni: "20111222", porcentajeComision: "10" } });
    return prisma.viaje.create({ data: {
      fecha: d("2026-10-01"), estado: "FINALIZADO", clienteId: cli.id, origenId: o.id, destinoId: dst.id, choferId: ch.id, toneladas: "31", toneladasDestino: "30",
      tarifaModalidad: "POR_TONELADA", tarifaValor: "10000", importe: "300000",
      tarifaChoferModalidad: "POR_TONELADA", tarifaChoferValor: "8000", importeChofer: "240000", comisionBase: "PORCENTAJE_TARIFA", comisionValor: "10", comisionImporte: "24000",
      ...extra,
    } as never });
  };

  it("recalcula los importes con las toneladas descargadas y queda auditado", async () => {
    const v = await crear();
    const r = await cambiarTarifasViaje(v.id, { tarifaClienteModalidad: "POR_TONELADA", tarifaClienteValor: "12.000", tarifaChoferModalidad: "POR_TONELADA", tarifaChoferValor: "9000" }, actor);
    expect(r.ok).toBe(true);
    const n = await prisma.viaje.findUniqueOrThrow({ where: { id: v.id } });
    expect([n.importe, n.importeChofer, n.comisionImporte, n.tarifaValor].map(s)).toEqual(["360000", "270000", "27000", "12000"]);
    expect(await prisma.auditoria.count({ where: { modulo: "viajes", registroId: String(v.id), operacion: "EDITAR" } })).toBe(1);
    // Sin cambios: avisa
    expect(await cambiarTarifasViaje(v.id, { tarifaClienteModalidad: "POR_TONELADA", tarifaClienteValor: "12000", tarifaChoferModalidad: "POR_TONELADA", tarifaChoferValor: "9000" }, actor)).toMatchObject({ ok: false });
    // El chofer no puede superar al cliente
    expect(await cambiarTarifasViaje(v.id, { tarifaClienteModalidad: "POR_TONELADA", tarifaClienteValor: "12000", tarifaChoferModalidad: "POR_TONELADA", tarifaChoferValor: "13000" }, actor)).toMatchObject({ ok: false, errores: { tarifaChoferValor: expect.stringMatching(/mayor/) } });
  });

  it("la del chofer se bloquea si el viaje ya está liquidado; la del cliente sigue", async () => {
    const v0 = await crear();
    const liq = await prisma.liquidacion.create({ data: { choferId: v0.choferId!, desde: d("2026-10-01"), hasta: d("2026-10-31") } });
    await prisma.viaje.update({ where: { id: v0.id }, data: { liquidacionId: liq.id } });
    const r = await cambiarTarifasViaje(v0.id, { tarifaClienteModalidad: "POR_TONELADA", tarifaClienteValor: "10000", tarifaChoferModalidad: "POR_TONELADA", tarifaChoferValor: "7000" }, actor);
    expect(r).toMatchObject({ ok: false, errores: { tarifaChoferValor: expect.stringMatching(/liquidación/) } });
    expect((await cambiarTarifasViaje(v0.id, { tarifaClienteModalidad: "POR_VIAJE", tarifaClienteValor: "500000", tarifaChoferModalidad: "POR_TONELADA", tarifaChoferValor: "8000" }, actor)).ok).toBe(true);
    expect(s((await prisma.viaje.findUniqueOrThrow({ where: { id: v0.id } })).importe)).toBe("500000");
  });
});

describe("FB-076: secciones habilitadas por usuario", () => {
  it("deshabilitar quita todo lo de la sección; habilitar da lo del rol (o solo ver)", async () => {
    const rol = await prisma.rol.findUniqueOrThrow({ where: { codigo: "LOGISTICA" }, include: { permisos: { include: { permiso: true } } } });
    const c = await crearUsuario({ nombre: "Ana", email: "ana@x.com", rolId: rol.id, password: "Clave1234" }, actor);
    if (!c.ok) throw new Error();
    const delRol = rol.permisos.map((p) => p.permiso.codigo);
    const efectivos = async () => { const u = await prisma.usuario.findUniqueOrThrow({ where: { id: c.id }, include: { permisosPropios: { include: { permiso: true } } } }); return permisosEfectivos("LOGISTICA", delRol, u.permisosPropios.map((p) => ({ codigo: p.permiso.codigo, tipo: p.tipo }))); };
    const sec = seccionesUsuario(delRol, await efectivos());
    expect(sec.find((x) => x.grupo === "Transporte")?.habilitada).toBe(true);
    expect((await efectivos()).some((p) => p.startsWith("cobranzas.") || p.startsWith("pagos."))).toBe(false); // deshabilitado para todos (FB-082; Caja y bancos se rehabilitó en FB-282)
    // Todas las que tiene, menos Transporte, y además Ganadería (que el rol no tiene)
    await guardarSeccionesUsuario(c.id, [...sec.filter((x) => x.habilitada && x.grupo !== "Transporte").map((x) => x.grupo), "Ganadería"], actor);
    const e = await efectivos();
    expect(e.some((p) => p.startsWith("viajes.") || p.startsWith("lugares."))).toBe(false);
    expect(e).toContain("choferes.ver");
    expect(e.filter((p) => p.startsWith("ganaderia."))).toEqual(["ganaderia.ver"]);
    // Volver a habilitar Transporte devuelve lo del rol
    await guardarSeccionesUsuario(c.id, [...seccionesUsuario(delRol, e).filter((x) => x.habilitada).map((x) => x.grupo), "Transporte"], actor);
    expect(await efectivos()).toEqual(expect.arrayContaining(delRol.filter((p) => p.startsWith("viajes."))));
  });
});

describe("FB-078: Ganadería separada", () => {
  it("tiene su grupo de menú y su permiso; muestra los lotes con ganado y su costo del campo", async () => {
    expect(NAVEGACION.find((g) => g.titulo === "Ganadería")?.items.map((i) => i.permiso)).toEqual(["ganaderia.ver", "partes_hacienda.ver", "partes_hacienda.ver"]) // FB-239: + partes diarios de hacienda;
    const campo = await prisma.campo.create({ data: { nombre: "El Ombú", superficieTotal: "200", tenencia: "PROPIO" } });
    await prisma.contratoArrendamiento.create({ data: { campoId: campo.id, forma: "MONTO_HA", moneda: "ARS", valorHa: "1000" } }); // FB-178: el arrendamiento es un contrato
    const l1 = await prisma.lote.create({ data: { campoId: campo.id, nombre: "1", superficie: "100" } });
    const l2 = await prisma.lote.create({ data: { campoId: campo.id, nombre: "2", superficie: "100" } });
    await prisma.usoGanadero.create({ data: { loteId: l1.id, hectareas: "100", desde: d("2026-06-01"), hasta: d("2027-06-01") } });
    const soja = await prisma.cultivo.findUniqueOrThrow({ where: { nombre: "Soja" } });
    const camp = await prisma.campania.create({ data: { nombre: "Soja 2026/2027", ciclo: "2026/2027", cultivoId: soja.id } });
    await prisma.siembra.create({ data: { nombre: "s", campaniaId: camp.id, loteId: l2.id, cultivoId: soja.id, superficieSembrada: "100" } });
    await prisma.cotizacion.create({ data: { tipo: "DOLAR", fecha: d("2026-10-01"), valor: "1000", fuente: "MANUAL" } });
    const g = await ganaderiaCampania("2026/2027", d("2026-10-17"));
    expect(g.filas.map((f) => [f.campo, f.lote, s(f.ha), s(f.pct), s(f.costo.ars)])).toEqual([["El Ombú", "1", "100", "50", "100000"]]);
  });
});
