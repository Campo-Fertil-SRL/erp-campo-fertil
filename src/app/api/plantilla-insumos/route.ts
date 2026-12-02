// FB-308: planilla de insumos para completar e importar: los insumos cargados (con su stock y precios) y una columna
// por depósito.
import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { crearXlsx, type ValorCelda } from "@/lib/xlsx";
import { CATEGORIAS_INSUMO, UNIDADES_INSUMO } from "@/lib/agro/insumosTipos";

export async function GET() {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "insumos.ver")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const [deps, arts] = await Promise.all([
    prisma.deposito.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.articulo.findMany({ where: { tipo: "INSUMO_AGRO", activo: true }, include: { stock: true }, orderBy: [{ categoria: "asc" }, { nombre: "asc" }] }),
  ]);
  const n = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? "" : Number(v.toString()));
  const filas: ValorCelda[][] = [
    ["Código", "Producto *", "Grupo *", "Unidad", "Precio de costo", "Precio de venta", "Moneda", ...deps.map((d) => d.nombre)],
    ...arts.map((a) => [a.codigo ?? "", a.nombre, a.categoria ? CATEGORIAS_INSUMO[a.categoria] ?? a.categoria : "", UNIDADES_INSUMO[a.unidad] ?? a.unidad, n(a.precioCosto), n(a.precioVenta), a.monedaPrecio === "USD" ? "USD" : "Pesos",
      ...deps.map((d) => { const s = a.stock.find((x) => x.depositoId === d.id); return s && Number(s.cantidad) !== 0 ? n(s.cantidad) : ""; })]),
  ];
  const xlsx = crearXlsx([{ nombre: "Insumos", filas, titulos: true, anchos: [10, 42, 16, 10, 14, 14, 9, ...deps.map((d) => Math.max(12, d.nombre.length + 2))],
    listas: [{ columna: 2, opciones: Object.values(CATEGORIAS_INSUMO) }, { columna: 3, opciones: Object.values(UNIDADES_INSUMO) }, { columna: 6, opciones: ["Pesos", "USD"] }] }]);
  return new NextResponse(new Uint8Array(xlsx), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="planilla-insumos-${new Date().toISOString().slice(0, 10)}.xlsx"` } });
}
