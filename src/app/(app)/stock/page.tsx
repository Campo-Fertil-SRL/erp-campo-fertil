import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos, diasHasta } from "@/lib/formato";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { FormAjuste, FormBaja, FormEntrega, FormIngreso, FormTransferencia } from "./Formularios";
import { pedidoPendientePorArticulo } from "@/lib/compras/ordenes";
import { lotesPorArticulo } from "@/lib/agro/stock";
import { numeroOrden } from "@/lib/compras/calculos";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Stock" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "articulo", titulo: "Artículo", fija: true }, { clave: "tipo", titulo: "Tipo" }, { clave: "categoria", titulo: "Categoría", oculta: true }, { clave: "depositos", titulo: "Por depósito" }, { clave: "lotes", titulo: "Lotes" },
  { clave: "cantidad", titulo: "Total", numerica: true }, { clave: "unidad", titulo: "Unidad", oculta: true }, { clave: "pedido", titulo: "Pedido", numerica: true },
  { clave: "minimo", titulo: "Mínimo", numerica: true }, { clave: "costo", titulo: "Costo promedio", numerica: true, oculta: true }, { clave: "valor", titulo: "Valorizado", numerica: true },
  { clave: "alerta", titulo: "Alerta" },
];
const TIPO_ARTICULO: Record<string, string> = { INSUMO_AGRO: "Insumo", REPUESTO: "Repuesto", CUBIERTA: "Cubierta", COMBUSTIBLE: "Combustible", OTRO: "Otro" };
const TIPO: Record<string, string> = { INGRESO: "Ingreso", CONSUMO: "Consumo", DEVOLUCION: "Devolución", AJUSTE: "Ajuste", TRANSFERENCIA: "Transferencia", BAJA: "Baja", ENTREGA: "Entrega a tercero" };

