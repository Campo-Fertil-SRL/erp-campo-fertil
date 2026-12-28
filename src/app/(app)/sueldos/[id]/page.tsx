import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos, pesosEnteros } from "@/lib/formato";
import { Aviso, Encabezado, Insignia, Kpi } from "@/components/ui";
import { detallePeriodo, sinVariacionDe } from "@/lib/sueldos/sueldos";
import { armarArchivoBanco, importeArchivo } from "@/lib/sueldos/archivoBanco";
import { resumenPago } from "@/lib/sueldos/resumenPago";
import { ElegirArchivo } from "./ElegirArchivo";
import { ArchivoYPago, BajarArchivo } from "./ArchivoYPago";
import { AREAS_SUELDO, etiquetaLiquidacion, periodoLargo } from "@/lib/sueldos/tipos";
import { opcionesCuentas } from "@/lib/finanzas/consultas";
import { PestanasSueldos } from "../Pestanas";
import { TablaSueldos } from "./TablaSueldos";
import { actualizarSueldosFijosAccion, anularPagoAccion, pagoArchivoAccion, cargarAjustePlusAccion, cargarNetoAccion, cargarPlusAccion, pagarAccion, recalcularPlusAccion, rehacerCargasAccion } from "../acciones";

export const metadata = { title: "Sueldos del mes" };

