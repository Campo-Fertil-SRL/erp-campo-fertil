import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { lotesPorArticulo } from "@/lib/agro/stock";
import { FormMovimientos, type TipoMov } from "./FormMovimientos";
import { Vacio } from "@/components/ui";
import { TablaMovimientosStock, TIPO_MOV_STOCK, INCLUIR_MOV_STOCK } from "../TablaMovimientos";
import type { Prisma } from "@/generated/prisma/client";
import { ciclosDisponibles } from "@/lib/agro/arrendamiento";
import { cicloActual } from "@/lib/agro/importarCampos";

export const metadata = { title: "Movimientos de stock" };

const TIPOS: { k: TipoMov; titulo: string; ayuda: string; permiso: string }[] = [
  { k: "ajuste", titulo: "Ajuste por conteo", ayuda: "Lo que se contó de cada producto (y lote): el sistema registra la diferencia contra lo que había.", permiso: "stock.editar" },
  { k: "transferencia", titulo: "Transferencia entre depósitos", ayuda: "Sale de un depósito y entra al otro al costo promedio del depósito de origen.", permiso: "stock.crear" },
  { k: "baja", titulo: "Baja", ayuda: "Rotura, vencimiento o pérdida: sale del stock al costo promedio.", permiso: "stock.editar" },
  { k: "entrega", titulo: "Entrega a terceros", ayuda: "Venta, canje o pesificación: sale del stock al costo promedio; en los movimientos queda «Entrega a tercero» con el tipo, a quién y el remito interno.", permiso: "stock.crear" },
  { k: "interno", titulo: "Movimiento interno", ayuda: "Lo que se consume para la campaña pero no se puede imputar a un campo en especial: sale del stock al costo promedio y ese costo entra a la campaña como gasto, repartido por hectáreas entre todas sus siembras.", permiso: "stock.crear" },
];

