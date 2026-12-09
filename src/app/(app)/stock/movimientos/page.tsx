import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { lotesPorArticulo } from "@/lib/agro/stock";
import { FormMovimientos, type TipoMov } from "./FormMovimientos";

export const metadata = { title: "Movimientos de stock" };

const TIPOS: { k: TipoMov; titulo: string; ayuda: string; permiso: string }[] = [
  { k: "ajuste", titulo: "Ajuste por conteo", ayuda: "Lo que se contó de cada producto (y lote): el sistema registra la diferencia contra lo que había.", permiso: "stock.editar" },
  { k: "transferencia", titulo: "Transferencia entre depósitos", ayuda: "Sale de un depósito y entra al otro al costo promedio del depósito de origen.", permiso: "stock.crear" },
  { k: "baja", titulo: "Baja", ayuda: "Rotura, vencimiento o pérdida: sale del stock al costo promedio.", permiso: "stock.editar" },
  { k: "entrega", titulo: "Entrega a terceros", ayuda: "Venta, préstamo o entrega a un productor: sale del stock al costo promedio; en los movimientos queda «Entrega a tercero» con a quién y el remito.", permiso: "stock.crear" },
];

/** FB-356: los movimientos manuales del stock (ajuste, transferencia, baja y entrega), de varios productos a la vez. */
export default async function MovimientosStock({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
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
  const actual = disponibles.find((t) => t.k === sp.tipo && !(t.k === "transferencia" && depositos.length < 2)) ?? null;
  const terceros = [...new Set([...clientes, ...proveedores].map((x) => x.razonSocial))].sort((a, b) => a.localeCompare(b));
  return (
    <>
      <Encabezado titulo="Movimientos de stock" subtitulo="Ajustes, transferencias, bajas y entregas a terceros, de uno o varios productos a la vez" volver="/stock" />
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
            stock={Object.fromEntries(saldos.map((s) => [`${s.articuloId}-${s.depositoId}`, s.cantidad.toString()]))} />
        </section>
      )}
    </>
  );
}
