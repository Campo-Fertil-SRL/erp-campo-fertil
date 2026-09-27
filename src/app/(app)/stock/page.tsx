import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos, diasHasta } from "@/lib/formato";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { FormAjuste, FormBaja, FormIngreso, FormTransferencia } from "./Formularios";
import { pedidoPendientePorArticulo } from "@/lib/compras/ordenes";
import { numeroOrden } from "@/lib/compras/calculos";

export const metadata = { title: "Stock" };
const TIPO_ARTICULO: Record<string, string> = { INSUMO_AGRO: "Insumo", REPUESTO: "Repuesto", CUBIERTA: "Cubierta", COMBUSTIBLE: "Combustible", OTRO: "Otro" };
const TIPO: Record<string, string> = { INGRESO: "Ingreso", CONSUMO: "Consumo", DEVOLUCION: "Devolución", AJUSTE: "Ajuste", TRANSFERENCIA: "Transferencia", BAJA: "Baja" };

export default async function Stock({ searchParams }: { searchParams: Promise<{ articulo?: string; tipo?: string }> }) {
  const u = await requerirPermisoPagina("stock.ver");
  const sp = await searchParams;
  const whereMov: Record<string, unknown> = {};
  if (sp.articulo) whereMov.articuloId = Number(sp.articulo);
  if (sp.tipo) whereMov.tipo = sp.tipo;
  const [articulos, depositos, proveedores, saldos, movimientos, vencimientos, pedido, cubiertas] = await Promise.all([
    prisma.articulo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.deposito.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" } }),
    prisma.stockArticulo.findMany({ include: { articulo: true, deposito: true } }),
    prisma.movimientoStock.findMany({ where: whereMov, include: { articulo: true, deposito: true, labor: { include: { tipoLabor: true } }, mantenimiento: { select: { id: true, servicio: true } }, recepcion: { select: { orden: { select: { id: true, numero: true } } } }, proveedor: true, usuario: { select: { nombre: true } } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: 150 }),
    prisma.movimientoStock.findMany({ where: { tipo: "INGRESO", vencimiento: { not: null, lte: new Date(Date.now() + 60 * 86400000) } }, include: { articulo: true }, orderBy: { vencimiento: "asc" }, take: 20 }),
    pedidoPendientePorArticulo(),
    prisma.cubierta.findMany({ where: { estado: "STOCK" }, select: { articuloId: true, medida: true, costoCompra: true } }),
  ]);
  const porArticulo = articulos.map((a) => {
    const s = saldos.filter((x) => x.articuloId === a.id);
    // Las cubiertas se cuentan una por una (en stock, de ese artículo o de su misma medida).
    const cubs = a.tipo === "CUBIERTA" ? cubiertas.filter((c) => c.articuloId === a.id || (!c.articuloId && a.medida && c.medida === a.medida)) : [];
    const cantidad = a.tipo === "CUBIERTA" ? cubs.length : s.reduce((t, x) => t + Number(x.cantidad), 0);
    const valor = a.tipo === "CUBIERTA" ? cubs.reduce((t, c) => t + Number(c.costoCompra), 0) : s.reduce((t, x) => t + Number(x.cantidad) * Number(x.costoPromedio), 0);
    const pedidoA = Number(pedido.get(a.id) ?? 0);
    return { a, s, cantidad, valor, pedido: pedidoA, bajoMinimo: a.stockMinimo !== null && cantidad < Number(a.stockMinimo) };
  });
  const conSaldo = articulos.filter((a) => a.tipo !== "CUBIERTA");
  const o = (valor: number, etiqueta: string) => ({ valor: String(valor), etiqueta });
  const total = porArticulo.reduce((t, x) => t + x.valor, 0);
  return (
    <>
      <Encabezado titulo="Stock" subtitulo={`Valorizado al costo promedio: ${pesos(total)}`}>
        {tienePermiso(u, "articulos.crear") && <Link href="/articulos/nuevo" className="btn-secundario">+ Nuevo artículo</Link>}
        {tienePermiso(u, "compras.crear") && <Link href="/compras/nueva" className="btn-primario">+ Orden de compra</Link>}
      </Encabezado>
      {tienePermiso(u, "stock.crear") && (
        <details className="tarjeta mb-5 p-4">
          <summary className="cursor-pointer text-sm font-semibold">Ingreso directo (compra sin orden de compra)</summary>
          <div className="mt-3"><FormIngreso insumos={conSaldo.map((a) => o(a.id, `${a.nombre} (${a.unidad.toLowerCase()})`))} depositos={depositos.map((d) => o(d.id, d.nombre))} proveedores={proveedores.map((p) => o(p.id, p.razonSocial))} /></div>
          <p className="mt-2 text-xs text-gray-500">Lo habitual es comprar con una <Link href="/compras" className="text-marca-700 hover:underline">orden de compra</Link>: el stock sube solo al registrar la recepción. Usá el ingreso directo para compras de mostrador o stock inicial. Las cubiertas se dan de alta en Cubiertas.</p>
        </details>
      )}
      <section className="tarjeta mb-5 overflow-x-auto">
        {porArticulo.length === 0 ? <Vacio>Todavía no hay artículos cargados.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Artículo</th><th>Tipo</th><th>Por depósito</th><th className="text-right">Total</th><th className="text-right">Pedido</th><th className="text-right">Mínimo</th><th className="text-right">Valorizado</th><th></th></tr></thead>
            <tbody>
              {porArticulo.map(({ a, s, cantidad, valor, pedido: ped, bajoMinimo }) => (
                <tr key={a.id}>
                  <td className="font-medium"><Link className="text-marca-700 hover:underline" href={`/stock?articulo=${a.id}`}>{a.nombre}</Link></td>
                  <td>{TIPO_ARTICULO[a.tipo] ?? a.tipo}{a.categoria && <div className="text-xs text-gray-500">{a.categoria}</div>}</td>
                  <td className="text-xs">{a.tipo === "CUBIERTA" ? <Link className="text-marca-700 hover:underline" href="/flota/cubiertas?estado=STOCK">ver cubiertas en stock</Link> : s.filter((x) => Number(x.cantidad) !== 0).map((x) => `${x.deposito.nombre}: ${num(x.cantidad)}`).join(" · ") || "—"}</td>
                  <td className="text-right">{num(cantidad)} {a.unidad.toLowerCase()}</td>
                  <td className="text-right">{ped > 0 ? <Link className="text-marca-700 hover:underline" href="/compras?estado=PENDIENTES">{num(ped)}</Link> : "—"}</td>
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
          <FormAjuste insumos={conSaldo.map((a) => o(a.id, a.nombre))} depositos={depositos.map((d) => o(d.id, d.nombre))} />
        </section>
      )}
      {tienePermiso(u, "stock.crear") && depositos.length > 1 && (
        <section className="tarjeta mb-5 p-4">
          <h2 className="mb-2 text-sm font-semibold">Transferencia entre depósitos</h2>
          <FormTransferencia articulos={conSaldo.map((a) => o(a.id, `${a.nombre} (${a.unidad.toLowerCase()})`))} depositos={depositos.map((d) => o(d.id, d.nombre))} />
          <p className="mt-2 text-xs text-gray-500">Sale y entra al costo promedio del depósito de origen.</p>
        </section>
      )}
      {tienePermiso(u, "stock.editar") && (
        <section className="tarjeta mb-5 p-4">
          <h2 className="mb-2 text-sm font-semibold">Baja (rotura, vencimiento, pérdida)</h2>
          <FormBaja articulos={conSaldo.map((a) => o(a.id, `${a.nombre} (${a.unidad.toLowerCase()})`))} depositos={depositos.map((d) => o(d.id, d.nombre))} />
        </section>
      )}
      <section className="tarjeta overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
          <h2 className="text-sm font-semibold">Movimientos {sp.articulo ? `de ${articulos.find((a) => a.id === Number(sp.articulo))?.nombre ?? ""}` : "recientes"} {(sp.articulo || sp.tipo) && <Link href="/stock" className="ml-2 text-xs text-marca-700">ver todos</Link>}</h2>
          <form className="flex flex-wrap gap-2">
            {sp.articulo && <input type="hidden" name="articulo" value={sp.articulo} />}
            <select name="tipo" defaultValue={sp.tipo ?? ""} className="input w-auto !py-1 text-sm" aria-label="Tipo de movimiento"><option value="">Todos los tipos</option>{Object.entries(TIPO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <button className="btn-secundario !py-1 text-sm">Filtrar</button>
          </form>
        </div>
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
                  <td className="text-xs">{m.labor ? <Link className="text-marca-700 hover:underline" href={`/labores/${m.labor.id}`}>{m.labor.tipoLabor.nombre} #{m.labor.id}</Link>
                    : m.recepcion ? <Link className="text-marca-700 hover:underline" href={`/compras/${m.recepcion.orden.id}`}>Compra {numeroOrden(m.recepcion.orden.numero)}{m.proveedor ? ` · ${m.proveedor.razonSocial}` : ""}</Link>
                    : m.mantenimiento ? <>Mantenimiento: {m.mantenimiento.servicio}</>
                    : [m.proveedor?.razonSocial, m.comprobante, m.observaciones].filter(Boolean).join(" · ") || "—"}</td>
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
