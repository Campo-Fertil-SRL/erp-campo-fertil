import Link from "next/link";
import { Fragment } from "react";
import { prisma } from "@/lib/db";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { Encabezado } from "@/components/ui";
import { FormRapido } from "@/components/FormRapido";
import { LINEAS, amortizacionesVigentes, amortizacionDelMes, costoKmDelMes, resultadoCamiones } from "@/lib/costos/resultadoCamiones";
import { num, pesosEnteros } from "@/lib/formato";
import { Decimal } from "decimal.js";
import { guardarAmortizacionAccion, guardarCostoKmAccion } from "./acciones";
import { FilaDetalle } from "./FilaDetalle";
import { choferesDeCamiones, unidadesDeCamiones } from "@/lib/flota/choferCamion";

export const metadata = { title: "Resultado de camiones" };

const NOMBRE_MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const etiquetaMes = (m: string) => { const [y, mm] = m.split("-"); return `${NOMBRE_MES[Number(mm) - 1]} ${y.slice(2)}`; };
const mesDe = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

export default async function ResultadoCamiones({ searchParams }: { searchParams: Promise<{ desde?: string; hasta?: string; camion?: string; desglose?: string; pct?: string }> }) {
  const u = await requerirPermisoPagina("rentabilidad.ver");
  const sp = await searchParams;
  const hoy = new Date();
  const actual = mesDe(hoy);
  const hace5 = mesDe(new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 5, 1)));
  const desde = /^\d{4}-\d{2}$/.test(sp.desde ?? "") ? sp.desde! : hace5;
  const hasta = /^\d{4}-\d{2}$/.test(sp.hasta ?? "") && sp.hasta! >= desde ? sp.hasta! : actual < desde ? desde : actual;
  const camionId = /^\d+$/.test(sp.camion ?? "") ? Number(sp.camion) : null;
  const [camiones, r, amort] = await Promise.all([
    prisma.equipo.findMany({ where: { categoria: "CAMION" }, orderBy: [{ activo: "desc" }, { interno: "asc" }], select: { id: true, interno: true, patente: true, activo: true } }),
    resultadoCamiones(desde, hasta, camionId),
    amortizacionesVigentes(),
  ]);
  const costosKm = await prisma.costoKmEstimado.findMany({ orderBy: { desde: "desc" } }); // FB-155
  const puedeAmort = tienePermiso(u, "gastos_flota.crear");
  const camion = camiones.find((c) => c.id === camionId);
  const [choferCamion, unidad] = await Promise.all([choferesDeCamiones(camiones.map((c) => c.id)), unidadesDeCamiones(camiones.map((c) => c.id))]); // FB-133 / FB-146
  const nomCamion = (c: { id: number; interno: string; patente: string | null }) => `${c.interno} · ${unidad.get(c.id) ?? c.patente ?? ""}`;
  const inicioMes = new Date(`${actual}-01T00:00:00Z`);
  const desglose = sp.desglose === "1";
  const pct = sp.pct === "1"; // FB-170: % de cada gasto sobre la facturación del mes
  const linkDesglose = `/resultado-camiones?${new URLSearchParams({ desde, hasta, ...(camionId ? { camion: String(camionId) } : {}), ...(desglose ? {} : { desglose: "1" }), ...(pct ? { pct: "1" } : {}) })}`;
  const linkPct = `/resultado-camiones?${new URLSearchParams({ desde, hasta, ...(camionId ? { camion: String(camionId) } : {}), ...(desglose ? { desglose: "1" } : {}), ...(pct ? {} : { pct: "1" }) })}`;
  const porc = (v: Decimal, fact: Decimal) => (fact.gt(0) ? `${num(v.div(fact).mul(100).toDecimalPlaces(1).toString())} %` : "—");
  const sub = (v: Decimal) => <td className="text-right tabular-nums text-gray-600">{v.isZero() ? "—" : pesosEnteros(v.toString())}</td>;
  const cero = new Decimal(0);
  const col = (v: { toString(): string }, neg = false, mes?: string, fact?: Decimal) => <td key={mes} data-mes={mes} className={`text-right tabular-nums ${neg ? "text-red-700" : ""}`}>{pesosEnteros(v.toString())}{pct && fact && <div className="text-xs font-normal text-gray-600">{porc(new Decimal(v.toString()), fact)}</div>}</td>;

  return (
    <>
      <Encabezado titulo="Estado de resultados de camiones" subtitulo={camion ? `Camión ${nomCamion(camion)}${choferCamion.get(camion.id) ? ` · Chofer: ${choferCamion.get(camion.id)}` : ""}, mes a mes` : "Flota completa, mes a mes"} volver="/rentabilidad">
        <Link href={linkPct} className="btn-secundario">{pct ? "Ocultar % sobre facturación" : "Ver % sobre facturación"}</Link>
        <a href={`/api/resultado-camiones/pdf?${new URLSearchParams({ desde, hasta, ...(camionId ? { camion: String(camionId) } : {}), ...(desglose ? { desglose: "1" } : {}), ...(pct ? { pct: "1" } : {}) })}`} target="_blank" className="btn-secundario">Descargar PDF</a>
        {tienePermiso(u, "gastos_flota.crear") && <Link href="/importar/gastos-flota" className="btn-secundario">Importar gastos</Link>}
        {tienePermiso(u, "gastos_flota.crear") && <Link href="/gastos-flota/nuevo" className="btn-secundario">+ Gasto a mano</Link>}
        {tienePermiso(u, "km_equipos.ver") && <Link href="/km-equipos" className="btn-secundario">Km por mes</Link>}
      </Encabezado>

      <form className="tarjeta mb-4 flex flex-wrap items-end gap-3 p-4">
        <label className="block"><span className="etiqueta">Camión</span>
          <select name="camion" defaultValue={camionId ?? ""} className="input w-80">
            <option value="">Flota completa</option>
            {camiones.map((c) => <option key={c.id} value={c.id}>{nomCamion(c)}{choferCamion.get(c.id) ? ` — ${choferCamion.get(c.id)}` : ""}{c.activo ? "" : " (inactivo)"}</option>)}
          </select>
        </label>
        <label className="block"><span className="etiqueta">Desde</span><input type="month" name="desde" defaultValue={desde} className="input w-40" /></label>
        <label className="block"><span className="etiqueta">Hasta</span><input type="month" name="hasta" defaultValue={hasta} className="input w-40" /></label>
        <button className="btn-primario">Ver</button>
      </form>

      {r.ajustesSinClasificar > 0 && <div className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{r.ajustesSinClasificar} ajuste(s) de choferes del período sin clasificar: no entran al resultado. Elegí a qué van (liquidación del chofer o gastos de viaje) en <Link className="underline" href="/ajustes-choferes?ver=sin">Cuenta corriente → Ajustes</Link>.</div>}
      <div className="tarjeta mb-5 overflow-x-auto p-0">
        <table className="tabla">
          <thead>
            <tr><th className="sticky left-0 z-10 bg-white">Concepto</th>{r.meses.map((m) => <th key={m.mes} className="text-right">{etiquetaMes(m.mes)}</th>)}<th className="text-right">Total</th></tr>
          </thead>
          <tbody>
            {LINEAS.map(([k, nombre], i) => (
              <Fragment key={k}>
                {/* FB-151: clic en el renglón → popup con lo que lo compone */}
                <FilaDetalle linea={k} nombre={nombre} desde={desde} hasta={hasta} camionId={camionId} className={i === 0 ? "font-semibold text-marca-900" : ""}>
                  <td className="sticky left-0 z-10 whitespace-nowrap bg-white">
                    {i === 0 ? nombre : <span className="text-gray-700">− {nombre}</span>}
                    {k === "liquidacionChoferes" && <Link href={linkDesglose} className="ml-2 text-xs text-marca-700 hover:underline">{desglose ? "Ocultar desglose" : "Ver desglose"}</Link>}
                  </td>
                  {r.meses.map((m) => col(m.lineas[k], false, m.mes, i === 0 ? undefined : m.lineas.facturacion))}
                  {col(r.total.lineas[k], false, "total", i === 0 ? undefined : r.total.lineas.facturacion)}
                </FilaDetalle>
                {/* Desglose de la liquidación de choferes (FB-098): cuánto corresponde a cada chofer en cada mes */}
                {k === "liquidacionChoferes" && desglose && (
                  <>
                    {r.choferes.map((ch) => {
                      const t = r.total.choferes.get(ch.id)!;
                      return (
                        <tr key={ch.id} className="bg-marca-50/40 text-sm">
                          <td className="sticky left-0 z-10 whitespace-nowrap bg-marca-50 pl-8"><Link className="text-marca-700 hover:underline" href={`/cuenta-corriente-choferes?chofer=${ch.id}`}>{ch.nombre}</Link> <span className="text-xs text-gray-500">{[t.sueldo.gt(0) ? `incluye sueldo fijo ${pesosEnteros(t.sueldo.toString())}` : "", !t.ajustes.isZero() ? `ajustes ${pesosEnteros(t.ajustes.toString())}` : ""].filter(Boolean).join(" · ")}</span></td>
                          {r.meses.map((m) => { const x = m.choferes.get(ch.id); return <Fragment key={m.mes}>{sub(x ? x.comision.add(x.sueldo).add(x.ajustes) : cero)}</Fragment>; })}
                          {sub(t.comision.add(t.sueldo).add(t.ajustes))}
                        </tr>
                      );
                    })}
                  </>
                )}
              </Fragment>
            ))}
            <tr className="border-t-2 border-marca-700 font-semibold">
              <td className="sticky left-0 z-10 bg-white">Resultado</td>
              {r.meses.map((m) => col(m.resultado, m.resultado.isNegative(), m.mes, m.lineas.facturacion))}
              {col(r.total.resultado, r.total.resultado.isNegative(), "total", r.total.lineas.facturacion)}
            </tr>
            <tr className="text-xs text-gray-600">
              <td className="sticky left-0 z-10 bg-white">Margen sobre facturación</td>
              {[...r.meses, { mes: "total", ...r.total }].map((m) => <td key={m.mes} className="text-right">{m.lineas.facturacion.gt(0) ? `${num(m.resultado.div(m.lineas.facturacion).mul(100).toDecimalPlaces(1).toString())} %` : "—"}</td>)}
            </tr>
          </tbody>
          <tbody className="border-t-2 border-gray-200">
            <tr className="text-sm"><td className="sticky left-0 z-10 bg-white font-medium text-marca-800">Indicadores</td>{r.meses.map((m) => <td key={m.mes} />)}<td /></tr>
            <tr><td className="sticky left-0 z-10 bg-white text-gray-700">Viajes</td>{[...r.meses, { mes: "total", ...r.total }].map((m) => <td key={m.mes} className="text-right">{m.viajes}</td>)}</tr>
            <tr><td className="sticky left-0 z-10 bg-white text-gray-700">Km recorridos (total del mes)</td>{[...r.meses, { mes: "total", ...r.total }].map((m) => <td key={m.mes} className="text-right">{m.km ? num(m.km) : "—"}</td>)}</tr>
            <tr><td className="sticky left-0 z-10 bg-white text-gray-700">Km cargados (viajes)</td>{[...r.meses, { mes: "total", ...r.total }].map((m) => <td key={m.mes} className="text-right">{m.kmCargados ? num(m.kmCargados) : "—"}</td>)}</tr>
            <tr><td className="sticky left-0 z-10 bg-white text-gray-700">% km cargados</td>{[...r.meses, { mes: "total", ...r.total }].map((m) => <td key={m.mes} className="text-right">{m.pctCargados ? `${num(m.pctCargados.toString())} %` : "—"}</td>)}</tr>
            <tr><td className="sticky left-0 z-10 bg-white text-gray-700">Litros de gasoil</td>{[...r.meses, { mes: "total", ...r.total }].map((m) => <td key={m.mes} className="text-right">{m.km ? num(m.litros.toString()) : "—"}</td>)}</tr>
            <tr className="font-semibold"><td className="sticky left-0 z-10 bg-white">Litros / km</td>{[...r.meses, { mes: "total", ...r.total }].map((m) => <td key={m.mes} className="text-right">{m.litrosKm ? num(m.litrosKm.toString()) : "—"}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <p className="mb-6 text-xs text-gray-500">
        Tocá el importe de un mes para ver cómo está compuesto ese mes (el nombre del renglón o el total: todo el período). Facturación: viajes con camión propio a clientes que no son Campo Fértil. Liquidación choferes: comisión de cada viaje (también los internos) y sueldo fijo del mes repartido según los viajes del chofer.
        Mantenimientos (service): los cargados en Flota (repuestos y mano de obra o servicio completo) más el service estimado por km, si hay. Cubiertas: las reales (compra al instalarlas, reparaciones y recapados) más las estimadas por km, si hay. Los gastos de un acoplado van al tractor con el que viajó ese mes.
        Km cargados: suma de los km cargados de los viajes del mes (o los reales, si el viaje no los tiene); % km cargados = km cargados ÷ km recorridos.
        Litros/km: litros cargados ÷ km del mes. Los km son los informados en «Km por mes» (Flota); si un camión no los tiene en ese mes, salen del odómetro de las cargas de combustible.
      </p>

      <section className="tarjeta p-4">
        <h2 className="mb-1 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Amortizaciones</h2>
        <p className="mb-3 text-sm text-gray-600">Valor mensual de cada camión desde el mes que elijas: se repite la cantidad de meses indicada o, si la dejás vacía, todos los meses hasta que cargues uno nuevo (los meses anteriores no cambian). Para dejar de amortizar, cargá 0.</p>
        {puedeAmort && (
          <div className="mb-3 rounded-md border border-dashed border-marca-300 p-3">
            <FormRapido accion={guardarAmortizacionAccion} boton="Guardar" campos={[
              { nombre: "equipoId", etiqueta: "Camión", tipo: "opcion", requerido: true, opciones: amort.map((c) => ({ valor: String(c.id), etiqueta: nomCamion(c) })), ancho: "w-56" },
              { nombre: "desde", etiqueta: "Desde el mes", tipo: "mes", requerido: true, valor: actual, ancho: "w-44" },
              { nombre: "valor", etiqueta: "Valor mensual ($)", tipo: "numero", requerido: true, ancho: "w-40" },
              { nombre: "cuotas", etiqueta: "Cantidad de meses (opcional)", tipo: "numero", ancho: "w-48" },
            ]} />
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="tabla [&_tbody_td]:py-3 [&_tbody_tr]:border-b [&_tbody_tr]:border-gray-200">
            <thead><tr><th>Camión</th><th className="text-right">Este mes</th><th>Historial</th></tr></thead>
            <tbody>
              {amort.map((c) => (
                <tr key={c.id}>
                  <td className="font-medium">{nomCamion(c)}<div className="whitespace-nowrap text-xs font-normal text-gray-600">{choferCamion.get(c.id) ?? "Sin chofer asignado"}</div></td>
                  <td className="text-right">{c.historial.length ? pesosEnteros(amortizacionDelMes(c.historial, inicioMes).toString()) : <span className="text-xs text-gray-500">sin cargar</span>}</td>
                  <td className="text-xs text-gray-600">{c.historial.map((h) => `desde ${etiquetaMes(mesDe(h.desde))}: ${pesosEnteros(h.valorMensual.toString())}${h.cuotas ? ` × ${h.cuotas} mes(es)` : ""}`).join(" · ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* FB-155: service y cubiertas estimados por km, hasta tener el dato real */}
      <section className="tarjeta mt-5 p-4">
        <h2 className="mb-1 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Service y cubiertas por km (estimado)</h2>
        <p className="mb-3 text-sm text-gray-600">Valor general en $ por km, para todos los camiones, desde el mes que elijas: cada mes suma km del mes («Km por mes» o el odómetro) × $/km en «Mantenimientos (service)» o en «Cubiertas». Sirve hasta tener el dato real: desde el mes en que cargues los reales, cargá 0 (los meses anteriores no cambian).</p>
        {puedeAmort && (
          <div className="mb-3 rounded-md border border-dashed border-marca-300 p-3">
            <FormRapido accion={guardarCostoKmAccion} boton="Guardar" campos={[
              { nombre: "tipo", etiqueta: "Qué es", tipo: "opcion", requerido: true, opciones: [{ valor: "SERVICE", etiqueta: "Service (mantenimiento)" }, { valor: "CUBIERTAS", etiqueta: "Cubiertas" }], ancho: "w-56" },
              { nombre: "desde", etiqueta: "Desde el mes", tipo: "mes", requerido: true, valor: actual, ancho: "w-44" },
              { nombre: "valor", etiqueta: "$ por km", tipo: "numero", requerido: true, ancho: "w-40" },
            ]} />
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {([["SERVICE", "Service"], ["CUBIERTAS", "Cubiertas"]] as const).map(([tipo, nombre]) => {
            const regs = costosKm.filter((c) => c.tipo === tipo);
            return (
              <div key={tipo}>
                <p className="mb-1 text-sm font-semibold">{nombre}: {regs.length ? <>este mes <b>$ {num(costoKmDelMes(regs, inicioMes).toString())}/km</b></> : <span className="font-normal text-gray-500">sin cargar</span>}</p>
                <p className="text-xs text-gray-600">{regs.map((r) => `desde ${etiquetaMes(mesDe(r.desde))}: $ ${num(r.valor.toString())}/km`).join(" · ") || "—"}</p>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}
