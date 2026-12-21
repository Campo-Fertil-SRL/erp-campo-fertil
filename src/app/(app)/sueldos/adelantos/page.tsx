import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { opcionesCuentas } from "@/lib/finanzas/consultas";
import { etiquetaPeriodo, periodoValido } from "@/lib/sueldos/tipos";
import { PestanasSueldos } from "../Pestanas";
import { FormAdelantos } from "./FormAdelantos";
import { anularAdelantoAccion, crearAdelantoAccion } from "../acciones";

export const metadata = { title: "Adelantos de sueldo" };

/** FB-350: adelantos / vales de sueldo: salen de una caja y se descuentan del sueldo del mes elegido. */
export default async function AdelantosSueldo({ searchParams }: { searchParams: Promise<{ mes?: string; ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("sueldos.ver");
  const sp = await searchParams;
  const hoy = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const mes = periodoValido(sp.mes) ? sp.mes : undefined;
  const [emps, cuentas, adelantos] = await Promise.all([
    prisma.empleado.findMany({ where: { activo: true, esChofer: false }, include: { razonSocial: true, sueldos: { where: { periodoSueldo: { tipo: "MENSUAL" } }, select: { neto: true, plus: true, ajustePlus: true, periodoSueldo: { select: { periodo: true } } } } }, orderBy: [{ razonSocialId: "asc" }, { nombre: "asc" }] }),
    opcionesCuentas(u),
    prisma.adelantoSueldo.findMany({ where: mes ? { periodo: mes } : {}, include: { empleado: { include: { razonSocial: true } } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: 300 }),
  ]);
  const nombresCuenta = Object.fromEntries((await prisma.cuentaTesoreria.findMany({ select: { id: true, nombre: true } })).map((c) => [c.id, c.nombre]));
  return (
    <>
      <Encabezado titulo="Adelantos de sueldo" subtitulo="Salen de una caja o banco y se descuentan de lo que hay que pagar del mes elegido: del total (recibo + Plus), solo del recibo o solo del Plus. Los de los choferes van en su cuenta corriente" />
      <PestanasSueldos activa="adelantos" />
      {sp.ok && <Aviso>{sp.ok}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      {tienePermiso(u, "sueldos.crear") && (
        <FormAdelantos accion={crearAdelantoAccion} hoy={hoy} cuentas={cuentas} empleados={emps.map((e) => ({ id: e.id, nombre: e.nombre, legajo: e.legajo ?? "", empresaId: e.razonSocialId, empresa: e.razonSocial.nombre, recibos: e.sueldos.map((x) => ({ periodo: x.periodoSueldo.periodo, neto: Number(x.neto), plus: e.cobraPlus ? Number(x.plus) + Number(x.ajustePlus) : 0 })).sort((a, b) => b.periodo.localeCompare(a.periodo)) }))} />
      )}
      <form className="mb-3 flex items-end gap-2"><label className="block"><span className="etiqueta">Mes del sueldo</span><input type="month" name="mes" defaultValue={mes ?? ""} className="input" /></label><button className="btn-secundario">Ver</button></form>
      {!adelantos.length ? <Vacio>No hay adelantos{mes ? " de ese mes" : ""}.</Vacio> : (
        <div className="tarjeta overflow-x-auto">
          <table className="tabla text-sm">
            <thead><tr><th>Fecha</th><th>Empleado</th><th>Empresa</th><th>Mes que descuenta</th><th>Sobre</th><th>Desde</th><th>Concepto</th><th className="text-right">Importe</th><th /></tr></thead>
            <tbody>{adelantos.map((a) => (
              <tr key={a.id} className={a.anulado ? "text-gray-400 line-through" : ""}>
                <td className="whitespace-nowrap">{fecha(a.fecha)}</td><td>{a.empleado.nombre}</td><td className="text-xs">{a.empleado.razonSocial.nombre}</td><td>{etiquetaPeriodo(a.periodo)}</td><td>{a.sobre === "PLUS" ? "Plus" : a.sobre === "RECIBO" ? "Recibo" : "Recibo + Plus"}</td>
                <td>{a.cuentaId ? nombresCuenta[a.cuentaId] ?? "—" : "Sin caja"}</td><td>{a.concepto ?? ""}</td><td className="text-right font-medium">{pesos(a.importe)}</td>
                <td>{a.anulado ? <Insignia color="red">Anulado</Insignia> : tienePermiso(u, "sueldos.anular") && (
                  <form action={anularAdelantoAccion.bind(null, a.id)} className="flex gap-1"><input name="motivo" required placeholder="Motivo" className="input w-28 !py-1 text-xs" /><button className="text-xs text-red-700 hover:underline">Anular</button></form>
                )}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}
