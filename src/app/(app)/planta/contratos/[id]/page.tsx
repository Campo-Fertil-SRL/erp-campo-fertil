import Link from "next/link";
import type { Decimal } from "decimal.js";
import { notFound } from "next/navigation";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado, Insignia, Kpi, Vacio } from "@/components/ui";
import { fecha, pesos, pesosEnteros, tn } from "@/lib/formato";
import { numeroEgreso } from "@/lib/planta/egresos";
import { CONCEPTOS_GASTO_COMPRADOR, ctgPendientesLiquidar, facturaDeLiquidacion, gastosComprador, nombreConceptoGasto, resumenContratos } from "@/lib/planta/contratos";
import { FormLiquidacion, type InicialLiquidacion } from "./ElegirCtg";
import { agregarFijacionAccion, anularContratoAccion, anularLiquidacionAccion, cancelarSaldoAccion, guardarLiquidacionAccion, quitarFijacionAccion, reabrirSaldoAccion, desaplicarEgresoAccion } from "../acciones";

const MSJ: Record<string, string> = { "liquidacion-modificada": "Liquidación modificada: se volvió a calcular con los datos nuevos.", creado: "Contrato guardado.", editado: "Cambios guardados.", anulado: "Contrato anulado.", fijado: "Fijación agregada.", quitada: "Fijación quitada.", cancelado: "Saldo cancelado: el contrato queda con lo entregado.", reabierto: "Saldo reabierto.", liquidacion: "Liquidación del comprador guardada.", liquidacionAnulada: "Liquidación anulada.", desaplicado: "El egreso se quitó del contrato: quedó pendiente de aplicar." };
const ESTADO = { VIGENTE: ["blue", "Vigente"], CUMPLIDO: ["green", "Cumplido"], VENCIDO: ["amber", "Vencido con saldo"], ANULADO: ["red", "Anulado"], SALDO_CANCELADO: ["gray", "Saldo cancelado"] } as const;

type Num = { toString(): string };
const coma2 = (v: unknown) => String(v ?? "").replace(".", ",");
/** FB-460: los datos de una liquidación cargada, para abrirla en el formulario y modificarla. */
function inicialLiquidacion(l: { fecha: Date; numero: string | null; observaciones: string | null; toneladas: Num | null; precioTn: Num | null; monedaPrecio: string | null; cotizacion: Num | null; comisionPct: Num | null; descComercialTn: Num | null; paritariaTn: Num | null; paritariaEnPrecio: boolean; factorTn: Num | null; fleteTn: Num | null; ivaPct: Num | null; deducciones: Num | null; detalleDeducciones: string | null; deduccionesDetalle: unknown; ajusteRedondeo: Num | null; detalleServicios: unknown; gastos: { concepto: string; importe: Num; moneda: string; detalle: string | null }[]; aplicaciones: { egresoId: number; toneladas: Num }[] }): InicialLiquidacion {
  const coma = (v: unknown) => (v === null || v === undefined ? "" : String(Number(v)).replace(".", ","));
  const precio = Number(l.precioTn ?? 0), desc = Number(l.descComercialTn ?? 0), par = Number(l.paritariaTn ?? 0);
  const sub = precio - desc - (l.paritariaEnPrecio ? par : 0);
  const tns = Object.fromEntries(l.aplicaciones.map((a) => [a.egresoId, coma(a.toneladas)]));
  const sumaCtg = l.aplicaciones.reduce((a, q) => a + Number(q.toneladas), 0);
  return {
    fecha: l.fecha.toISOString().slice(0, 10), numero: l.numero ?? "", observaciones: l.observaciones ?? "", tns,
    totalTn: l.toneladas !== null && Math.abs(Number(l.toneladas) - sumaCtg) > 0.0005 ? coma(l.toneladas) : null,
    precio: coma(l.precioTn), moneda: l.monedaPrecio === "ARS" ? "ARS" : "USD", cotizacion: coma(l.cotizacion),
    comisionPct: l.comisionPct ? coma(l.comisionPct) : desc && precio ? coma(Math.round((desc / precio) * 10000) / 100) : "",
    paritariaTn: coma(l.paritariaTn), factorPct: l.factorTn && sub > 0 ? coma(Math.round((100 - (Number(l.factorTn) / sub) * 100) * 100) / 100) : "",
    fleteTn: coma(l.fleteTn), ivaPct: coma(l.ivaPct), deducciones: coma(l.deducciones), detalleDeducciones: l.detalleDeducciones ?? "", ajuste: coma(l.ajusteRedondeo),
    deduccionesItems: (Array.isArray(l.deduccionesDetalle) ? (l.deduccionesDetalle as { concepto: string; importe: string; ivaPct?: string }[]) : []).map((z) => ({ concepto: z.concepto, importe: coma(z.importe), ivaPct: z.ivaPct ? coma(z.ivaPct) : "" })),
    servicios: (Array.isArray(l.detalleServicios) ? (l.detalleServicios as { servicioId: number }[]) : []).map((z) => z.servicioId),
    gastos: Object.fromEntries(l.gastos.map((g) => [g.concepto, { importe: coma(g.importe), moneda: g.moneda, detalle: g.detalle ?? "" }])),
  };
}

