import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos, diasHasta } from "@/lib/formato";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { FormAjuste, FormIngreso } from "./Formularios";

export const metadata = { title: "Stock" };
const TIPO: Record<string, string> = { INGRESO: "Ingreso", CONSUMO: "Consumo", DEVOLUCION: "Devolución", AJUSTE: "Ajuste", TRANSFERENCIA: "Transferencia", BAJA: "Baja" };

export default async function Stock({ searchParams }: { searchParams: Promise<{ articulo?: string }> }) {
  const u = await requerirPermisoPagina("stock.ver");
  const sp = await searchParams;
  const [articulos, depositos, proveedores, saldos, movimientos, vencimientos] = await Promise.all([
    prisma.articulo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.deposito.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" } }),
    prisma.stockArticulo.findMany({ include: { articulo: true, deposito: true } }),
    prisma.movimientoStock.findMany({ where: sp.articulo ? { articuloId: Number(sp.articulo) } : {}, include: { articulo: true, deposito: true, labor: { include: { tipoLabor: true } }, proveedor: true, usuario: { select: { nombre: true } } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: 150 }),
    prisma.movimientoStock.findMany({ where: { tipo: "INGRESO", vencimiento: { not: null, lte: new Date(Date.now() + 60 * 86400000) } }, include: { articulo: true }, orderBy: { vencimiento: "asc" }, take: 20 }),
  ]);
  const porArticulo = articulos.map((a) => {
    const s = saldos.filter((x) => x.articuloId === a.id);
    const cantidad = s.reduce((t, x) => t + Number(x.cantidad), 0);
    const valor = s.reduce((t, x) => t + Number(x.cantidad) * Number(x.costoPromedio), 0);
    return { a, s, cantidad, valor, bajoMinimo: a.stockMinimo !== null && cantidad < Number(a.stockMinimo) };
  });
  const o = (valor: number, etiqueta: string) => ({ valor: String(valor), etiqueta });
  const total = porArticulo.reduce((t, x) => t + x.valor, 0);
  return (
    <>
      <Encabezado titulo="Stock" subtitulo={`Valorizado al costo promedio: ${pesos(total)}`}>
        {tienePermiso(u, "insumos.crear") && <Link href="/insumos/nuevo" className="btn-secundario">+ Nuevo insumo</Link>}
      </Encabezado>
      {tienePermiso(u, "stock.crear") && (
        <section className="tarjeta mb-5 p-4">
          <h2 className="mb-2 text-sm font-semibold">Ingreso de mercadería</h2>
          <FormIngreso insumos={articulos.map((a) => o(a.id, `${a.nombre} (${a.unidad.toLowerCase()})`))} depositos={depositos.map((d) => o(d.id, d.nombre))} proveedores={proveedores.map((p) => o(p.id, p.razonSocial))} />
          <p className="mt-2 text-xs text-gray-500">En la Etapa 6 los ingresos se generarán solos al recibir una orden de compra; mientras tanto se cargan acá.</p>
        </section>
      )}
      <section className="tarjeta mb-5 overflow-x-auto">
        {porArticulo.length === 0 ? <Vacio>Todavía no hay insumos cargados.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Artículo</th><th>Categoría</th><th>Por depósito</th><th className="text-right">Total</th><th className="text-right">Mínimo</th><th className="text-right">Valorizado</th><th></th></tr></thead>
            <tbody>
              {porArticulo.map(({ a, s, cantidad, valor, bajoMinimo }) => (
                <tr key={a.id}>
                  <td className="font-medium"><Link className="text-marca-700 hover:underline" href={`/stock?articulo=${a.id}`}>{a.nombre}</Link></td>
                  <td>{a.categoria ?? "—"}</td>
                  <td className="text-xs">{s.filter((x) => Number(x.cantidad) !== 0).map((x) => `${x.deposito.nombre}: ${num(x.cantidad)}`).join(" · ") || "—"}</td>
                  <td className="text-right">{num(cantidad)} {a.unidad.toLowerCase()}</td>
                  <td className="text-right">{num(a.stockMinimo)}</td>
                  <td className="text-right">{pesos(valor)}</td>
                  <td>{bajoMinimo && <Insignia color="orange">Bajo mínimo</Insignia>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {vencimientos.length > 0 && (
        <section className="tarjeta mb-5 p-4 text-sm">
          <h2 className="mb-2 font-semibold">Vencimientos próximos (60 días)</h2>
          <ul className="space-y-1">{vencimientos.map((m) => { const dd = diasHasta(m.vencimiento); return <li key={m.id}><Insignia color={dd! < 0 ? "red" : dd! <= 15 ? "orange" : "amber"}>{dd! < 0 ? "Vencido" : `${dd} d`}</Insignia> {m.articulo.nombre} · lote {m.loteProveedor ?? "—"} · vence {fecha(m.vencimiento)}</li>; })}</ul>
        </section>
      )}
      {tienePermiso(u, "stock.editar") && (
        <section className="tarjeta mb-5 p-4">
          <h2 className="mb-2 text-sm font-semibold">Ajuste por conteo físico</h2>
          <FormAjuste insumos={articulos.map((a) => o(a.id, a.nombre))} depositos={depositos.map((d) => o(d.id, d.nombre))} />
        </section>
      )}
      <section className="tarjeta overflow-x-auto">
        <h2 className="px-4 pt-4 text-sm font-semibold">Movimientos {sp.articulo ? `de ${articulos.find((a) => a.id === Number(sp.articulo))?.nombre ?? ""}` : "recientes"} {sp.articulo && <Link href="/stock" className="ml-2 text-xs text-marca-700">ver todos</Link>}</h2>
        {movimientos.length === 0 ? <Vacio>Sin movimientos.</Vacio> : (
          <table className="tabla mt-2">
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Artículo</th><th>Depósito</th><th className="text-right">Cantidad</th><th className="text-right">Costo unit.</th><th className="text-right">Total</th><th>Origen</th><th>Usuario</th></tr></thead>
            <tbody>
              {movimientos.map((m) => (
                <tr key={m.id}>
                  <td className="whitespace-nowrap">{fecha(m.fecha)}</td>
                  <td>{TIPO[m.tipo] ?? m.tipo}</td>
                  <td>{m.articulo.nombre}</td><td>{m.deposito.nombre}</td>
                  <td className={`text-right ${Number(m.cantidad) < 0 ? "text-red-700" : "text-green-700"}`}>{Number(m.cantidad) > 0 ? "+" : ""}{num(m.cantidad)}</td>
                  <td className="text-right">{pesos(m.costoUnitario)}</td><td className="text-right">{pesos(m.costoTotal)}</td>
                  <td className="text-xs">{m.labor ? <Link className="text-marca-700 hover:underline" href={`/labores/${m.labor.id}`}>{m.labor.tipoLabor.nombre} #{m.labor.id}</Link> : m.proveedor?.razonSocial ?? m.comprobante ?? m.observaciones ?? "—"}</td>
                  <td className="text-xs">{m.usuario?.nombre ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
