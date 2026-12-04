import { whereMovimientosCuentas } from "@/lib/finanzas/accesoCuentas";
import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { CATEGORIAS_GASTO_TESORERIA, CATEGORIAS_INGRESO_TESORERIA, TIPOS_CUENTA, TIPOS_MOVIMIENTO_TESORERIA } from "@/lib/finanzas/calculos";
import { saldosCuentas } from "@/lib/finanzas/tesoreria";
import { opcionesCuentas } from "@/lib/finanzas/consultas";
import { centrosCosto } from "@/lib/costos/centros";
import { Encabezado, Vacio } from "@/components/ui";
import { FormMovimientoDirecto, FormTransferencia } from "@/components/finanzas/FormsTesoreria";
import { movimientoDirectoAccion, transferenciaTesoreriaAccion } from "../finanzas-acciones";

export const metadata = { title: "Caja y bancos" };

export default async function Tesoreria() {
  const u = await requerirPermisoPagina("tesoreria.ver");
  const [saldos, cuentas, ultimos, cheques] = await Promise.all([
    saldosCuentas(false, u),
    opcionesCuentas(u),
    prisma.movimientoTesoreria.findMany({ where: { anulado: false, ...whereMovimientosCuentas(u) }, include: { cuenta: true }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: 15 }),
    prisma.cobranzaMedio.findMany({ where: { medio: { in: ["CHEQUE", "ECHEQ"] }, fechaDiferida: { gte: new Date(Date.now() - 86400000) }, cobranza: { anulada: false } }, include: { cobranza: { include: { cliente: true } } }, orderBy: { fechaDiferida: "asc" }, take: 20 }),
  ]);
  const total = saldos.reduce((t, s) => t + Number(s.saldo), 0);
  const puede = tienePermiso(u, "tesoreria.crear");
  return (
    <>
      <Encabezado titulo="Caja y bancos" subtitulo={`Disponible total: ${pesos(total)}`}>
        {tienePermiso(u, "tesoreria.editar") && <Link href="/cuentas-tesoreria" className="btn-secundario">Administrar cuentas</Link>}
      </Encabezado>
      {saldos.length === 0 ? <Vacio>No hay cajas ni cuentas bancarias. <Link className="text-marca-700 underline" href="/cuentas-tesoreria/nuevo">Crear la primera</Link>.</Vacio> : (
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {saldos.map(({ cuenta, saldo }) => (
            <Link key={cuenta.id} href={`/tesoreria/${cuenta.id}`} className="tarjeta block p-4 hover:ring-2 hover:ring-marca-200">
              <p className="text-xs uppercase tracking-wide text-gray-500">{TIPOS_CUENTA[cuenta.tipo] ?? cuenta.tipo}{cuenta.banco ? ` · ${cuenta.banco}` : ""}</p>
              <p className="font-medium">{cuenta.nombre}</p>
              <p className={`mt-1 text-2xl font-semibold ${saldo.lt(0) ? "text-red-700" : "text-marca-900"}`}>{pesos(saldo.toString())}</p>
            </Link>
          ))}
        </div>
      )}
      {puede && saldos.length > 1 && <section className="tarjeta mb-5 p-4"><h2 className="mb-2 text-sm font-semibold">Transferencia entre cuentas</h2><FormTransferencia accion={transferenciaTesoreriaAccion} cuentas={cuentas} /></section>}
      {puede && saldos.length > 0 && (
        <section className="tarjeta mb-5 p-4">
          <h2 className="mb-2 text-sm font-semibold">Gasto o ingreso directo</h2>
          <FormMovimientoDirecto accion={movimientoDirectoAccion} cuentas={cuentas} gastos={CATEGORIAS_GASTO_TESORERIA} ingresos={CATEGORIAS_INGRESO_TESORERIA} centros={await centrosCosto()} />
          <p className="mt-2 text-xs text-gray-500">Para gastos que no tienen factura de proveedor ni otro módulo (comisiones bancarias, impuestos, sueldos, retiros). Lo que viene de cobranzas y pagos se registra solo: no se carga acá.</p>
        </section>
      )}
      {cheques.length > 0 && (
        <section className="tarjeta mb-5 overflow-x-auto p-4 text-sm">
          <h2 className="mb-2 font-semibold">Cheques recibidos por cobrar</h2>
          <table className="tabla"><thead><tr><th>Fecha de cobro</th><th>Cliente</th><th>Referencia</th><th className="text-right">Importe</th></tr></thead>
            <tbody>{cheques.map((c) => <tr key={c.id}><td>{fecha(c.fechaDiferida)}</td><td>{c.cobranza.cliente.razonSocial}</td><td>{c.referencia ?? "—"}</td><td className="text-right">{pesos(c.importe)}</td></tr>)}</tbody></table>
        </section>
      )}
      <section className="tarjeta overflow-x-auto">
        <h2 className="px-4 pt-4 text-sm font-semibold">Últimos movimientos</h2>
        {ultimos.length === 0 ? <p className="p-4 text-sm text-gray-500">Sin movimientos.</p> : (
          <table className="tabla mt-2">
            <thead><tr><th>Fecha</th><th>Cuenta</th><th>Tipo</th><th>Detalle</th><th className="text-right">Importe</th></tr></thead>
            <tbody>{ultimos.map((m) => <tr key={m.id}><td className="whitespace-nowrap">{fecha(m.fecha)}</td><td>{m.cuenta.nombre}</td><td>{TIPOS_MOVIMIENTO_TESORERIA[m.tipo] ?? m.tipo}</td><td>{m.descripcion}</td><td className={`text-right ${Number(m.importe) < 0 ? "text-red-700" : "text-green-700"}`}>{pesos(m.importe)}</td></tr>)}</tbody>
          </table>
        )}
      </section>
    </>
  );
}
