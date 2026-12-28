// FB-370: tabla de movimientos de stock (la usan Stock y la pantalla MOVIMIENTOS)
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { fecha, num, pesos } from "@/lib/formato";
import { TIPOS_ENTREGA } from "@/lib/agro/tiposEntrega";
import { numeroOrden } from "@/lib/compras/calculos";

export const TIPO_MOV_STOCK: Record<string, string> = { INGRESO: "Ingreso", CONSUMO: "Consumo", DEVOLUCION: "Devolución", AJUSTE: "Ajuste", TRANSFERENCIA: "Transferencia", BAJA: "Baja", ENTREGA: "Entrega a tercero", INTERNO: "Movimiento interno" };
export const INCLUIR_MOV_STOCK = { articulo: true, deposito: true, labor: { include: { tipoLabor: true } }, mantenimiento: { select: { id: true, servicio: true } }, recepcion: { select: { orden: { select: { id: true, numero: true } } } }, proveedor: true, usuario: { select: { nombre: true } }, gastoAgricola: { select: { id: true, ciclo: true } } } satisfies Prisma.MovimientoStockInclude;
type Mov = Prisma.MovimientoStockGetPayload<{ include: typeof INCLUIR_MOV_STOCK }>;
const TIPO = TIPO_MOV_STOCK;

export function TablaMovimientosStock({ movimientos }: { movimientos: Mov[] }) {
  return (
    <table className="tabla mt-2">
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Remito int.</th><th>Artículo</th><th>Depósito</th><th>Lote</th><th className="text-right">Cantidad</th><th className="text-right">Costo unit.</th><th className="text-right">Total</th><th>Origen</th><th>Usuario</th></tr></thead>
            <tbody>
              {movimientos.map((m) => (
                <tr key={m.id}>
                  <td className="whitespace-nowrap">{fecha(m.fecha)}</td>
                  <td>{TIPO[m.tipo] ?? m.tipo}{m.tipoEntrega && <span className="block text-xs text-gray-500">{TIPOS_ENTREGA[m.tipoEntrega] ?? m.tipoEntrega}</span>}</td>
                  <td className="whitespace-nowrap">{m.remitoInterno ?? "—"}</td>
                  <td>{m.articulo.nombre}</td><td>{m.deposito.nombre}</td><td className="whitespace-nowrap text-xs">{m.loteProveedor ?? "—"}{m.vencimiento && <div className="text-gray-500">vence {fecha(m.vencimiento)}</div>}</td>
                  <td className={`text-right ${Number(m.cantidad) < 0 ? "text-red-700" : "text-green-700"}`}>{Number(m.cantidad) > 0 ? "+" : ""}{num(m.cantidad)}</td>
                  <td className="text-right">{pesos(m.costoUnitario)}</td><td className="text-right">{pesos(m.costoTotal)}</td>
                  <td className="text-xs">{m.labor ? <Link className="text-marca-700 hover:underline" href={`/labores/${m.labor.id}`}>{m.labor.tipoLabor.nombre} #{m.labor.id}</Link>
                    : m.recepcion ? <Link className="text-marca-700 hover:underline" href={`/compras/${m.recepcion.orden.id}`}>Compra {numeroOrden(m.recepcion.orden.numero)}{m.proveedor ? ` · ${m.proveedor.razonSocial}` : ""}</Link>
                    : m.mantenimiento ? <>Mantenimiento: {m.mantenimiento.servicio}</>
                    : m.gastoAgricola ? <>{m.observaciones} · <Link className="text-marca-700 hover:underline" href={`/gastos-agricolas/${m.gastoAgricola.id}`}>gasto de la campaña{m.gastoAgricola.ciclo ? ` ${m.gastoAgricola.ciclo}` : ""}</Link></>
                    : [m.proveedor?.razonSocial, m.comprobante, m.observaciones].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="text-xs">{m.usuario?.nombre ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
  );
}
