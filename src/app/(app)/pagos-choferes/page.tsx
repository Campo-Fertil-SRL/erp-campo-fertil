import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { numeroComprobante } from "@/lib/talonarios";
import { Encabezado, Insignia, Vacio } from "@/components/ui";

export const metadata = { title: "Órdenes de pago a choferes" };

export default async function PagosChoferes() {
  await requerirPermisoPagina("pagos_choferes.ver");
  const pagos = await prisma.pagoChofer.findMany({ include: { chofer: true, items: true }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: 300 });
  return (
    <>
      <Encabezado titulo="Órdenes de pago a choferes" subtitulo="Se generan desde la cuenta corriente de cada chofer">
        <Link className="btn-primario" href="/cuenta-corriente-choferes">Pagar a un chofer</Link>
      </Encabezado>
      <div className="tarjeta overflow-x-auto">
        {pagos.length === 0 ? <Vacio>Todavía no hay órdenes de pago.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>N°</th><th>Fecha</th><th>Chofer</th><th>Medio</th><th>Incluye</th><th className="text-right">Total</th><th></th></tr></thead>
            <tbody>
              {pagos.map((p) => (
                <tr key={p.id} className={p.anulado ? "opacity-50" : ""}>
                  <td className="whitespace-nowrap"><Link className="font-medium text-marca-700 hover:underline" href={`/pagos-choferes/${p.id}`}>{numeroComprobante("PAGO_CHOFER", p.numero)}</Link></td>
                  <td>{fecha(p.fecha)}</td><td>{p.chofer.apellido}, {p.chofer.nombre}</td><td>{p.medio}</td>
                  <td className="text-xs">{["LIQUIDACION", "AJUSTE", "ADELANTO"].map((t) => { const n = p.items.filter((i) => i.tipo === t).length; return n ? `${n} ${{ LIQUIDACION: "liquidación(es)", AJUSTE: "ajuste(s)", ADELANTO: "adelanto(s)" }[t]}` : null; }).filter(Boolean).join(" · ")}</td>
                  <td className="text-right font-medium">{pesos(p.total)}</td>
                  <td>{p.anulado ? <Insignia color="red">Anulada</Insignia> : <a className="text-xs text-marca-700 hover:underline" href={`/api/pagos-choferes/${p.id}/pdf`} target="_blank">PDF</a>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
