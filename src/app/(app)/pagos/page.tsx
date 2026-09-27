import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { MEDIOS, numeroOrdenPago, type Medio } from "@/lib/finanzas/calculos";
import { Encabezado, Insignia, Vacio } from "@/components/ui";

export const metadata = { title: "Pagos" };

export default async function Pagos({ searchParams }: { searchParams: Promise<{ proveedor?: string }> }) {
  const u = await requerirPermisoPagina("pagos.ver");
  const sp = await searchParams;
  const [pagos, proveedores] = await Promise.all([
    prisma.pago.findMany({ where: sp.proveedor ? { proveedorId: Number(sp.proveedor) } : {}, include: { proveedor: true, medios: true, imputaciones: { select: { importe: true } } }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: 300 }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
  ]);
  return (
    <>
      <Encabezado titulo="Pagos a proveedores" subtitulo="Órdenes de pago: medios e imputación a facturas">
        {tienePermiso(u, "pagos.crear") && <Link href="/pagos/nueva" className="btn-primario">+ Nuevo pago</Link>}
      </Encabezado>
      <form className="mb-3 flex flex-wrap gap-2">
        <select name="proveedor" defaultValue={sp.proveedor ?? ""} className="input w-auto"><option value="">Todos los proveedores</option>{proveedores.map((p) => <option key={p.id} value={p.id}>{p.razonSocial}</option>)}</select>
        <button className="btn-secundario">Filtrar</button>
      </form>
      <section className="tarjeta overflow-x-auto">
        {pagos.length === 0 ? <Vacio>No hay pagos.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Orden de pago</th><th>Fecha</th><th>Proveedor</th><th>Medios</th><th className="text-right">Importe</th><th className="text-right">A cuenta</th><th></th></tr></thead>
            <tbody>
              {pagos.map((p) => {
                const aCuenta = Number(p.importe) - p.imputaciones.reduce((t, i) => t + Number(i.importe), 0);
                return (
                  <tr key={p.id} className={p.anulado ? "text-gray-500 line-through" : ""}>
                    <td className="font-medium"><Link className="text-marca-700 hover:underline" href={`/pagos/${p.id}`}>{numeroOrdenPago(p.numero)}</Link></td>
                    <td className="whitespace-nowrap">{fecha(p.fecha)}</td><td>{p.proveedor.razonSocial}</td>
                    <td className="text-xs">{[...new Set(p.medios.map((m) => MEDIOS[m.medio as Medio] ?? m.medio))].join(", ")}</td>
                    <td className="text-right">{pesos(p.importe)}</td><td className="text-right">{aCuenta > 0.004 ? pesos(aCuenta) : "—"}</td>
                    <td>{p.anulado && <Insignia color="red">Anulado</Insignia>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
