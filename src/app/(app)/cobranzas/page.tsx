import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { MEDIOS, numeroRecibo, type Medio } from "@/lib/finanzas/calculos";
import { Encabezado, Insignia, Vacio } from "@/components/ui";

export const metadata = { title: "Cobranzas" };

export default async function Cobranzas({ searchParams }: { searchParams: Promise<{ cliente?: string }> }) {
  const u = await requerirPermisoPagina("cobranzas.ver");
  const sp = await searchParams;
  const [cobs, clientes] = await Promise.all([
    prisma.cobranza.findMany({ where: sp.cliente ? { clienteId: Number(sp.cliente) } : {}, include: { cliente: true, medios: true, imputaciones: { select: { importe: true } } }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: 300 }),
    prisma.cliente.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
  ]);
  return (
    <>
      <Encabezado titulo="Cobranzas" subtitulo="Recibos de clientes: medios de pago e imputación a facturas">
        {tienePermiso(u, "cobranzas.crear") && <Link href="/cobranzas/nueva" className="btn-primario">+ Nueva cobranza</Link>}
      </Encabezado>
      <form className="mb-3 flex flex-wrap gap-2">
        <select name="cliente" defaultValue={sp.cliente ?? ""} className="input w-auto"><option value="">Todos los clientes</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}</select>
        <button className="btn-secundario">Filtrar</button>
      </form>
      <section className="tarjeta overflow-x-auto">
        {cobs.length === 0 ? <Vacio>No hay cobranzas.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Recibo</th><th>Fecha</th><th>Cliente</th><th>Medios</th><th className="text-right">Importe</th><th className="text-right">A cuenta</th><th></th></tr></thead>
            <tbody>
              {cobs.map((c) => {
                const aCuenta = Number(c.importe) - c.imputaciones.reduce((t, i) => t + Number(i.importe), 0);
                return (
                  <tr key={c.id} className={c.anulada ? "text-gray-500 line-through" : ""}>
                    <td className="font-medium"><Link className="text-marca-700 hover:underline" href={`/cobranzas/${c.id}`}>{numeroRecibo(c.numero)}</Link></td>
                    <td className="whitespace-nowrap">{fecha(c.fecha)}</td><td>{c.cliente.razonSocial}</td>
                    <td className="text-xs">{[...new Set(c.medios.map((m) => MEDIOS[m.medio as Medio] ?? m.medio))].join(", ")}</td>
                    <td className="text-right">{pesos(c.importe)}</td><td className="text-right">{aCuenta > 0.004 ? pesos(aCuenta) : "—"}</td>
                    <td>{c.anulada && <Insignia color="red">Anulada</Insignia>}</td>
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