export default async function SueldosMes({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string; bajar?: string; pago?: string }> }) {
  const u = await requerirPermisoPagina("sueldos.ver");
  const id = Number((await params).id);
  const det = Number.isInteger(id) ? await detallePeriodo(id) : null;
  if (!det) notFound();
  const sp = await searchParams;
  const { per, filas, totales } = det;
  const [cuentas, pagos] = await Promise.all([
    opcionesCuentas(u),
    prisma.pagoSueldo.findMany({ where: { items: { some: { sueldoEmpleado: { periodoId: id } } } }, include: { items: { include: { sueldoEmpleado: { include: { empleado: true } } } } }, orderBy: [{ fecha: "desc" }, { id: "desc" }] }),
  ]);
  // FB-491: por qué el Plus quedó con ese % (sin convenio, sin % cargado, no se aplica a vendedores, o falta recalcular)
  const convenios = per.tipo === "MENSUAL" ? await prisma.convenioPlus.findMany({ include: { porcentajes: { where: { periodo: per.periodo } } } }) : [];
  const motivoPct = (f: (typeof filas)[number]) => {
    if (per.tipo !== "MENSUAL" || f.l.plusManual || f.l.plusAnterior === null) return "";
    const e = f.l.empleado, c = convenios.find((x) => x.id === e.convenioPlusId), p = c?.porcentajes[0];
    const sinVar = sinVariacionDe(f.l, e, p); // FB-493: lo elegido al importar o la regla de vendedores
    const corresponde = !c || !p || sinVar ? 0 : Number(p.porcentaje);
    const motivo = !c ? "sin convenio del Plus en la ficha" : !p ? `${c.nombre} sin % cargado este mes` : f.l.sinVariacion === true ? `sin la variación de ${c.nombre}, elegido al importar` : sinVar ? `vendedor: el ${Number(p.porcentaje).toLocaleString("es-AR")} % de ${c.nombre} no se aplica a vendedores este mes` : "";
    const falta = Number(f.l.porcentajePlus ?? 0) !== corresponde ? `falta recalcular (corresponde ${corresponde.toLocaleString("es-AR")} %)` : "";
    return [corresponde === 0 ? motivo : "", falta].filter(Boolean).join(" · ");
  };
  const nombresCuenta = Object.fromEntries((await prisma.cuentaTesoreria.findMany({ select: { id: true, nombre: true } })).map((c) => [c.id, c.nombre]));
  const sac = per.tipo === "SAC"; // FB-456: el SAC aparte no lleva adelantos; FB-478: su Plus es la mitad del Plus del mes
  const final = per.tipo === "FINAL"; // FB-485: liquidación final: el Plus a mano, sin ajuste
  const sinPlusAnterior = sac || final ? 0 : filas.filter((f) => !f.l.soloBanco && f.l.empleado.cobraPlus && f.l.plusAnterior === null && !f.l.plusManual).length;
  const volver = `/sueldos/${id}`;
  // FB-359: archivos para Cresium (lo del recibo y el Plus)
  const banco = (["recibo", "plus"] as const).map((t) => ({ t, ...armarArchivoBanco(filas, per.periodo, t) }));
  const sinCbu = [...new Set(banco.flatMap((b) => b.sinCbu))];
  // FB-452: del neto del contador al archivo del recibo: quién queda distinto y por qué
  const n = (v: { toString(): string } | null | undefined) => Number(v?.toString() ?? 0);
  const difRecibo = filas.map((f) => {
    const neto = n(f.l.neto), arch = Number(importeArchivo(f, "recibo"));
    const adel = n(f.adelantos);
    const motivo = !f.l.empleado.cbu && arch > 0 ? "Sin CBU: no va en el archivo"
      : neto <= 0 ? "Neto en cero o negativo"
      : f.l.soloBanco ? "Chofer" : adel > 0 && Math.abs(neto - adel - arch) < 1 ? "Adelantos del mes" : neto - adel - arch >= 1 ? "Ya pagado (pagos registrados sobre el recibo)" : "";
    return { nombre: f.l.empleado.nombre, neto, arch: f.l.empleado.cbu ? arch : 0, chofer: f.l.soloBanco, motivo };
  }).filter((x) => Math.abs(x.neto - x.arch) >= 1);
  const totalNeto = filas.reduce((a, f) => a + n(f.l.neto), 0);
  // FB-461: los archivos del banco de un pago (recibo y Plus), para la lista de pagos y para recién pagado
  const archivosDelPago = (p: (typeof pagos)[number], clase = "text-marca-700 underline") => (["recibo", "plus"] as const).filter((t) => p.items.some((i) => i.concepto === (t === "plus" ? "PLUS" : "RECIBO"))).map((t) => (
                    <span key={t} className="mt-1 block"><ElegirArchivo href={`/api/sueldos-banco/${id}?tipo=${t}&pago=${p.id}`} clase={clase} titulo={`Archivo del banco del pago del ${fecha(p.fecha)}: ${t === "plus" ? "Plus" : "recibo"} (elegí a quiénes incluir)`}
                      etiqueta={<>Archivo banco · {t === "plus" ? "Plus" : "Recibo"} {pesos(p.items.filter((i) => i.concepto === (t === "plus" ? "PLUS" : "RECIBO")).reduce((a, i) => a + Number(i.importe), 0))}</>}
                      filas={[...new Map(p.items.filter((i) => i.concepto === (t === "plus" ? "PLUS" : "RECIBO")).map((i) => [i.sueldoEmpleadoId, i])).values()].map((i) => ({ linea: i.sueldoEmpleadoId, nombre: i.sueldoEmpleado.empleado.nombre, legajo: i.sueldoEmpleado.empleado.legajo ?? "", cbu: !!i.sueldoEmpleado.empleado.cbu, importe: p.items.filter((x) => x.sueldoEmpleadoId === i.sueldoEmpleadoId && x.concepto === i.concepto).reduce((a, x) => a + Number(x.importe), 0) }))} /></span>
                  ));
  const partesLinea = new Map(filas.map((f) => [f.l.id, { ...f.partes, chofer: f.l.soloBanco }])), conImporte = filas.filter((f) => f.aPagar.gt(0)).map((f) => f.l.id); // FB-482
  const recienPagado = sp.pago ? pagos.find((p) => p.id === Number(sp.pago) && !p.anulado) : undefined;
  return (
    <>
      <Encabezado titulo={`Sueldos ${etiquetaLiquidacion(per)} · ${per.razonSocial.nombre}`} subtitulo={`${sac ? "SAC (aguinaldo) de " : final ? "Liquidación final de " : ""}${periodoLargo(per.periodo)}${per.archivo ? ` · archivo «${per.archivo}»` : ""}`} volver="/sueldos">
        {/* FB-497: el mes en Excel (empleado, recibo, Plus y total) */}
        {tienePermiso(u, "sueldos.exportar") && <a href={`/api/sueldos-excel/${id}`} className="btn-secundario">Descargar en Excel</a>}
      </Encabezado>
      <PestanasSueldos activa="meses" />
      {sp.ok && <Aviso>{sp.ok}{sp.bajar?.startsWith(`/api/sueldos-banco/${id}?`) && <span className="ml-2"><BajarArchivo url={sp.bajar} /></span>}</Aviso>}
      {sp.ok && recienPagado && tienePermiso(u, "sueldos.liquidar") && <Aviso tipo="info"><span className="mb-1 block">Archivo del banco de este pago:</span><span className="flex flex-wrap gap-2">{archivosDelPago(recienPagado, "btn-secundario")}</span></Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Kpi titulo="Neto (contador)" valor={pesosEnteros(totales.neto)} />
        <Kpi titulo="Plus" valor={pesosEnteros(totales.plus)} />
        <Kpi titulo="A pagar" valor={pesosEnteros(totales.aPagar)} detalle={totales.adelantos.gt(0) ? `Descontados ${pesos(totales.adelantos)} de adelantos` : undefined} />
        <Kpi titulo="Pagado" valor={pesosEnteros(totales.pagado)} />
        <Kpi titulo="Falta pagar" valor={pesosEnteros(totales.saldo)} detalle={`Costo del mes: ${pesos(totales.costo)}${totales.conRecibos ? " (costo del empleador + Plus)" : " (sin cargas: se importó el Excel)"}`} />
      </div>
      {sinPlusAnterior > 0 && <Aviso tipo="info">{sinPlusAnterior} empleado(s) no tienen el mes anterior cargado: su Plus no se puede calcular solo. Cargalo a mano en la columna Plus (desde el mes siguiente se calcula con el % del convenio).</Aviso>}
      {totales.cargasChoferes.gt(0) && (
        <Aviso tipo={totales.choferesSinCamion.length ? "error" : "info"}>
          Cargas sociales de los choferes de este mes: <b>{pesos(totales.cargasChoferes)}</b>. Cargadas como gasto «Leyes sociales» en los camiones que manejó cada uno (según sus viajes del mes): <b>{pesos(totales.cargasCargadas)}</b>.
          {totales.choferesSinCamion.length > 0 && <span className="mt-1 block">Sin cargar ({totales.choferesSinCamion.length}): {totales.choferesSinCamion.join("; ")}. Se busca al chofer por CUIL, DNI o nombre; tiene que tener viajes en el mes o un camión asignado. Después de corregirlo, tocá «Rehacer».</span>}
          {tienePermiso(u, "sueldos.editar") && <form action={rehacerCargasAccion.bind(null, id)} className="mt-1"><button className="underline">Rehacer con los choferes y viajes actuales</button></form>}
        </Aviso>
      )}
      {tienePermiso(u, "sueldos.liquidar") && (
        <div className="tarjeta mb-3 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Archivos para el banco (Cresium):</span>
            {banco.map((b) => (
              <ArchivoYPago key={b.t} tipo={b.t} cuentas={cuentas} hoy={new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10)} accion={pagoArchivoAccion.bind(null, id, b.t)}
                etiqueta={<>Lo que falta {b.t === "recibo" ? "del recibo" : "del Plus"} · {b.renglones.length} empleados · {pesos(b.total)}</>}
                filas={filas.map((f) => ({ linea: f.l.id, nombre: f.l.empleado.nombre, legajo: f.l.empleado.legajo ?? "", importe: Number(importeArchivo(f, b.t)), cbu: !!f.l.empleado.cbu, chofer: f.l.soloBanco }))} />
            ))}
          </div>
          {/* FB-452: cómo se llega del neto del contador a lo que va en el archivo del recibo */}
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer text-marca-700">Del neto del contador ({pesos(totalNeto)}) al archivo del recibo ({pesos(banco[0].total)}): {difRecibo.length} empleado(s) con diferencia · choferes en el archivo: {filas.filter((f) => f.l.soloBanco && f.l.empleado.cbu && Number(importeArchivo(f, "recibo")) > 0).length}</summary>
            {!difRecibo.length ? <p className="mt-1 text-gray-600">Todos van con su neto.</p> : (
              <table className="tabla mt-1 text-xs"><thead><tr><th>Empleado</th><th className="text-right">Neto</th><th className="text-right">En el archivo</th><th className="text-right">Diferencia</th><th>Por qué</th></tr></thead>
                <tbody>{difRecibo.map((x) => <tr key={x.nombre}><td>{x.nombre}{x.chofer && <span className="ml-1 text-gray-500">(chofer)</span>}</td><td className="text-right">{pesos(x.neto)}</td><td className="text-right">{pesos(x.arch)}</td><td className="text-right">{pesos(x.neto - x.arch)}</td><td>{x.motivo}</td></tr>)}</tbody>
                <tfoot><tr className="font-medium"><td>Total</td><td className="text-right">{pesos(difRecibo.reduce((a, x) => a + x.neto, 0))}</td><td className="text-right">{pesos(difRecibo.reduce((a, x) => a + x.arch, 0))}</td><td className="text-right">{pesos(difRecibo.reduce((a, x) => a + x.neto - x.arch, 0))}</td><td /></tr></tfoot>
              </table>
            )}
          </details>
          <p className="mt-1 text-xs text-gray-500">Lo que falta pagar de cada uno: del recibo (el neto menos los adelantos y pagos sobre el recibo; incluye a los choferes), motivo «Haberes»; del Plus, motivo «Varios». En la ventana se elige a quiénes y cuánto (todo o un %): al bajar el archivo queda registrado como pago y lo que falta se recalcula para el próximo. El archivo de cada pago se puede volver a bajar desde «Pagos de este mes». Se sube en Cresium como «pago en lotes».</p>
          {sinCbu.length > 0 && <p className="mt-1 text-red-700">Sin CBU en la ficha (no van en el archivo): {sinCbu.join(", ")}. Cargalo en Empleados.</p>}
        </div>
      )}
      {/* FB-478: el SAC del Plus */}
      {tienePermiso(u, "sueldos.editar") && sac && (
        <form action={recalcularPlusAccion.bind(null, id)} className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <button className="btn-secundario">Recalcular el SAC del Plus</button>
          <label className="flex items-center gap-1 text-gray-600"><input type="checkbox" name="todos" value="1" /> también los cargados a mano</label>
          <span className="text-xs text-gray-500">SAC del Plus = la mitad del último Plus calculado de cada empleado (el de {etiquetaLiquidacion({ periodo: per.periodo, tipo: "MENSUAL" })} con su ajuste o, si ese mes todavía no está importado, el del último mes importado). Se recalcula solo si cambia ese Plus; se puede cambiar a mano.</span>
        </form>
      )}
      {/* FB-485: la liquidación final: de quiénes es la baja; el Plus se carga a mano */}
      {final && (
        <Aviso tipo="info">Liquidación final: los empleados de esta liquidación quedaron <b>dados de baja</b>{filas.length ? ` (${filas.map((f) => f.l.empleado.nombre).join(", ")})` : ""}. El Plus (lo que corresponda de los días trabajados) se carga a mano. Se descuentan los adelantos del mes. Si borrás esta liquidación, vuelven a quedar activos.
          {filas.some((f) => f.l.sinRecibo) && <span className="mt-1 block"><b>Pendiente:</b> falta importar la liquidación final del contador de {filas.filter((f) => f.l.sinRecibo).map((f) => f.l.empleado.nombre).join(", ")}. Importala en «Importar», con Recibo «Liquidación final (LF)» y este mes.</span>}
        </Aviso>
      )}
      {tienePermiso(u, "sueldos.editar") && !sac && !final && (
        <form action={recalcularPlusAccion.bind(null, id)} className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <button className="btn-secundario">Recalcular el Plus</button>
          <label className="flex items-center gap-1 text-gray-600"><input type="checkbox" name="todos" value="1" /> también los cargados a mano</label>
          <button className="btn-secundario" formAction={actualizarSueldosFijosAccion.bind(null, id)}>Actualizar sueldos fijos</button>
          <span className="text-xs text-gray-500">Plus del mes = Plus del mes anterior × (1 + % del convenio del mes). Los % se cargan en «Convenios del Plus».</span>
        </form>
      )}
      <TablaSueldos
        hoy={new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10)}
        cuentas={cuentas}
        puedePagar={tienePermiso(u, "sueldos.liquidar")}
        puedePlus={tienePermiso(u, "sueldos.editar")}
        pagar={pagarAccion.bind(null, id)}
        plus={Object.fromEntries(filas.map((f) => [f.l.id, cargarPlusAccion.bind(null, f.l.id, id)]))}
        ajuste={sac || final ? {} : Object.fromEntries(filas.map((f) => [f.l.id, cargarAjustePlusAccion.bind(null, f.l.id, id)]))}
        neto={sac || final ? {} : Object.fromEntries(filas.filter((f) => f.l.sinRecibo).map((f) => [f.l.id, cargarNetoAccion.bind(null, f.l.id, id)]))}
        filas={filas.map((f) => ({
          id: f.l.id, legajo: f.l.empleado.legajo ?? "", nombre: f.l.empleado.nombre, gremio: final && f.l.sinRecibo ? "Falta la liquidación final del contador" : sac && f.l.sinRecibo ? "Sin recibo de SAC · solo el SAC del Plus" : f.l.sinRecibo ? (f.l.empleado.equivalenteAId ? `Equivalente${f.l.empleado.soloPlus ? " por L2" : ""}${f.l.netoManual ? " · cargado a mano" : ""}` : f.l.empleado.soloPlus ? "Solo Plus (L2)" : `Sueldo fijo (sin recibo)${f.l.netoManual ? " · cargado a mano" : ""}`) : `${f.l.gremio ?? "Sin gremio"}${f.l.categoria ? ` · ${f.l.categoria}` : ""}`, area: AREAS_SUELDO[f.l.empleado.area] ?? f.l.empleado.area,
          neto: f.l.neto.toString(), sinRecibo: f.l.sinRecibo, plus: f.l.plus.toString(), ajustePlus: f.l.ajustePlus.toString(), cobraPlus: f.l.empleado.cobraPlus, plusManual: f.l.plusManual,
          plusInfo: !f.l.empleado.cobraPlus ? "no cobra Plus" : f.l.plusManual ? "cargado a mano" : final ? (f.l.soloBanco ? "" : "a mano") : f.l.plusAnterior !== null ? (sac ? `50 % de ${pesos(f.l.plusAnterior)}` : `${pesos(f.l.plusAnterior)} + ${Number(f.l.porcentajePlus ?? 0).toLocaleString("es-AR")} %${motivoPct(f) ? ` (${motivoPct(f)})` : ""}`) : f.l.soloBanco ? "" : sac ? "sin Plus calculado" : "sin mes anterior",
          adelantos: f.adelantos.toString(), aPagar: f.aPagar.toString(), pagado: f.pagado.toString(), saldo: f.saldo.toString(), saldoRecibo: f.pendiente.recibo.toString(), saldoPlus: f.pendiente.plus.toString(), estado: f.estado, soloBanco: f.l.soloBanco,
        }))}
      />
      <section className="tarjeta mt-5 p-4">
        <h2 className="mb-2 font-semibold">Pagos de este mes</h2>
        {!pagos.length ? <p className="text-sm text-gray-500">Todavía no hay pagos.</p> : (
          <table className="tabla text-sm">
            <thead><tr><th>Fecha</th><th>Desde</th><th>Detalle</th><th>Empleados</th><th className="text-right">Total</th><th /></tr></thead>
            <tbody>{pagos.map((p) => (
              <tr key={p.id} className={p.anulado ? "text-gray-400 line-through" : ""}>
                <td className="whitespace-nowrap">{fecha(p.fecha)}</td><td>{p.cuentaId ? nombresCuenta[p.cuentaId] ?? "—" : "Sin caja"}</td><td>{p.descripcion}</td>
                <td className="text-xs">
                  {/* FB-482: resumen breve; el detalle por empleado, desplegable */}
                  <span className="block text-sm">{resumenPago(p.items.map((i) => ({ sueldoEmpleadoId: i.sueldoEmpleadoId, importe: i.importe, concepto: i.concepto, nombre: i.sueldoEmpleado.empleado.nombre })), partesLinea, conImporte)}</span>
                  <details><summary className="cursor-pointer text-marca-700">Ver el detalle por empleado</summary>{p.items.map((i) => `${i.sueldoEmpleado.empleado.nombre} ${pesos(i.importe)}${i.concepto ? ` (${i.concepto === "PLUS" ? "Plus" : "recibo"})` : ""}`).join(" · ")}</details>
                  {/* FB-419: el archivo del banco de este pago, con lo que se pagó */}
                  {!p.anulado && tienePermiso(u, "sueldos.liquidar") && archivosDelPago(p)}
                </td>
                <td className="text-right font-medium">{pesos(p.total)}</td>
                <td className="no-underline">{p.anulado ? <Insignia color="red">Anulado</Insignia> : tienePermiso(u, "sueldos.anular") && (
                  <form action={anularPagoAccion.bind(null, p.id, volver)} className="flex gap-1"><input name="motivo" required placeholder="Motivo" className="input w-32 !py-1 text-xs" /><button className="text-xs text-red-700 hover:underline">Anular</button></form>
                )}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}