/** FB-356: los movimientos manuales del stock (ajuste, transferencia, baja y entrega), de varios productos a la vez. */
export default async function MovimientosStock({ searchParams }: { searchParams: Promise<{ tipo?: string; desde?: string; hasta?: string; articulo?: string; deposito?: string; mov?: string; tercero?: string }> }) {
  const u = await requerirPermisoPagina(["stock.crear", "stock.editar"]);
  const sp = await searchParams;
  const disponibles = TIPOS.filter((t) => tienePermiso(u, t.permiso));
  const [articulos, depositos, saldos, clientes, proveedores] = await Promise.all([
    prisma.articulo.findMany({ where: { activo: true, tipo: { not: "CUBIERTA" } }, orderBy: { nombre: "asc" } }),
    prisma.deposito.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.stockArticulo.findMany({ select: { articuloId: true, depositoId: true, cantidad: true } }),
    prisma.cliente.findMany({ where: { activo: true }, select: { razonSocial: true } }),
    prisma.proveedor.findMany({ where: { activo: true }, select: { razonSocial: true } }),
  ]);
  // FB-370: los movimientos registrados, con filtros (fechas, producto, cliente / tercero, depósito y tipo)
  const fechaOk = (t?: string) => (t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? new Date(`${t}T00:00:00Z`) : undefined);
  const desde = fechaOk(sp.desde), hasta = fechaOk(sp.hasta), tercero = sp.tercero?.trim();
  const where: Prisma.MovimientoStockWhereInput = {
    ...(desde || hasta ? { fecha: { ...(desde ? { gte: desde } : {}), ...(hasta ? { lte: hasta } : {}) } } : {}),
    ...(Number(sp.articulo) ? { articuloId: Number(sp.articulo) } : {}),
    ...(Number(sp.deposito) ? { depositoId: Number(sp.deposito) } : {}),
    ...(sp.mov && TIPO_MOV_STOCK[sp.mov] ? { tipo: sp.mov } : {}),
    ...(tercero ? { OR: [{ observaciones: { contains: tercero, mode: "insensitive" } }, { proveedor: { razonSocial: { contains: tercero, mode: "insensitive" } } }, { comprobante: { contains: tercero, mode: "insensitive" } }, { remitoInterno: { contains: tercero } }] } : {}),
  };
  const TOPE = 1000;
  const [movs, cantidad] = await Promise.all([
    prisma.movimientoStock.findMany({ where, include: INCLUIR_MOV_STOCK, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: TOPE }),
    prisma.movimientoStock.count({ where }),
  ]);
  const filtrando = !!(desde || hasta || Number(sp.articulo) || Number(sp.deposito) || sp.mov || tercero);
  const actual = disponibles.find((t) => t.k === sp.tipo && !(t.k === "transferencia" && depositos.length < 2)) ?? null;
  const terceros = [...new Set([...clientes, ...proveedores].map((x) => x.razonSocial))].sort((a, b) => a.localeCompare(b));
  return (
    <>
      <Encabezado titulo="Movimientos de stock" subtitulo="Ajustes, transferencias, bajas, entregas a terceros y movimientos internos, de uno o varios productos a la vez" volver="/stock" />
      <div className="mb-5 flex flex-wrap gap-2">
        {disponibles.map((t) => (
          <Link key={t.k} href={`/stock/movimientos?tipo=${t.k}`} className={actual?.k === t.k ? "btn-primario" : "btn-secundario"} aria-current={actual?.k === t.k ? "page" : undefined}>{t.titulo}</Link>
        ))}
      </div>
      {!actual ? <p className="tarjeta p-4 text-sm text-gray-600">Elegí qué movimiento querés registrar.{depositos.length < 2 ? " (La transferencia necesita al menos dos depósitos.)" : ""}</p> : (
        <section className="tarjeta p-4">
          <h2 className="mb-1 font-semibold">{actual.titulo}</h2>
          <p className="mb-4 text-xs text-gray-500">{actual.ayuda}</p>
          <FormMovimientos key={actual.k} tipo={actual.k}
            articulos={articulos.map((a) => ({ valor: String(a.id), etiqueta: `${a.nombre} (${a.unidad.toLowerCase()})` }))}
            depositos={depositos.map((d) => ({ valor: String(d.id), etiqueta: d.nombre }))}
            lotes={await lotesPorArticulo()} terceros={terceros}
            ciclos={actual.k === "interno" ? [...new Set([cicloActual(), ...(await ciclosDisponibles())])].sort().reverse() : []} cicloInicial={cicloActual()}
            stock={Object.fromEntries(saldos.map((s) => [`${s.articuloId}-${s.depositoId}`, s.cantidad.toString()]))}
            remitos={Object.fromEntries(depositos.filter((d) => d.remitoPtoVenta !== null && d.remitoProximo !== null).map((d) => [String(d.id), `${d.remitoPtoVenta}-${d.remitoProximo}`]))} />
        </section>
      )}
      <section className="tarjeta mt-5 overflow-x-auto">
        <div className="px-4 pt-4">
          <h2 className="text-sm font-semibold">Movimientos registrados <span className="font-normal text-gray-500">({cantidad}{cantidad > TOPE ? `; se muestran los últimos ${TOPE}` : ""})</span></h2>
          <form className="mt-2 flex flex-wrap items-end gap-2 text-sm">
            {actual && <input type="hidden" name="tipo" value={actual.k} />}
            <label className="block"><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={sp.desde ?? ""} className="input" /></label>
            <label className="block"><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={sp.hasta ?? ""} className="input" /></label>
            <label className="block"><span className="etiqueta">Producto</span><select name="articulo" defaultValue={sp.articulo ?? ""} className="input max-w-xs"><option value="">Todos</option>{articulos.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}</select></label>
            <label className="block"><span className="etiqueta">Cliente / tercero</span><input name="tercero" defaultValue={tercero ?? ""} list="terceros-mov" className="input" placeholder="Nombre o N° de remito" /></label>
            <datalist id="terceros-mov">{terceros.map((t) => <option key={t} value={t} />)}</datalist>
            <label className="block"><span className="etiqueta">Depósito</span><select name="deposito" defaultValue={sp.deposito ?? ""} className="input"><option value="">Todos</option>{depositos.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}</select></label>
            <label className="block"><span className="etiqueta">Movimiento</span><select name="mov" defaultValue={sp.mov ?? ""} className="input"><option value="">Todos</option>{Object.entries(TIPO_MOV_STOCK).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <button className="btn-secundario">Filtrar</button>
            {filtrando && <Link href={`/stock/movimientos${actual ? `?tipo=${actual.k}` : ""}`} className="pb-2 text-xs text-marca-700 underline">Quitar filtros</Link>}
          </form>
        </div>
        {movs.length === 0 ? <Vacio>No hay movimientos{filtrando ? " con esos filtros" : ""}.</Vacio> : <TablaMovimientosStock movimientos={movs} />}
      </section>
    </>
  );
}
