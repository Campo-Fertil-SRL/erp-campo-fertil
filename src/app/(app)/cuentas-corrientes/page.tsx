import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { fecha, pesos } from "@/lib/formato";
import { TRAMOS, type TramoVencimiento } from "@/lib/finanzas/calculos";
import { deudaClientes, deudaProveedores } from "@/lib/finanzas/cuentaCorriente";
import { Encabezado, Kpi, Vacio } from "@/components/ui";

export const metadata = { title: "Cuentas corrientes" };

export default async function CuentasCorrientes({ searchParams }: { searchParams: Promise<{ lado?: string }> }) {
  await requerirPermisoPagina("cuentas_corrientes.ver");
  const lado = (await searchParams).lado === "proveedores" ? "proveedores" : "clientes";
  const filas = lado === "clientes" ? await deudaClientes() : await deudaProveedores();
  const total = filas.reduce((t, f) => t + Number(f.saldo), 0), vencido = filas.reduce((t, f) => t + Number(f.vencido), 0);
  const tramos = Object.keys(TRAMOS) as TramoVencimiento[];
  const porTramo = tramos.map((t) => filas.reduce((a, f) => a + Number(f.porTramo[t]), 0));
  const tab = (l: string, t: string) => <Link href={`/cuentas-corrientes?lado=${l}`} className={`-mb-px border-b-2 px-3 py-2 font-titulo text-sm font-semibold uppercase tracking-wide ${lado === l ? "border-acento-500 text-marca-900" : "border-transparent text-gray-500 hover:text-marca-700"}`}>{t}</Link>;
  return (
    <>
      <Encabezado titulo="Cuentas corrientes" subtitulo={lado === "clientes" ? "Lo que nos deben los clientes" : "Lo que debemos a los proveedores"} />
      <nav className="mb-5 flex gap-1 border-b border-gray-200">{tab("clientes", "Clientes")}{tab("proveedores", "Proveedores")}</nav>
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi titulo={lado === "clientes" ? "Total a cobrar" : "Total a pagar"} valor={pesos(total)} />
        <Kpi titulo="Vencido" valor={pesos(vencido)} />
        <Kpi titulo="A vencer" valor={pesos(porTramo[0])} />
        <Kpi titulo="Vencido hace más de 60 días" valor={pesos(porTramo[3] + porTramo[4])} />
      </div>
      <section className="tarjeta overflow-x-auto">
        {filas.length === 0 ? <Vacio>No hay saldos pendientes.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>{lado === "clientes" ? "Cliente" : "Proveedor"}</th><th className="text-right">Saldo</th>{tramos.map((t) => <th key={t} className="text-right">{TRAMOS[t]}</th>)}<th>Próximo vto.</th></tr></thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id}>
                  <td className="font-medium"><Link className="text-marca-700 hover:underline" href={`/cuentas-corrientes/${lado}/${f.id}`}>{f.nombre}</Link></td>
                  <td className={`text-right font-semibold ${f.saldo.lt(0) ? "text-green-700" : ""}`}>{pesos(f.saldo.toString())}{f.saldo.lt(0) && <div className="text-xs font-normal">a favor {lado === "clientes" ? "del cliente" : "nuestro"}</div>}</td>
                  {tramos.map((t, i) => <td key={t} className={`text-right ${i > 0 && f.porTramo[t].gt(0) ? "text-red-700" : ""}`}>{f.porTramo[t].gt(0) ? pesos(f.porTramo[t].toString()) : "—"}</td>)}
                  <td className="whitespace-nowrap">{fecha(f.proximoVencimiento)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="font-semibold"><td>Total</td><td className="text-right">{pesos(total)}</td>{porTramo.map((x, i) => <td key={i} className="text-right">{pesos(x)}</td>)}<td></td></tr></tfoot>
          </table>
        )}
      </section>
      <p className="mt-2 text-xs text-gray-500">El saldo incluye pagos o cobranzas a cuenta (sin imputar); los tramos muestran solo los comprobantes pendientes según su vencimiento.</p>
    </>
  );
}