export default async function Stock({ searchParams }: { searchParams: Promise<{ articulo?: string; tipo?: string; vista?: string; deposito?: string; q?: string; todos?: string }> }) {
  const u = await requerirPermisoPagina("stock.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const fl = await prepararFiltros(u.id, "stock", await searchParams, { tipo: ["tipo"] });
  const sp = fl.sp;
  const vistas = await vistasPantalla(u, "stock", sp, "/stock");
  const whereMov: Record<string, unknown> = {};
  if (sp.articulo) whereMov.articuloId = Number(sp.articulo);
  if (sp.tipo) whereMov.tipo = sp.tipo;
  const [articulos, depositos, proveedores, saldos, movimientos, vencimientos, pedido, cubiertas] = await Promise.all([
    prisma.articulo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.deposito.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" } }),
    prisma.stockArticulo.findMany({ include: { articulo: true, deposito: true } }),
    prisma.movimientoStock.findMany({ where: whereMov, include: { articulo: true, deposito: true, labor: { include: { tipoLabor: true } }, mantenimiento: { select: { id: true, servicio: true } }, recepcion: { select: { orden: { select: { id: true, numero: true } } } }, proveedor: true, usuario: { select: { nombre: true } } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: 150 }),
    // FB-320: lo que queda de cada lote que vence en los próximos 60 días (o ya venció)
    prisma.stockLote.findMany({ where: { cantidad: { gt: 0 }, vencimiento: { not: null, lte: new Date(Date.now() + 60 * 86400000) } }, include: { articulo: true, deposito: true }, orderBy: { vencimiento: "asc" }, take: 30 }),
    pedidoPendientePorArticulo(),
    prisma.cubierta.findMany({ where: { estado: "STOCK" }, select: { articuloId: true, medida: true, costoCompra: true } }),
  ]);
  const lotes = await lotesPorArticulo();
  // FB-334: a quién se entrega: clientes y proveedores cargados (o se escribe otro)
  const terceros = tienePermiso(u, "stock.crear") ? [...new Set([...(await prisma.cliente.findMany({ where: { activo: true }, select: { razonSocial: true } })).map((c) => c.razonSocial), ...proveedores.map((p) => p.razonSocial)])].sort((a, b) => a.localeCompare(b)) : [];
  // FB-331: filtros del listado por depósito y por producto (nombre o código)
  const raw = await searchParams;
  const depFiltro = Number(raw.deposito) || null;
  const sinTilde = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const q = sinTilde((raw.q ?? "").trim());
  const porArticulo = articulos.filter((a) => !q || sinTilde(a.nombre).includes(q) || sinTilde(a.codigo ?? "").includes(q)).map((a) => {
    const s = saldos.filter((x) => x.articuloId === a.id && (!depFiltro || x.depositoId === depFiltro));
    // Las cubiertas se cuentan una por una (en stock, de ese artículo o de su misma medida).
    const cubs = a.tipo === "CUBIERTA" ? cubiertas.filter((c) => c.articuloId === a.id || (!c.articuloId && a.medida && c.medida === a.medida)) : [];
    const cantidad = a.tipo === "CUBIERTA" ? cubs.length : s.reduce((t, x) => t + Number(x.cantidad), 0);
    const valor = a.tipo === "CUBIERTA" ? cubs.reduce((t, c) => t + Number(c.costoCompra), 0) : s.reduce((t, x) => t + Number(x.cantidad) * Number(x.costoPromedio), 0);
    const pedidoA = Number(pedido.get(a.id) ?? 0);
    return { a, s, cantidad, valor, pedido: pedidoA, bajoMinimo: a.stockMinimo !== null && cantidad < Number(a.stockMinimo) };
  });
  // FB-333: por defecto, solo los artículos con stock (o con algo pedido); «Ver también sin stock» muestra todos
  const verTodos = raw.todos === "1";
  const filasStock = porArticulo.filter((x) => (verTodos && !depFiltro) || x.cantidad !== 0 || (!depFiltro && x.pedido > 0));
  const sinStock = porArticulo.length - filasStock.length;
  const conSaldo = articulos.filter((a) => a.tipo !== "CUBIERTA");
  const o = (valor: number, etiqueta: string) => ({ valor: String(valor), etiqueta });
  const total = filasStock.reduce((t, x) => t + x.valor, 0);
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
      {/* FB-331: filtrar por depósito y por producto */}
      <form className="mb-3 flex flex-wrap items-center gap-2">
        {sp.vista && <input type="hidden" name="vista" value={sp.vista} />}
        <input name="q" defaultValue={raw.q ?? ""} placeholder="Producto (nombre o código)" className="input w-64" />
        <select name="deposito" defaultValue={raw.deposito ?? ""} className="input w-auto" aria-label="Depósito"><option value="">Todos los depósitos</option>{depositos.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}</select>
        <button className="btn-secundario">Filtrar</button>
        <label className="flex items-center gap-1 text-sm text-gray-700"><input type="checkbox" name="todos" value="1" defaultChecked={verTodos} /> Ver también sin stock</label>
        {(raw.q || raw.deposito || verTodos) && <Link href="/stock" className="btn-secundario">Quitar filtros</Link>}
        {!verTodos && sinStock > 0 && <span className="text-xs text-gray-500">{sinStock} artículo(s) sin stock ocultos</span>}
        {depFiltro && <span className="text-xs text-gray-500">Solo lo que hay en {depositos.find((d) => d.id === depFiltro)?.nombre ?? "ese depósito"}</span>}
      </form>
      <div className="mb-5">
        <TablaVistas
          datos={vistas}
          columnas={COLUMNAS}
          vacio={<Vacio>Todavía no hay artículos cargados.</Vacio>}
          filas={filasStock.map(({ a, s, cantidad, valor, pedido: ped, bajoMinimo }) => ({
            id: a.id,
            celdas: {
              articulo: cel(<Link className="font-medium text-marca-700 hover:underline" href={`/stock?articulo=${a.id}`}>{a.nombre}</Link>, a.nombre),
              tipo: cel(<>{TIPO_ARTICULO[a.tipo] ?? a.tipo}{a.categoria && <div className="text-xs text-gray-500">{a.categoria}</div>}</>, TIPO_ARTICULO[a.tipo] ?? a.tipo),
              categoria: cel(a.categoria ?? "—", a.categoria),
              depositos: cel(<span className="text-xs">{a.tipo === "CUBIERTA" ? <Link className="text-marca-700 hover:underline" href="/flota/cubiertas?estado=STOCK">ver cubiertas en stock</Link> : s.some((x) => Number(x.cantidad) !== 0) ? s.filter((x) => Number(x.cantidad) !== 0).map((x) => <div key={x.depositoId}>{x.deposito.nombre}: {num(x.cantidad)}</div>) : "—"}</span>, null),
              // FB-331: lotes de cada depósito con su cantidad y vencimiento
              lotes: cel(<span className="text-xs">{(() => {
                const filas = s.flatMap((x) => (lotes[`${a.id}-${x.depositoId}`] ?? []).map((l) => ({ ...l, dep: x.deposito.nombre })));
                if (!filas.some((l) => l.lote)) return filas.length ? <span className="text-gray-500">Sin lote</span> : "—";
                const varios = new Set(filas.map((l) => l.dep)).size > 1;
                return filas.map((l, k) => <div key={k}>{l.lote ? <b className="font-medium">{l.lote}</b> : <span className="text-gray-500">Sin lote</span>}: {num(l.cantidad)}{l.vencimiento && <span className="text-gray-500"> · vence {l.vencimiento.split("-").reverse().join("/")}</span>}{varios && <span className="text-gray-500"> ({l.dep})</span>}</div>);
              })()}</span>, null),
              cantidad: cel(`${num(cantidad)} ${a.unidad.toLowerCase()}`, cantidad),
              unidad: cel(a.unidad.toLowerCase()),
              pedido: cel(ped > 0 ? <Link className="text-marca-700 hover:underline" href="/compras?estado=PENDIENTES">{num(ped)}</Link> : "—", ped),
              minimo: cel(num(a.stockMinimo), a.stockMinimo),
              costo: cel(cantidad ? pesos(valor / cantidad) : "—", cantidad ? valor / cantidad : null),
              valor: cel(pesos(valor), valor),
              alerta: cel(bajoMinimo ? <Insignia color="orange">Bajo mínimo</Insignia> : "", bajoMinimo ? 0 : 1),
            },
          }))}
        />
      </div>
      {vencimientos.length > 0 && (
        <section className="tarjeta mb-5 p-4 text-sm">
          <h2 className="mb-2 font-semibold">Vencimientos próximos (60 días)</h2>
          <ul className="space-y-1">{vencimientos.map((m) => { const dd = diasHasta(m.vencimiento); return <li key={m.id}><Insignia color={dd! < 0 ? "red" : dd! <= 15 ? "orange" : "amber"}>{dd! < 0 ? "Vencido" : `${dd} d`}</Insignia> {m.articulo.nombre} · {m.lote ? `lote ${m.lote}` : "sin lote"} · {m.deposito.nombre}: quedan {num(m.cantidad)} {m.articulo.unidad.toLowerCase()} · vence {fecha(m.vencimiento)}</li>; })}</ul>
        </section>
      )}
      {tienePermiso(u, "stock.editar") && (
        <section className="tarjeta mb-5 p-4">
          <h2 className="mb-2 text-sm font-semibold">Ajuste por conteo físico</h2>
          <FormAjuste insumos={conSaldo.map((a) => o(a.id, a.nombre))} depositos={depositos.map((d) => o(d.id, d.nombre))} lotes={lotes} />
        </section>
      )}
      {tienePermiso(u, "stock.crear") && depositos.length > 1 && (
        <section className="tarjeta mb-5 p-4">
          <h2 className="mb-2 text-sm font-semibold">Transferencia entre depósitos</h2>
          <FormTransferencia articulos={conSaldo.map((a) => o(a.id, `${a.nombre} (${a.unidad.toLowerCase()})`))} depositos={depositos.map((d) => o(d.id, d.nombre))} lotes={lotes} />
          <p className="mt-2 text-xs text-gray-500">Sale y entra al costo promedio del depósito de origen.</p>
        </section>
      )}
      {tienePermiso(u, "stock.editar") && (
        <section className="tarjeta mb-5 p-4">
          <h2 className="mb-2 text-sm font-semibold">Baja (rotura, vencimiento, pérdida)</h2>
          <FormBaja articulos={conSaldo.map((a) => o(a.id, `${a.nombre} (${a.unidad.toLowerCase()})`))} depositos={depositos.map((d) => o(d.id, d.nombre))} lotes={lotes} />
        </section>
      )}
      {tienePermiso(u, "stock.crear") && (
        <section className="tarjeta mb-5 p-4">
          <h2 className="mb-2 text-sm font-semibold">Entrega a un tercero (venta, préstamo, entrega a un productor…)</h2>
          <FormEntrega articulos={conSaldo.map((a) => o(a.id, `${a.nombre} (${a.unidad.toLowerCase()})`))} depositos={depositos.map((d) => o(d.id, d.nombre))} lotes={lotes} terceros={terceros} />
          <p className="mt-2 text-xs text-gray-500">Sale del stock al costo promedio del depósito. En los movimientos queda como «Entrega a tercero» con a quién y el remito.</p>
        </section>
      )}
      <section className="tarjeta overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
          <h2 className="text-sm font-semibold">Movimientos {sp.articulo ? `de ${articulos.find((a) => a.id === Number(sp.articulo))?.nombre ?? ""}` : "recientes"} {(sp.articulo || sp.tipo) && <Link href="/stock" className="ml-2 text-xs text-marca-700">ver todos</Link>}</h2>
          <BarraFiltros pantalla="stock" elegidos={fl.elegidos} porDefecto={fl.porDefecto} className=""
            ocultos={<>{sp.articulo && <input type="hidden" name="articulo" value={sp.articulo} />}{sp.vista && <input type="hidden" name="vista" value={sp.vista} />}</>}
            filtros={[
              { clave: "tipo", etiqueta: "Tipo", nodo: <><select name="tipo" defaultValue={sp.tipo ?? ""} className="input w-auto !py-1 text-sm" aria-label="Tipo de movimiento"><option value="">Todos los tipos</option>{Object.entries(TIPO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></> },
            ]} />
        </div>
        {movimientos.length === 0 ? <Vacio>Sin movimientos.</Vacio> : (
          <table className="tabla mt-2">
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Artículo</th><th>Depósito</th><th>Lote</th><th className="text-right">Cantidad</th><th className="text-right">Costo unit.</th><th className="text-right">Total</th><th>Origen</th><th>Usuario</th></tr></thead>
            <tbody>
              {movimientos.map((m) => (
                <tr key={m.id}>
                  <td className="whitespace-nowrap">{fecha(m.fecha)}</td>
                  <td>{TIPO[m.tipo] ?? m.tipo}</td>
                  <td>{m.articulo.nombre}</td><td>{m.deposito.nombre}</td><td className="whitespace-nowrap text-xs">{m.loteProveedor ?? "—"}{m.vencimiento && <div className="text-gray-500">vence {fecha(m.vencimiento)}</div>}</td>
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
