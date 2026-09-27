import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { pesos } from "@/lib/formato";
import { resumenChoferes } from "@/lib/choferes/cuentaCorriente";
import { Encabezado, Kpi, Vacio } from "@/components/ui";

export const metadata = { title: "Cuenta corriente de choferes" };

/** Saldo de cada chofer (FB-030): lo que se le debe por liquidaciones y ajustes, menos adelantos y pagos. */
export default async function CuentasChoferes() {
  await requerirPermisoPagina("cuenta_corriente_choferes.ver");
  const filas = await resumenChoferes();
  const aPagar = filas.filter((f) => f.saldo.gt(0)).reduce((a, f) => a + Number(f.saldo), 0);
  return (
    <>
      <Encabezado titulo="Cuenta corriente de choferes" subtitulo="Liquidaciones aprobadas y ajustes a favor, menos adelantos, ajustes en contra y pagos" />
      <section className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo="Saldo a pagar a choferes" valor={pesos(aPagar)} />
        <Kpi titulo="Liquidaciones aprobadas sin pagar" valor={filas.reduce((a, f) => a + f.liquidacionesAPagar, 0)} />
        <Kpi titulo="Adelantos sin descontar" valor={filas.reduce((a, f) => a + f.adelantosSinDescontar, 0)} href="/adelantos" />
      </section>
      <div className="tarjeta overflow-x-auto">
        {filas.length === 0 ? <Vacio>No hay choferes activos.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Chofer</th><th className="text-right">Liquidaciones a pagar</th><th className="text-right">Adelantos sin descontar</th><th className="text-right">Saldo</th></tr></thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.chofer.id}>
                  <td><Link className="font-medium text-marca-700 hover:underline" href={`/cuenta-corriente-choferes/${f.chofer.id}`}>{f.chofer.apellido}, {f.chofer.nombre}</Link></td>
                  <td className="text-right">{f.liquidacionesAPagar || "—"}</td>
                  <td className="text-right">{f.adelantosSinDescontar || "—"}</td>
                  <td className={`text-right font-medium ${f.saldo.isNegative() ? "text-red-700" : f.saldo.gt(0) ? "text-green-700" : ""}`}>{pesos(f.saldo)}{f.saldo.isNegative() ? <span className="block text-xs font-normal">en contra del chofer</span> : f.saldo.gt(0) ? <span className="block text-xs font-normal">a pagar</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
