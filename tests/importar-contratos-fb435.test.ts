// FB-435: importación masiva de contratos de venta desde la planilla de comercialización.
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { guardarContratoCereal } from "@/lib/planta/contratos";
import { confirmarImportacionContratos, leerPlanillaContratos, prepararImportacionContratos } from "@/lib/planta/importarContratos";
import { limpiar, adminId } from "./helpers";

let actor = 0;
const c = {} as Record<string, number>;
beforeEach(async () => {
  await limpiar();
  actor = await adminId();
  c.trigo = (await prisma.productoCarga.upsert({ where: { nombre: "Trigo" }, update: { esCereal: true }, create: { nombre: "Trigo", esCereal: true } })).id;
  c.cargill = (await prisma.cliente.create({ data: { razonSocial: "Cargill S.A.C.I." } })).id;
});

const D = (t: string) => new Date(`${t}T00:00:00Z`);
const CAB = ["Inicio Entrega", "Fecha Fin Entrega", "Nro. Negocio", "Contrato Corr.", "Fec. Origen", "Fecha Vencimiento", "Comprador", "Oper.", "Venc Credito", "TT. Pact.", "TT. Pact.Fin.", "TT. Apli", "TT. Pend.Apli", "TT. Fijadas", "TT. Pend.Fijar", "Pend.Ent.", "TT. Liq.Par.", "TT. Liq.Fin.", "Total Liq.", "Pend.Liquidar", "Precio", "Moneda", "Corredor", "Observaciones", "Precio", "Monto", "TN"];
const fila = (x: { desde: string; hasta: string; negocio: string; nro: string | number; fecha: string; comprador: string; tt: number; fijadas?: number; precio?: number | string; moneda?: string; corredor?: string; obs?: string }) => {
  const r: (string | number | Date | null)[] = Array(27).fill(null);
  Object.assign(r, { 0: D(x.desde), 1: D(x.hasta), 2: x.negocio, 3: x.nro, 4: D(x.fecha), 6: x.comprador, 7: "AFL", 9: x.tt, 10: x.tt, 13: x.fijadas ?? null, 20: x.precio ?? null, 21: x.moneda ?? null, 22: x.corredor ?? null, 23: x.obs ?? null });
  return r;
};
const planilla = () => [
  { sheet: "Trigo", data: [
    ["Contratos de venta"], CAB,
    fila({ desde: "2026-11-01", hasta: "2026-12-31", negocio: "VC10-27-1223", nro: 901494209, fecha: "2026-03-18", comprador: "CARGIL", tt: -1886.793, fijadas: -1886.793, precio: 229.5, moneda: "USD225/230", corredor: "CARGILL", obs: "ADELANTO FINANCIERO" }),
    fila({ desde: "2026-12-01", hasta: "2026-12-31", negocio: "VC10-27-1282", nro: 643560, fecha: "2026-06-04", comprador: "COMMODITIES", tt: -800, fijadas: -800, moneda: "USD220" }),
    fila({ desde: "2026-11-01", hasta: "2026-12-31", negocio: "VC10-27-1245", nro: "901496782A", fecha: "2026-03-18", comprador: "cargill", tt: -664.452, fijadas: -300, moneda: "USD 225/230" }),
    fila({ desde: "2026-11-04", hasta: "2026-11-04", negocio: "C80-27-AFL-1504", nro: "XX", fecha: "2026-11-04", comprador: "Campo Fertil", tt: 277.656 }),
    [null, null, null, null, "Comprador", "T.Pactadas"],
    [null, null, null, null, "CARGIL", -2551.245],
  ] },
  { sheet: "Hoja1", data: [[null, "Ingreso y Egreso de $"], [null, "FECHA DE COBRO"]] },
];