export default async function FichaContrato({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string; liquidar?: string; modificar?: string }> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const id = Number((await params).id);
  const sp = await searchParams;
  const [c] = Number.isInteger(id) ? await resumenContratos({ id }) : [];
  if (!c) notFound();
  const [x, egresos] = await Promise.all([
    prisma.contratoCereal.findUnique({ where: { id }, include: { fijaciones: { orderBy: [{ fecha: "asc" }, { id: "asc" }] }, liquidaciones: { include: { gastos: true, aplicaciones: { select: { egresoId: true, toneladas: true } } }, orderBy: [{ fecha: "asc" }, { id: "asc" }] } } }),
    prisma.egresoPlanta.findMany({ where: { id: { in: c.entregas.map((e) => e.egresoId) } }, select: { id: true, destino: true, ctg: true, cartaPorte: true, titular: { select: { razonSocial: true } } } }),
  ]);
  const eg = new Map(egresos.map((e) => [e.id, e]));
  // FB-397: CTG pendientes de liquidar (primero las de este comprador) y lo ya liquidado
  // FB-460: «?modificar=<id>»: la liquidación que se modifica (sus CTG cuentan como pendientes y el formulario la trae)
  const mod = sp.modificar && /^\d+$/.test(sp.modificar) ? (x?.liquidaciones ?? []).find((l) => l.id === Number(sp.modificar) && !l.anulada) ?? null : null;
  const pendientes = x ? await ctgPendientesLiquidar(x.productoId, x.compradorId, mod?.id) : [];
  // FB-405: lo que le queda al contrato para liquidar: lo pactado menos lo liquidado y lo aplicado sin liquidar; si se
  // elige una CTG aplicada sin liquidar a este contrato, esa parte se libera (la aplicación vieja se reemplaza)
  const apsContrato = await prisma.aplicacionContrato.findMany({ where: { contratoId: id }, select: { egresoId: true, toneladas: true, liquidacionId: true } });
  const saldoLiquidar = Math.max(0, Number(c.pactado) - apsContrato.filter((q) => !mod || q.liquidacionId !== mod.id).reduce((a, q) => a + Number(q.toneladas), 0));
  const legadoAqui = new Map<number, number>();
  for (const q of apsContrato) if (q.liquidacionId === null) legadoAqui.set(q.egresoId, (legadoAqui.get(q.egresoId) ?? 0) + Number(q.toneladas));
  const delCliente = pendientes.filter((p) => p.mismoComprador).reduce((a, p) => a + Number(p.pendiente), 0);
  const liquidadas = (x?.liquidaciones ?? []).filter((l) => !l.anulada).reduce((a, l) => a + Number(l.toneladas ?? 0), 0);
  const egresosLiquidados = new Set((x?.liquidaciones ?? []).filter((l) => !l.anulada).flatMap((l) => l.aplicaciones.map((a) => a.egresoId)));
  const gastos = (await gastosComprador([id])).get(id);
  // FB-424: servicios del comprador de cada CTG pendiente (se cargan en el egreso)
  const srvs = await prisma.servicioEgreso.findMany({ where: { egresoId: { in: pendientes.map((p) => p.id) } }, orderBy: { id: "asc" } });
  // FB-425: precio de las fijaciones (promedio ponderado, si son de una sola moneda) y dólar divisa de los últimos meses
  const fijs = x?.fijaciones ?? [];
  // FB-462: al liquidar solo se ofrecen las fijaciones con toneladas pendientes de liquidar. Lo liquidado se descuenta de
  // las fijaciones del mismo precio y moneda, en orden de fecha (la liquidación que se modifica no cuenta)
  const liquidadoA = new Map<string, number>();
  for (const l of (x?.liquidaciones ?? []).filter((l) => !l.anulada && l.id !== mod?.id && l.toneladas && l.precioTn)) {
    const k = `${l.monedaPrecio}|${Number(l.precioTn)}`;
    liquidadoA.set(k, (liquidadoA.get(k) ?? 0) + Number(l.toneladas));
  }
  const fijsPendientes = fijs.map((f) => {
    const k = `${f.moneda}|${Number(f.precio)}`, usado = Math.min(Number(f.toneladas), liquidadoA.get(k) ?? 0);
    liquidadoA.set(k, (liquidadoA.get(k) ?? 0) - usado);
    return { id: f.id, fecha: fecha(f.fecha), toneladas: Math.round((Number(f.toneladas) - usado) * 1000) / 1000, precio: Number(f.precio), moneda: f.moneda };
  }).filter((f) => f.toneladas > 0.0005);
  const monedasFij = [...new Set(fijs.map((f) => f.moneda))];
  const tnFij = fijs.reduce((a, f) => a + Number(f.toneladas), 0);
  const precioFijado = fijs.length && monedasFij.length === 1 && tnFij > 0 ? { precio: Math.round((fijs.reduce((a, f) => a + Number(f.precio) * Number(f.toneladas), 0) / tnFij) * 100) / 100, moneda: monedasFij[0], detalle: fijs.map((f) => `${(Number(f.toneladas)).toLocaleString("es-AR", { maximumFractionDigits: 3 })} t a ${f.moneda === "USD" ? "US$" : "$"} ${Number(f.precio).toLocaleString("es-AR")}`).join(" · ") } : null;
  const cotsDolar = await prisma.cotizacion.findMany({ where: { tipo: { in: ["DOLAR_DIVISA_COMPRA", "DOLAR_DIVISA"] }, fecha: { gte: new Date(Date.now() - 400 * 86400000) } }, select: { tipo: true, fecha: true, valor: true } });
  const porDia = new Map<string, { fecha: string; compra: number | null; venta: number | null }>();
  for (const q of cotsDolar) { const k = q.fecha.toISOString().slice(0, 10), d0 = porDia.get(k) ?? { fecha: k, compra: null, venta: null }; if (q.tipo === "DOLAR_DIVISA_COMPRA") d0.compra = Number(q.valor); else d0.venta = Number(q.valor); porDia.set(k, d0); }
  // FB-443: las condiciones de la última liquidación de este comprador (comisión, factor, flete, IVA), para no volver a escribirlas
  const ultLiq = x ? await prisma.liquidacionContrato.findFirst({ where: { anulada: false, toneladas: { not: null }, contrato: { compradorId: x.compradorId } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], select: { fecha: true, numero: true, precioTn: true, comisionPct: true, comisionBase: true, factorTn: true, descComercialTn: true, paritariaTn: true, paritariaEnPrecio: true, fleteTn: true, ivaPct: true } }) : null;
  const coma = (v: { toString(): string } | null | undefined) => (v == null ? "" : v.toString().replace(".", ","));
  const condiciones = ultLiq ? {
    // la comisión como % del precio (si se cargó como monto, se pasa a %)
    comisionPct: ultLiq.comisionPct ? coma(Number(ultLiq.comisionPct)) : ultLiq.descComercialTn && ultLiq.precioTn && Number(ultLiq.precioTn) > 0 ? coma(Math.round((Number(ultLiq.descComercialTn) / Number(ultLiq.precioTn)) * 10000) / 100) : "",
    paritariaTn: coma(ultLiq.paritariaTn ? Number(ultLiq.paritariaTn) : null), fleteTn: coma(ultLiq.fleteTn), ivaPct: coma(ultLiq.ivaPct),
    // el factor guardado es el importe por t: se vuelve a pasar a % (FB-457: sobre el subtotal, ya sin la paritaria)
    factorPct: (() => {
      const sub = Number(ultLiq.precioTn ?? 0) - Number(ultLiq.descComercialTn ?? 0) - (ultLiq.paritariaEnPrecio ? Number(ultLiq.paritariaTn ?? 0) : 0);
      return ultLiq.factorTn && sub > 0 ? coma(Math.round((100 - (Number(ultLiq.factorTn) / sub) * 100) * 100) / 100) : "";
    })(),
    desde: `${ultLiq.numero ? `N° ${ultLiq.numero}` : "sin N°"} del ${fecha(ultLiq.fecha)}`,
  } : null;
  const fechaFij = new Map((x?.fijaciones ?? []).map((f) => [f.id, fecha(f.fecha)]));
  const anulado = c.estado === "ANULADO";
  const puede = !anulado && tienePermiso(u, "planta.editar");
  const puedeAplicar = tienePermiso(u, "planta.editar"); // FB-289
  const fijo = !!x?.precioFijo; // FB-249: precio fijo: se cambia editando el contrato
  const hoy = new Date().toISOString().slice(0, 10);
  return (
    <>
      <Encabezado titulo={`Contrato ${c.numero}`} subtitulo={`${fecha(c.fecha)} · ${c.cereal} · ${c.comprador}${c.razonSocial ? ` · vende ${c.razonSocial}` : ""}`} volver="/planta/contratos">
        <span className="self-center"><Insignia color={ESTADO[c.estado][0]}>{ESTADO[c.estado][1]}</Insignia></span>
        {puede && <Link href={`/planta/contratos/${c.id}/editar`} className="btn-secundario">Editar</Link>}
      </Encabezado>
      {sp.ok && MSJ[sp.ok] && <Aviso>{MSJ[sp.ok]}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      {/* FB-259: saldo cancelado */}
      {c.cancelado.gt(0) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-gray-300 bg-gray-50 px-3 py-2 text-sm">
          <span>Saldo cancelado el {c.fechaCancelacion ? fecha(c.fechaCancelacion) : "—"}: <b>{tn(c.cancelado)} t</b> que ya no se esperan{c.motivoCancelacion ? ` — ${c.motivoCancelacion}` : ""}. El contrato queda con lo entregado.</span>
          {puede && <form action={reabrirSaldoAccion.bind(null, c.id)}><button className="btn-secundario !py-1 text-xs">Reabrir saldo</button></form>}
        </div>
      )}
      {anulado && <Aviso tipo="info">Anulado: {x?.motivoAnulacion}. Sus entregas quedan pendientes de aplicar.</Aviso>}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
        <Kpi titulo="Pactado" valor={`${tn(c.pactado)} t`}{...(c.cancelado.gt(0) ? { detalle: `de ${tn(c.pactadoOriginal)} t: ${tn(c.cancelado)} t de saldo cancelado` } : {})} detalle={c.entregaHasta ? `Entrega hasta el ${fecha(c.entregaHasta)}` : undefined} />
        <Kpi titulo="Liquidado" valor={`${tn(liquidadas)} t`} detalle={`${tn(c.entregado)} t aplicadas en ${c.entregas.length} CTG`} />
        <Kpi titulo="Pendiente de liquidar" valor={`${tn(delCliente)} t`} detalle={`Entregadas a ${c.comprador} sin liquidar`} />
        <Kpi titulo="Saldo a entregar" valor={`${tn(c.saldo)} t`} />
        <Kpi titulo="Fijado" valor={`${tn(c.fijado)} t`} detalle={c.sinFijar.gt(0) ? `${tn(c.sinFijar)} t a fijar` : "Todo fijado"} />
        <Kpi titulo="Valor de lo entregado" valor={pesosEnteros(c.valorEntregadoArs.add(c.valorEstimadoArs))}
          detalle={c.faltaCotizacion ? "Falta la cotización del cereal para estimar lo sin fijar" : c.valorEstimadoArs.gt(0) ? `${pesosEnteros(c.valorEstimadoArs)} estimado (sin fijar, cotización de hoy)` : undefined} />
        {/* FB-261: gastos que cobra el comprador y valor neto */}
        <Kpi titulo="Neto (menos gastos del comprador)" valor={pesosEnteros(c.valorEntregadoArs.add(c.valorEstimadoArs).sub(gastos?.ars ?? 0))}
          detalle={gastos ? `${pesosEnteros(gastos.ars)} de gastos del comprador${gastos.faltaDolar ? " (falta el dólar de alguna liquidación)" : ""}` : "Sin liquidaciones del comprador"} />
      </div>
      {(x?.destino || x?.corredor || x?.observaciones) && <p className="mb-4 text-sm text-gray-700">{[x?.destino && `Destino: ${x.destino}`, x?.corredor && `Corredor: ${x.corredor}`, x?.observaciones].filter(Boolean).join(" · ")}</p>}

      <h2 className="mb-2 font-semibold">{fijo ? "Precio fijo del contrato" : "Fijaciones de precio (a fijar)"}</h2>
      <div className="tarjeta mb-4 overflow-x-auto p-0">
        {!x?.fijaciones.length ? <div className="p-4"><Vacio>A fijar: todavía no tiene precio.</Vacio></div> : (
          <table className="tabla text-sm">
            <thead><tr><th>Fecha</th><th className="text-right">Toneladas</th><th className="text-right">Precio por t</th><th className="text-right">Entregado</th><th className="text-right">Falta entregar</th><th>Observaciones</th>{puede && !fijo && <th />}</tr></thead>
            <tbody>{x.fijaciones.map((f) => (
              <tr key={f.id}>
                <td>{fecha(f.fecha)}</td><td className="text-right">{tn(f.toneladas)}</td>
                <td className="text-right">{f.moneda === "USD" ? `US$ ${Number(f.precio).toLocaleString("es-AR", { maximumFractionDigits: 2 })}` : pesos(f.precio)}</td>
                {/* FB-252: cuánto de esta fijación ya se entregó */}
                <td className="text-right">{tn(c.porFijacion.get(f.id)?.entregado ?? 0)}</td>
                <td className={`text-right ${c.porFijacion.get(f.id)?.falta.gt(0) ? "font-medium" : "text-gray-400"}`}>{tn(c.porFijacion.get(f.id)?.falta ?? f.toneladas)}</td>
                <td className="text-xs">{f.observaciones ?? ""}</td>
                {puede && !fijo && <td className="text-right"><form action={quitarFijacionAccion.bind(null, f.id)}><button className="text-xs text-red-700 hover:underline">Quitar</button></form></td>}
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {fijo && <p className="mb-6 text-xs text-gray-600">Para cambiar el precio, editá el contrato.</p>}
      {puede && !fijo && c.sinFijar.gt(0) && (
        <form action={agregarFijacionAccion.bind(null, c.id)} className="tarjeta mb-6 flex flex-wrap items-end gap-2 p-4">
          <label className="block"><span className="etiqueta">Fecha</span><input type="date" name="fecha" defaultValue={hoy} className="input" required /></label>
          <label className="block"><span className="etiqueta">Toneladas (quedan {tn(c.sinFijar)})</span><input name="toneladas" inputMode="decimal" className="input w-36" required /></label>
          <label className="block"><span className="etiqueta">Precio por tonelada</span><input name="precio" inputMode="decimal" className="input w-36" required /></label>
          <label className="block"><span className="etiqueta">Moneda</span><select name="moneda" className="input w-auto"><option value="USD">Dólares</option><option value="ARS">Pesos</option></select></label>
          <label className="block flex-1"><span className="etiqueta">Observaciones</span><input name="observaciones" className="input" /></label>
          <button className="btn-primario">Fijar precio</button>
        </form>
      )}

      {/* FB-261: liquidaciones del comprador con sus gastos */}
      <h2 id="liquidaciones" className="mb-2 scroll-mt-20 font-semibold">Liquidaciones del comprador (lo liquidado y los gastos que cobra)</h2>
      <div className="tarjeta mb-4 overflow-x-auto p-0">
        {!x?.liquidaciones.length ? <div className="p-4"><Vacio>Todavía no hay liquidaciones del comprador.</Vacio></div> : (
          <table className="tabla text-sm">
            <thead><tr><th>Fecha</th><th>N°</th><th>Liquidado (t × precio)</th><th className="text-right" title="Toneladas × precio por t (el ingreso de la cosecha); abajo, como el papel del comprador">Liquidado ($)</th><th>Gastos</th><th className="text-right">Total gastos</th><th>Observaciones</th>{puede && <th />}</tr></thead>
            <tbody>{x.liquidaciones.map((l) => {
              const tot = (m: string) => l.gastos.filter((g) => g.moneda === m).reduce((a, g) => a + Number(g.importe), 0);
              return (
                <tr key={l.id} className={l.anulada ? "opacity-50 line-through" : ""}>
                  <td className="whitespace-nowrap">{fecha(l.fecha)}</td><td>{l.numero ?? "—"}{l.aplicaciones.length > 0 && <span className="block text-xs text-gray-500">{l.aplicaciones.length} CTG · {tn(l.aplicaciones.reduce((a, q) => a + Number(q.toneladas), 0))} t</span>}</td>
                  <td className="whitespace-nowrap text-xs">{l.toneladas ? <>{Number(l.toneladas).toLocaleString("es-AR", { maximumFractionDigits: 3 })} t × {l.monedaPrecio === "USD" ? "US$" : "$"} {Number(l.precioTn).toLocaleString("es-AR", { maximumFractionDigits: 2 })}{l.monedaPrecio === "USD" && l.cotizacion ? <span className="block text-gray-500">dólar divisa $ {Number(l.cotizacion).toLocaleString("es-AR")}</span> : null}</> : "—"}</td>
                  <td className="whitespace-nowrap text-right">{l.importeBruto ? pesos(l.importeBruto) : "—"}
                    {/* FB-424: como el papel del comprador */}
                    {/* FB-457: precio − comisión − paritaria = subtotal − factor − flete = total de la operación; + IVA = importe bruto; − deducciones = total a cobrar */}
                    {l.paritariaEnPrecio && l.netoPagar ? (() => {
                      const mo = l.monedaPrecio === "USD" ? "US$" : "$", n = (v: unknown) => Number(v ?? 0).toLocaleString("es-AR", { maximumFractionDigits: 2 });
                      const sub = Number(l.precioTn ?? 0) - Number(l.descComercialTn ?? 0) - Number(l.paritariaTn ?? 0);
                      const total = Number(l.netoPagar) + Number(l.deducciones ?? 0) + Number(l.serviciosDescontados ?? 0) - Number(l.iva ?? 0) - Number(l.ajusteRedondeo ?? 0);
                      return (
                        <span className="block text-xs text-gray-500">
                          {mo} {n(l.precioTn)}{l.descComercialTn ? ` − comisión${l.comisionPct ? ` ${n(l.comisionPct)} %` : ""} ${n(l.descComercialTn)}` : ""}{l.paritariaTn ? ` − paritaria ${n(l.paritariaTn)}` : ""} = subtotal {mo} {n(sub)}{l.factorTn ? ` − factor ${n(l.factorTn)}` : ""}{l.fleteTn ? ` − flete $ ${n(l.fleteTn)}` : ""} por t
                          <span className="block text-gray-900">Total de la operación {pesos(total)} + IVA {pesos(l.iva ?? 0)} = importe bruto {pesos(total + Number(l.iva ?? 0))}{l.serviciosDescontados ? ` − servicios ${pesos(l.serviciosDescontados)}` : ""}{l.deducciones ? ` − deducciones ${pesos(l.deducciones)}${Array.isArray(l.deduccionesDetalle) && l.deduccionesDetalle.length ? ` (${(l.deduccionesDetalle as { concepto: string; importe: string; ivaPct?: string; iva?: string }[]).map((z) => `${z.concepto} ${pesos(z.importe)}${z.iva ? ` + IVA ${coma2(z.ivaPct)} % ${pesos(z.iva)}` : ""}`).join(" · ")})` : l.detalleDeducciones ? ` (${l.detalleDeducciones})` : ""}` : ""}{l.ajusteRedondeo ? ` ${Number(l.ajusteRedondeo) > 0 ? "+" : "−"} redondeo ${pesos(Math.abs(Number(l.ajusteRedondeo)))}` : ""} = <b>total a cobrar {pesos(l.netoPagar)}</b></span>
                        </span>
                      );
                    })() : <>
                      {(l.factorTn || l.fleteTn || l.descComercialTn) && <span className="block text-xs text-gray-500">precio − {[l.descComercialTn ? `comisión ${l.comisionPct ? `${Number(l.comisionPct).toLocaleString("es-AR")} % ` : ""}(${l.monedaPrecio === "USD" ? "US$" : "$"} ${Number(l.descComercialTn).toLocaleString("es-AR", { maximumFractionDigits: 2 })})` : null, l.factorTn ? `factor ${l.monedaPrecio === "USD" ? "US$" : "$"} ${Number(l.factorTn).toLocaleString("es-AR", { maximumFractionDigits: 2 })}` : null, l.fleteTn ? `flete $ ${Number(l.fleteTn).toLocaleString("es-AR")}` : null].filter(Boolean).join(" − ")} por t</span>}
                      {l.netoPagar && <span className="block text-xs">+ IVA {pesos(l.iva ?? 0)}{l.serviciosDescontados ? ` − servicios${l.paritariaTn ? ` (con paritaria ${l.monedaPrecio === "USD" ? "US$" : "$"} ${Number(l.paritariaTn).toLocaleString("es-AR")} por t)` : ""} ${pesos(l.serviciosDescontados)}` : ""}{l.deducciones ? ` − ${pesos(l.deducciones)}${l.detalleDeducciones ? ` (${l.detalleDeducciones})` : ""}` : ""} = <b>neto {pesos(l.netoPagar)}</b></span>}
                    </>}
                    {/* FB-440: servicios de las CTG descontados en la liquidación */}
                    {Array.isArray(l.detalleServicios) && l.detalleServicios.length > 0 && <span className="block text-xs text-gray-500">Servicios descontados: {(l.detalleServicios as { concepto: string; ars: string }[]).map((z) => `${nombreConceptoGasto(z.concepto)} ${pesos(z.ars)}`).join(" · ")}</span>}
                  </td>
                  <td className="text-xs">{l.gastos.map((g) => <div key={g.id}>{nombreConceptoGasto(g.concepto)}: {g.moneda === "USD" ? `US$ ${Number(g.importe).toLocaleString("es-AR", { maximumFractionDigits: 2 })}` : pesos(g.importe)}{g.detalle ? ` · ${g.detalle}` : ""}</div>)}</td>
                  <td className="whitespace-nowrap text-right font-medium">{[tot("ARS") ? pesos(tot("ARS")) : null, tot("USD") ? `US$ ${tot("USD").toLocaleString("es-AR", { maximumFractionDigits: 2 })}` : null].filter(Boolean).join(" + ")}</td>
                  <td className="text-xs">{l.anulada ? `Anulada: ${l.motivoAnulacion ?? ""}` : l.observaciones ?? ""}</td>
                  {puede && <td className="text-right">{!l.anulada && (<>
                    {/* FB-460: modificar la liquidación (se vuelve a calcular en el mismo registro) */}
                    <Link className="mb-1 block text-xs text-marca-700 underline" href={`/planta/contratos/${c.id}?modificar=${l.id}#liquidar`}>Modificar</Link>
                    <details className="text-xs"><summary className="cursor-pointer text-red-700">Anular</summary>
                      <form action={anularLiquidacionAccion.bind(null, l.id, c.id)} className="mt-1 flex gap-1"><input name="motivo" required placeholder="Motivo" className="input !py-1 text-xs" /><button className="btn-peligro !py-1 text-xs">Anular</button></form>
                    </details>
                  </>)}</td>}
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </div>
      {puede && (
        <details id="liquidar" className="tarjeta mb-6 p-4" open={sp.liquidar === "1" || !!mod}>
          <summary className="cursor-pointer font-medium text-marca-700">{mod ? `Modificar la liquidación ${mod.numero ? `N° ${mod.numero}` : "sin N°"} del ${fecha(mod.fecha)}` : "+ Cargar liquidación del comprador"}</summary>
          {mod && <p className="mt-2 text-sm text-gray-600">Cambiá lo que haga falta y guardá: se vuelve a calcular en la misma liquidación (lo anterior queda en la auditoría). <Link className="text-marca-700 underline" href={`/planta/contratos/${c.id}`}>Cancelar</Link></p>}
          <form key={mod?.id ?? "nueva"} action={guardarLiquidacionAccion.bind(null, c.id)} className="mt-3">
            {mod && <input type="hidden" name="reemplaza" value={mod.id} />}
            <FormLiquidacion saldo={saldoLiquidar} hoy={hoy} conceptos={CONCEPTOS_GASTO_COMPRADOR} precioFijado={precioFijado} fijaciones={fijsPendientes} dolares={[...porDia.values()]} condiciones={mod ? null : condiciones} inicial={mod ? inicialLiquidacion(mod) : null} ctgs={pendientes.map((p) => ({
              servicios: srvs.filter((q) => q.egresoId === p.id).map((q) => ({ id: q.id, concepto: q.concepto, nombre: nombreConceptoGasto(q.concepto), importe: Number(q.importe), moneda: q.moneda, detalle: mod && q.factura === facturaDeLiquidacion(mod) ? "" : q.factura ?? "" })),
              id: p.id, numero: numeroEgreso(p.numero), fecha: fecha(p.fecha), ctg: [p.cartaPorte, p.ctg].filter(Boolean).join(" · ") || "—", comprador: p.comprador ?? "Sin comprador cargado", destino: p.destino ?? "—",
              pendiente: Number(p.pendiente), tnEgreso: Number(p.tnEgreso), kgOrigen: p.kgNetos, kgDescarga: p.kgDescargados, kgAplicados: p.kgAplicados, mismoComprador: p.mismoComprador, sinComprador: p.sinComprador, aplicadaA: p.aplicadaSinLiquidar, legadoAqui: legadoAqui.get(p.id) ?? 0,
            }))} />
          </form>
        </details>
      )}

      <h2 className="mb-2 font-semibold">CTG aplicadas a este contrato (al liquidar)</h2>
      <div className="tarjeta overflow-x-auto p-0">
        {c.entregas.length === 0 ? <div className="p-4"><Vacio>Todavía no hay CTG liquidadas en este contrato: se aplican al cargar la liquidación.</Vacio></div> : (
          <table className="tabla text-sm">
            <thead><tr><th>Egreso</th><th>Fecha</th><th>De quién</th><th>CP / CTG</th><th>Destino</th><th className="text-right">Toneladas aplicadas</th><th>Fijación (precio)</th><th className="text-right">Importe</th>{puedeAplicar && <th />}</tr></thead>
            <tbody>{c.entregas.map((e, i) => {
              const z = eg.get(e.egresoId);
              return (
                <tr key={`${e.egresoId}-${i}`}>
                  <td><Link className="text-marca-700 hover:underline" href={`/planta/egresos/${e.egresoId}`}>{numeroEgreso(e.numero)}</Link></td>
                  <td>{fecha(e.fecha)}</td><td>{z?.titular.razonSocial ?? "—"}</td>
                  <td className="text-xs">{[z?.cartaPorte, z?.ctg].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="text-xs">{z?.destino ?? "—"}</td>
                  <td className="text-right font-medium">{tn(e.tn)}</td>
                  {/* FB-252: a qué fijación se aplicó (si se completa una, el resto a la siguiente) */}
                  {(() => {
                    const ap = c.aplicacion[i]?.partes ?? [];
                    const precio = (q: { precio: Decimal | null; moneda: string | null }) => (q.precio === null ? null : q.moneda === "USD" ? `US$ ${q.precio.toNumber().toLocaleString("es-AR", { maximumFractionDigits: 2 })}` : pesos(q.precio.toString()));
                    return (
                      <>
                        <td className="text-xs">{ap.map((q, j) => <div key={j} className="whitespace-nowrap">{ap.length > 1 && <span className="text-gray-500">{tn(q.tn)} t · </span>}{q.fijacionId ? <>{fechaFij.get(q.fijacionId)} a <b>{precio(q)}</b></> : <span className="text-amber-700">a fijar</span>}</div>)}</td>
                        <td className="text-right text-xs">{ap.map((q, j) => <div key={j} className="whitespace-nowrap">{q.importe ? (q.moneda === "USD" ? `US$ ${q.importe.toNumber().toLocaleString("es-AR", { maximumFractionDigits: 2 })}` : pesos(q.importe.toString())) : "—"}</div>)}</td>
                      </>
                    );
                  })()}
                  {/* FB-289: quitar el egreso del contrato (vuelve a quedar pendiente de aplicar) */}
                  {puedeAplicar && <td>{egresosLiquidados.has(e.egresoId) ? <span className="text-xs text-gray-500">Liquidada</span> : <form action={desaplicarEgresoAccion.bind(null, e.egresoId, c.id)}><button className="text-xs text-red-700 hover:underline" title="El egreso vuelve a quedar pendiente de aplicar">Quitar</button></form>}</td>}
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </div>
      <p className="mt-2 text-xs text-gray-600">Se cuentan los kg aplicados en destino; si todavía no están, los descargados; si no, los netos que salieron de planta.</p>

      {puede && c.cancelado.lte(0) && c.saldo.gt(0) && (
        <form action={cancelarSaldoAccion.bind(null, c.id)} className="tarjeta mt-6 flex flex-wrap items-end gap-2 p-4">
          <label className="block flex-1"><span className="etiqueta">Cancelar el saldo ({tn(c.saldo)} t): el contrato queda con lo entregado y no recibe más entregas</span><input name="motivo" className="input" placeholder="Motivo (ej. acordado con el comprador)" required /></label>
          <button className="btn-secundario">Cancelar saldo</button>
        </form>
      )}
      {!anulado && tienePermiso(u, "planta.anular") && (
        <form action={anularContratoAccion.bind(null, c.id)} className="tarjeta mt-6 flex flex-wrap items-end gap-2 p-4">
          <label className="block flex-1"><span className="etiqueta">Anular el contrato (sus entregas quedan pendientes de aplicar)</span><input name="motivo" className="input" placeholder="Motivo" required /></label>
          <button className="btn-peligro">Anular</button>
        </form>
      )}
    </>
  );
}
