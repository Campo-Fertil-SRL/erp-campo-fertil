import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pesos } from "@/lib/formato";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { listadoPeriodos } from "@/lib/sueldos/sueldos";
import { etiquetaLiquidacion, periodoLargo } from "@/lib/sueldos/tipos";
import { PestanasSueldos } from "./Pestanas";
import { BotonConfirmar } from "@/components/BotonConfirmar";
import { borrarPeriodoAccion } from "./acciones";

export const metadata = { title: "Sueldos" };

/** FB-350: sueldos de cada mes y empresa (los resúmenes del contador), con lo pagado y lo que falta. */
export default async function Sueldos({ searchParams }: { searchParams: Promise<{ empresa?: string; mes?: string; estado?: string; ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("sueldos.ver");
  const sp = await searchParams;
  const empresas = await prisma.razonSocial.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } });
  const empresa = Number(sp.empresa) || undefined;
  const todos = await listadoPeriodos(empresa);
  // FB-498: filtros por mes (incluye su SAC y su LF) y por estado (pendientes = lo que falta pagar o el archivo del contador)
  const periodos = [...new Set(todos.map((m) => m.per.periodo))].sort().reverse();
  const mes = sp.mes && periodos.includes(sp.mes) ? sp.mes : "";
  const pendiente = (m: (typeof todos)[number]) => m.totales.saldo.gt(0) || (m.per.tipo === "FINAL" && m.filas.some((f) => f.l.sinRecibo));
  const estado = sp.estado === "pendientes" || sp.estado === "pagados" ? sp.estado : "";
  const meses = todos.filter((m) => (!mes || m.per.periodo === mes) && (!estado || (estado === "pendientes") === pendiente(m)));
  const filtrando = !!(mes || estado);
  return (
    <>
      <Encabezado titulo="Sueldos" subtitulo="Los resúmenes del contador de cada empresa y mes: el Plus, los adelantos, lo pagado y lo que falta pagar">
        {tienePermiso(u, "sueldos.importar") && <Link href="/sueldos/importar" className="btn-primario">Importar recibos o resumen</Link>}
      </Encabezado>
      <PestanasSueldos activa="meses" />
      {sp.ok && <Aviso>{sp.ok}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label className="block"><span className="etiqueta">Empresa</span>
          <select name="empresa" defaultValue={empresa ?? ""} className="input"><option value="">Todas</option>{empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Mes</span>
          <select name="mes" defaultValue={mes} className="input"><option value="">Todos</option>{periodos.map((p) => <option key={p} value={p}>{periodoLargo(p)}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Estado</span>
          <select name="estado" defaultValue={estado} className="input"><option value="">Todos</option><option value="pendientes">Pendientes</option><option value="pagados">Pagados</option></select></label>
        <button className="btn-secundario">Ver</button>
        {filtrando && <Link href={empresa ? `/sueldos?empresa=${empresa}` : "/sueldos"} className="pb-2 text-xs text-marca-700 underline">Quitar filtros</Link>}
      </form>
      {!meses.length && todos.length ? <Vacio>No hay sueldos con esos filtros.</Vacio> : !meses.length ? <Vacio>Todavía no hay sueldos importados. Importá los recibos en PDF (por ejemplo «Recibos_CF_11-2026.pdf») o el resumen en Excel.</Vacio> : (
        <div className="tarjeta overflow-x-auto">
          <table className="tabla text-sm">
            <thead><tr><th>Mes</th><th>Empresa</th><th className="text-right">Empleados</th><th className="text-right">Neto</th><th className="text-right">Plus</th><th className="text-right">Adelantos</th><th className="text-right">A pagar</th><th className="text-right">Pagado</th><th className="text-right">Falta pagar</th><th />{tienePermiso(u, "sueldos.anular") && <th />}</tr></thead>
            <tbody>{meses.map((m) => (
              <tr key={m.per.id}>
                <td className="whitespace-nowrap font-medium"><Link className="text-marca-700 hover:underline" href={`/sueldos/${m.per.id}`} title={`${m.per.tipo === "SAC" ? "SAC (aguinaldo) de " : m.per.tipo === "FINAL" ? "Liquidación final (desvinculaciones) de " : ""}${periodoLargo(m.per.periodo)}`}>{etiquetaLiquidacion(m.per)}</Link></td>
                <td>{m.per.razonSocial.nombre}</td>
                <td className="text-right">{m.filas.filter((f) => !f.l.soloBanco).length}{m.filas.some((f) => f.l.soloBanco) && <span className="block text-xs text-gray-500">+ {m.filas.filter((f) => f.l.soloBanco).length} choferes</span>}</td>
                <td className="whitespace-nowrap text-right">{pesos(m.totales.neto)}</td><td className="whitespace-nowrap text-right">{pesos(m.totales.plus)}</td><td className="whitespace-nowrap text-right">{pesos(m.totales.adelantos)}</td>
                <td className="whitespace-nowrap text-right font-medium">{pesos(m.totales.aPagar)}</td><td className="whitespace-nowrap text-right">{pesos(m.totales.pagado)}</td>
                <td className="whitespace-nowrap text-right font-medium">{pesos(m.totales.saldo)}</td>
                <td className="whitespace-nowrap">{m.per.tipo === "FINAL" && m.filas.some((f) => f.l.sinRecibo) ? <Insignia color="amber">Falta el archivo del contador</Insignia> : m.totales.saldo.lte(0) ? <Insignia color="green">Pagado</Insignia> : m.totales.pagado.gt(0) ? <Insignia color="amber">Parcial</Insignia> : <Insignia>Pendiente</Insignia>}</td>
                {/* FB-477: borrar el mes (solo sin pagos hechos) */}
                {tienePermiso(u, "sueldos.anular") && <td>{m.totales.pagado.lte(0) && (
                  <form action={borrarPeriodoAccion.bind(null, m.per.id)}>
                    <BotonConfirmar texto="Borrar" className="text-xs text-red-700 hover:underline" pregunta={`¿Borrar ${etiquetaLiquidacion(m.per)} de ${m.per.razonSocial.nombre}? Se borran sus ${m.filas.length} recibos y las cargas sociales de los choferes. Los adelantos quedan y se vuelven a descontar si importás de nuevo el mes.`} />
                  </form>
                )}</td>}
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-gray-500">A pagar = neto + Plus − adelantos del mes. Los choferes se pagan como los demás; las cargas sociales de su recibo van como gasto a los camiones que manejaron en el mes. «LF» es la liquidación final de los que se desvincularon en el mes. El costo de sueldos (costo total del empleador de los recibos —o remunerativo + no remunerativo si se importó el Excel— + Plus) va al estado de resultados por área.</p>
    </>
  );
}