describe("FB-435: importar contratos de venta", () => {
  it("lee las hojas con contratos hasta el resumen, y revisa: positivos, fijaciones y ya cargados", async () => {
    await guardarContratoCereal({ numero: "0901-494209", fecha: "2026-03-18", compradorId: String(c.cargill), productoId: String(c.trigo), toneladas: "100", aFijar: "SI" }, null, actor);
    const { filas, leidas, ignoradas } = leerPlanillaContratos(planilla());
    expect(leidas).toEqual(["Trigo"]); expect(ignoradas).toEqual(["Hoja1"]);
    expect(filas).toHaveLength(4);
    const p = await prepararImportacionContratos(filas);
    expect(p.filas[0].yaCargado).toBe("ya cargado"); // mismo N° (sin guiones ni ceros adelante)
    expect(p.filas[1].avisos[0]).toMatch(/Fija 800 t a USD 220/); // el precio escrito en «Moneda»
    expect(p.filas[2].avisos[0]).toMatch(/varios precios/);
    expect(p.filas[3].errores[0]).toMatch(/positivo/);
    expect(p.reconocer.cereales).toEqual([expect.objectContaining({ clave: "Trigo", sugerido: String(c.trigo) })]);
    // «CARGIL» y «cargill» son el mismo nombre, y se sugiere el cliente aunque tenga la sociedad
    const cargill = p.reconocer.compradores.find((x) => x.clave === "cargil");
    expect(cargill).toMatchObject({ filas: 1, sugerido: String(c.cargill) });
  });

  it("registra los contratos a fijar con su fijación, crea el comprador nuevo y no duplica al volver a importar", async () => {
    const { filas } = leerPlanillaContratos(planilla());
    const mapas = { cereales: { Trigo: String(c.trigo) }, compradores: { cargil: String(c.cargill), comodities: "nuevo" } };
    const r = await confirmarImportacionContratos(filas, { ...mapas, compradores: { ...mapas.compradores } }, [], actor);
    expect(r).toMatchObject({ hechas: 3, errores: [] });
    const cs = await prisma.contratoCereal.findMany({ include: { fijaciones: true, comprador: true }, orderBy: { id: "asc" } });
    expect(cs.map((x) => [x.numero, Number(x.toneladas), x.comprador.razonSocial])).toEqual([
      ["901494209", 1886.793, "Cargill S.A.C.I."], ["643560", 800, "COMMODITIES"], ["901496782A", 664.452, "Cargill S.A.C.I."],
    ]);
    expect(cs[0]).toMatchObject({ precioFijo: false, corredor: "CARGILL", entregaDesde: D("2026-11-01"), entregaHasta: D("2026-12-31"), fecha: D("2026-03-18") });
    expect(cs[0].observaciones).toBe("ADELANTO FINANCIERO · Negocio VC10-27-1223 · Operación AFL · Precio en planilla: USD225/230");
    expect(cs[0].fijaciones.map((f) => [Number(f.toneladas), Number(f.precio), f.moneda])).toEqual([[1886.793, 229.5, "USD"]]);
    expect(cs[1].fijaciones.map((f) => [Number(f.toneladas), Number(f.precio)])).toEqual([[800, 220]]);
    expect(cs[2].fijaciones).toHaveLength(0); // varios precios: a mano
    // Otra vez la misma planilla: todo ya cargado
    const r2 = await confirmarImportacionContratos(filas, { ...mapas, compradores: { ...mapas.compradores, comodities: String(cs[1].compradorId) } }, [], actor);
    expect(r2.hechas).toBe(0);
    expect(await prisma.contratoCereal.count()).toBe(3);
  });

  it("saltea los renglones que se destildan", async () => {
    const { filas } = leerPlanillaContratos(planilla());
    const r = await confirmarImportacionContratos(filas, { cereales: { Trigo: String(c.trigo) }, compradores: { cargil: String(c.cargill), comodities: String(c.cargill) } }, [filas[1].n], actor);
    expect(r.hechas).toBe(2);
    expect((await prisma.contratoCereal.findMany()).map((x) => x.numero).sort()).toEqual(["901494209", "901496782A"]);
  });
});
