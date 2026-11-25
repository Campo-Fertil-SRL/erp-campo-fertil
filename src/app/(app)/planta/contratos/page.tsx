import Link from "next/link";
import { Decimal } from "decimal.js";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { aplicarEgresoAccion, revalorizarAccion } from "./acciones";
import { fecha, pesosEnteros, tn } from "@/lib/formato";
import { asignarEntregas, egresosPendientes, resumenContratos, resumenPorComprador, type FilaCompradorCereal } from "@/lib/planta/contratos";
import { numeroEgreso } from "@/lib/planta/egresos";

export const metadata = { title: "Planta · Contratos de venta" };
const COLOR = { VIGENTE: "blue", CUMPLIDO: "green", VENCIDO: "amber", ANULADO: "red", SALDO_CANCELADO: "gray" } as const;
const ESTADO = { VIGENTE: "Vigente", CUMPLIDO: "Cumplido", VENCIDO: "Vencido con saldo", ANULADO: "Anulado", SALDO_CANCELADO: "Saldo cancelado" } as const;
const usd = (v: Decimal | null) => (v ? `US$ ${v.toNumber().toLocaleString("es-AR", { maximumFractionDigits: 2 })}` : "—");

/** FB-232: contratos de venta de cereal, con lo pactado, lo entregado (asignado solo, del más viejo al más nuevo) y lo fijado. */
export default async function ContratosCereal({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const sp = await searchParams;
  const productoId = sp.cereal && /^\d+$/.test(sp.cereal) ? Number(sp.cereal) : undefined;
  const [contratos, asig, cereales, pendientes] = await Promise.all([
    resumenContratos({ productoId, incluirAnulados: sp.anulados === "1" }),
    asignarEntregas(productoId),
    prisma.productoCarga.findMany({ where: { activo: true, esCereal: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    egresosPendientes(productoId), // FB-289
  ]);
  const porComprador = await resumenPorComprador(productoId); // FB-290
  const puedeAplicar = tienePermiso(u, "planta.editar");
  const volver = `/planta/contratos${productoId ? `?cereal=${productoId}` : ""}`;
  const lista = sp.estado ? contratos.filter((c) => c.estado === sp.estado) : contratos;
  // Lo entregado (propio) que no entra en ningún contrato, por cereal
  const egresos = await prisma.egresoPlanta.findMany({ where: { id: { in: [...asig.porEgreso.keys()] } }, select: { id: true, producto: { select: { nombre: true } } } });
  const cerealDe = new Map(egresos.map((e) => [e.id, e.producto.nombre]));
  // FB-258: + precio ponderado (US$/t de lo fijado, pesado por las toneladas de cada contrato)
  const porCereal = new Map<string, { pactado: Decimal; entregado: Decimal; saldo: Decimal; fijado: Decimal; sinContrato: Decimal; usdPorTn: Decimal; tnConPrecio: Decimal }>();
  const fila = (k: string) => { if (!porCereal.has(k)) porCereal.set(k, { pactado: new Decimal(0), entregado: new Decimal(0), saldo: new Decimal(0), fijado: new Decimal(0), sinContrato: new Decimal(0), usdPorTn: new Decimal(0), tnConPrecio: new Decimal(0) }); return porCereal.get(k)!; };
  for (const c of contratos.filter((x) => x.estado !== "ANULADO")) { const f = fila(c.cereal); f.pactado = f.pactado.add(c.pactado); f.entregado = f.entregado.add(c.entregado); f.saldo = f.saldo.add(c.saldo); f.fijado = f.fijado.add(c.fijado); if (c.precioUsd && c.fijado.gt(0)) { f.usdPorTn = f.usdPorTn.add(c.precioUsd.mul(c.fijado)); f.tnConPrecio = f.tnConPrecio.add(c.fijado); } }
  for (const [id, partes] of asig.porEgreso) for (const p of partes) if (p.contratoId === null) { const f = fila(cerealDe.get(id) ?? "?"); f.sinContrato = f.sinContrato.add(p.tn); }
  return (
    <>
      <Encabezado titulo="Planta · Contratos de venta" subtitulo="Cada egreso va al contrato que se le aplica (al cargarlo o después, desde «Egresos pendientes de aplicar»); lo que no tiene contrato queda pendiente hasta que lo apliques. Las liquidaciones no dependen de las entregas">
        <Link href="/planta/egresos" className="btn-secundario">Egresos</Link>
        {tienePermiso(u, "planta.editar") && <form action={revalorizarAccion}><button className="btn-secundario" title="La cosecha se valoriza sola al cambiar contratos, ingresos o cotizaciones; esto lo fuerza ahora">↻ Valorizar la cosecha</button></form>}
        {tienePermiso(u, "planta.crear") && <Link href="/planta/contratos/nuevo" className="btn-primario">+ Nuevo contrato</Link>}
      </Encabezado>
      {sp.ok && <Aviso>{sp.ok}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <p className="mb-3 text-sm text-gray-600">La cosecha propia se valoriza con estos contratos: primero con lo fijado (del contrato más viejo al más nuevo), a su precio; lo que está a fijar o no tiene contrato, la cotización del cereal del día de la cosecha. Las cosechas con precio cargado a mano quedan con ese precio.</p>
      <form className="tarjeta mb-4 flex flex-wrap items-end gap-2 p-3">
        <label className="flex flex-col"><span className="text-xs text-gray-500">Cereal</span><select name="cereal" defaultValue={sp.cereal ?? ""} className="input w-auto"><option value="">Todos</option>{cereales.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label className="flex flex-col"><span className="text-xs text-gray-500">Estado</span><select name="estado" defaultValue={sp.estado ?? ""} className="input w-auto"><option value="">Todos</option>{Object.entries(ESTADO).map(([k, e]) => <option key={k} value={k}>{e}</option>)}</select></label>
        <label className="flex items-center gap-1 py-2 text-sm"><input type="checkbox" name="anulados" value="1" defaultChecked={sp.anulados === "1"} /> Ver anulados</label>
        <button className="btn-secundario">Filtrar</button>
      </form>
      {porCereal.size > 0 && (
        <div className="tarjeta mb-4 overflow-x-auto p-0">
          <table className="tabla text-sm">
            <thead><tr><th>Cereal</th><th className="text-right">Pactado (t)</th><th className="text-right">Fijado (t)</th><th className="text-right">Entregado (t)</th><th className="text-right">Pendiente de aplicar (t)</th><th className="text-right">Total entregado (t)</th><th className="text-right" title="Promedio de las fijaciones, pesado por las toneladas fijadas">Precio ponderado (US$/t)</th><th className="text-right">Saldo a entregar (t)</th></tr></thead>
            <tbody>{[...porCereal].sort(([a], [b]) => a.localeCompare(b)).map(([k, f]) => (
              <tr key={k}><td className="font-medium">{k}</td><td className="text-right">{tn(f.pactado)}</td><td className="text-right">{tn(f.fijado)}</td><td className="text-right">{tn(f.entregado)}</td><td className={`text-right ${f.sinContrato.gt(0) ? "font-medium text-amber-700" : ""}`}>{tn(f.sinContrato)}</td><td className="text-right font-semibold">{tn(f.entregado.add(f.sinContrato))}</td><td className="text-right font-semibold">{f.tnConPrecio.gt(0) ? usd(f.usdPorTn.div(f.tnConPrecio)) : "—"}</td><td className="text-right">{tn(f.saldo)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {/* FB-290: por comprador y cereal: entregado, aplicado, pendiente de aplicar, saldo, liquidado y pendiente de liquidar */}
      {porComprador.length > 0 && (() => {
        const celdas = (f: Pick<FilaCompradorCereal, "pactado" | "entregado" | "aplicado" | "pendienteAplicar" | "saldo" | "liquidado" | "liquidadoArs" | "pendienteLiquidar">) => (<>
          <td className="text-right">{tn(f.pactado)}</td><td className="text-right font-medium">{tn(f.entregado)}</td><td className="text-right">{tn(f.saldo)}</td>
          <td className="text-right">{tn(f.aplicado)}</td><td className={`text-right ${f.pendienteAplicar.gt(0) ? "font-medium text-amber-700" : ""}`}>{tn(f.pendienteAplicar)}</td>
          <td className="text-right">{tn(f.liquidado)}{f.liquidadoArs.gt(0) && <span className="block text-xs text-gray-500">{pesosEnteros(f.liquidadoArs)}</span>}</td>
          <td className={`text-right ${f.pendienteLiquidar.gt(0) ? "font-medium text-amber-700" : ""}`}>{tn(f.pendienteLiquidar)}</td>
        </>);
        const cereales = [...new Set(porComprador.map((f) => f.cereal))];
        const suma = (xs: FilaCompradorCereal[]) => ({ pactado: xs.reduce((a, f) => a.add(f.pactado), new Decimal(0)), entregado: xs.reduce((a, f) => a.add(f.entregado), new Decimal(0)), aplicado: xs.reduce((a, f) => a.add(f.aplicado), new Decimal(0)), pendienteAplicar: xs.reduce((a, f) => a.add(f.pendienteAplicar), new Decimal(0)), saldo: xs.reduce((a, f) => a.add(f.saldo), new Decimal(0)), liquidado: xs.reduce((a, f) => a.add(f.liquidado), new Decimal(0)), liquidadoArs: xs.reduce((a, f) => a.add(f.liquidadoArs), new Decimal(0)), pendienteLiquidar: xs.reduce((a, f) => a.add(f.pendienteLiquidar), new Decimal(0)) });
        return (
          <>
            <h2 className="mb-2 font-semibold">Resumen por comprador y cereal <span className="text-sm font-normal text-gray-500">(toneladas)</span></h2>
            <div className="tarjeta mb-4 overflow-x-auto p-0">
              <table className="tabla text-sm">
                <thead><tr><th>Cereal</th><th>Comprador</th><th className="text-right">Pactado</th><th className="text-right">Entregado</th><th className="text-right" title="Lo que les falta a los contratos (pactado − aplicado)">Pendiente de entregar</th><th className="text-right">Aplicado a contrato</th><th className="text-right">Pendiente de aplicar</th><th className="text-right" title="Toneladas y $ bruto de las liquidaciones">Liquidado</th><th className="text-right" title="Entregado − liquidado">Pendiente de liquidar</th></tr></thead>
                <tbody>{cereales.map((cer) => {
                  const xs = porComprador.filter((f) => f.cereal === cer);
                  return [
                    ...xs.map((f) => <tr key={`${f.compradorId}-${f.productoId}`}><td>{f.cereal}</td><td>{f.comprador}{f.contratos ? <span className="text-xs text-gray-500"> · {f.contratos} contrato{f.contratos > 1 ? "s" : ""}</span> : null}</td>{celdas(f)}</tr>),
                    xs.length > 1 ? <tr key={`t-${cer}`} className="bg-gray-50 font-semibold"><td>{cer}</td><td>Total {cer.toLowerCase()}</td>{celdas(suma(xs))}</tr> : null,
                  ];
                })}</tbody>
              </table>
            </div>
          </>
        );
      })()}
      <div className="tarjeta overflow-x-auto p-0">
        {lista.length === 0 ? <div className="p-4"><Vacio>No hay contratos{productoId || sp.estado ? " con esos filtros" : " cargados todavía"}.</Vacio></div> : (
          <table className="tabla text-sm">
            <thead><tr><th>N°</th><th>Fecha</th><th>Cereal</th><th>Comprador</th><th>Vendedor</th><th className="text-right">Pactado</th><th className="text-right">Entregado</th><th className="text-right">Saldo</th><th className="text-right">Fijado</th><th className="text-right">Precio US$/t</th><th className="text-right">Valor entregado</th><th>Entrega hasta</th><th>Estado</th></tr></thead>
            <tbody>
              {lista.map((c) => (
                <tr key={c.id} className={c.estado === "ANULADO" ? "opacity-50 line-through" : ""}>
                  <td className="whitespace-nowrap"><Link className="text-marca-700 hover:underline" href={`/planta/contratos/${c.id}`}>{c.numero}</Link></td>
                  <td className="whitespace-nowrap">{fecha(c.fecha)}</td>
                  <td>{c.cereal}</td>
                  <td>{c.comprador}</td>
                  <td className="text-xs">{c.razonSocial ?? "—"}</td>
                  <td className="text-right">{tn(c.pactado)}</td>
                  <td className="text-right">{tn(c.entregado)}</td>
                  <td className="text-right font-medium">{tn(c.saldo)}</td>
                  <td className="text-right">{c.fijado.gt(0) ? tn(c.fijado) : <span className="text-gray-500">A fijar</span>}</td>
                  <td className="text-right">{usd(c.precioUsd)}</td>
                  <td className="text-right" title={c.valorEstimadoArs.gt(0) ? `Incluye ${pesosEnteros(c.valorEstimadoArs)} estimado con la cotización de hoy (lo entregado sin fijar)` : undefined}>
                    {c.valorEntregadoArs.add(c.valorEstimadoArs).gt(0) ? pesosEnteros(c.valorEntregadoArs.add(c.valorEstimadoArs)) : "—"}{c.valorEstimadoArs.gt(0) && <span className="text-amber-700"> *</span>}
                  </td>
                  <td className="whitespace-nowrap">{c.entregaHasta ? fecha(c.entregaHasta) : "—"}</td>
                  <td><Insignia color={COLOR[c.estado]}>{ESTADO[c.estado]}</Insignia></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="mt-2 text-xs text-gray-600">* Parte de lo entregado todavía no tiene precio fijado: se estima con la cotización de hoy del cereal (pizarra o precio manual).</p>

      {/* FB-289: egresos propios sin contrato (o lo que no entró en su contrato): se aplican a mano cuando se necesite */}
      <h2 id="pendientes" className="mb-2 mt-6 scroll-mt-20 font-semibold">Egresos pendientes de aplicar <span className="text-sm font-normal text-gray-500">({pendientes.length})</span></h2>
      <div className="tarjeta overflow-x-auto p-0">
        {pendientes.length === 0 ? <div className="p-4"><Vacio>No hay egresos pendientes de aplicar{productoId ? " de ese cereal" : ""}.</Vacio></div> : (
          <table className="tabla text-sm">
            <thead><tr><th>Egreso</th><th>Fecha</th><th>Cereal</th><th>Se entregó a</th><th>CTG</th><th className="text-right">Pendiente (t)</th><th>Ya aplicado a</th>{puedeAplicar && <th>Aplicar al contrato</th>}</tr></thead>
            <tbody>{pendientes.map((e) => (
              <tr key={e.id}>
                <td><Link className="text-marca-700 hover:underline" href={`/planta/egresos/${e.id}`}>{numeroEgreso(e.numero)}</Link></td>
                <td className="whitespace-nowrap">{fecha(e.fecha)}</td><td>{e.cereal}</td><td>{e.comprador ?? "—"}</td><td className="text-xs">{e.ctg ?? "—"}</td>
                <td className="text-right font-medium text-amber-700">{tn(e.pendiente)}</td>
                <td className="text-xs">{e.aplicadoA.map((x) => `${x.numero} (${tn(x.tn)} t)`).join(" · ") || "—"}</td>
                {puedeAplicar && <td>
                  {!e.opciones.length ? <span className="text-xs text-gray-500">No hay contratos de {e.cereal} con saldo</span> : (
                    <form action={aplicarEgresoAccion} className="flex gap-1">
                      <input type="hidden" name="egresoId" value={e.id} /><input type="hidden" name="volver" value={volver} />
                      <select name="contratoId" className="input !py-1 text-sm" defaultValue="">
                        <option value="">Elegí el contrato…</option>
                        {e.opciones.map((c) => <option key={c.id} value={c.id}>{c.numero} · {c.comprador} · saldo {tn(c.saldo)} t{c.mismoComprador ? "" : " (otro comprador)"}</option>)}
                      </select>
                      <input name="toneladas" inputMode="decimal" className="input w-28 !py-1 text-right text-sm" placeholder="t (todo)" title="Vacío = todo lo pendiente (hasta el saldo del contrato)" />
                      <button className="btn-secundario !py-1 text-sm">Aplicar</button>
                    </form>
                  )}
                </td>}
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </>
  );
}
