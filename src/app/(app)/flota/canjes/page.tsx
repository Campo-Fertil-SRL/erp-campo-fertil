import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { facturasCanje, saldosCanje, TIPOS_CANJE } from "@/lib/flota/canjes";
import { CargasRecibo } from "./CargasRecibo";
import { VentanaEmergente } from "@/components/VentanaEmergente";
import { anularCanjeAccion, canjeAccion, cobroRetencionAccion, reciboAccion } from "./acciones";
import { CalculoCanje } from "./CalculoCanje";

export const metadata = { title: "Canje de cereal" };
const N = (v: { toString(): string } | null | undefined) => Number(v ?? 0);

/** FB-379: canje de cereal por combustible: crédito de los canjes, cargas a cuenta, recibos del proveedor y el 10 % a cobrar. */
export default async function Canjes({ searchParams }: { searchParams: Promise<{ proveedor?: string; ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("combustible.ver");
  const sp = await searchParams;
  const provId = Number(sp.proveedor) || null;
  const [saldos, proveedores, cultivos] = await Promise.all([
    saldosCanje(),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.cultivo.findMany({ orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
  ]);
  const [movs, cargas] = provId ? await Promise.all([
    prisma.canjeCereal.findMany({ where: { proveedorId: provId }, include: { cultivo: true, cargas: { select: { id: true } }, aplicaciones: { select: { factura: true, monto: true } } }, orderBy: [{ fecha: "asc" }, { id: "asc" }] }),
    prisma.movimientoAcopio.findMany({ where: { proveedorId: provId, porCanje: true, anulado: false }, include: { acopio: { select: { nombre: true } } }, orderBy: [{ fecha: "asc" }, { id: "asc" }] }),
  ]) : [[], []];
  const hoy = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const prov = provId ? proveedores.find((p) => p.id === provId) : null;
  const sinRecibo = cargas.filter((c) => !c.canjeReciboId);
  const facturas = provId ? await facturasCanje(provId) : []; // FB-412
  const s = saldos.find((x) => x.proveedorId === provId);
  const puede = tienePermiso(u, "combustible.crear"), puedeAnular = tienePermiso(u, "combustible.anular");
  const selProv = <label className="block"><span className="etiqueta">Proveedor *</span><select name="proveedorId" required defaultValue={provId ?? ""} className="input"><option value="">Elegí…</option>{proveedores.map((p) => <option key={p.id} value={p.id}>{p.razonSocial}</option>)}</select></label>;
  return (
    <>
      <Encabezado titulo="Canje de cereal" subtitulo="El cereal entregado deja un crédito (subtotal + IVA 10,5 % − comisión 1 % + IVA 21 % − 10 % que se cobra al final). Las cargas de combustible a cuenta del canje (facturadas o pendientes de facturar) descuentan del crédito: el saldo en pesos es lo que queda" volver="/flota/acopios" />
      {sp.ok && <Aviso>{sp.ok}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <section className="tarjeta mb-5 overflow-x-auto p-4">
        <h2 className="mb-2 font-semibold">Por proveedor</h2>
        {!saldos.length ? <Vacio>Todavía no hay canjes ni cargas a cuenta del canje.</Vacio> : (
          <table className="tabla text-sm">
            <thead><tr><th>Proveedor</th><th className="text-right">Crédito de los canjes</th><th className="text-right">Facturas</th><th className="text-right">Pendiente de facturar</th><th className="text-right">Saldo $</th><th className="text-right">10 % a cobrar</th><th>Cereal entregado</th></tr></thead>
            <tbody>{saldos.map((x) => (
              <tr key={x.proveedorId} className={x.proveedorId === provId ? "bg-marca-50" : ""}>
                <td><Link className="text-marca-700 hover:underline" href={`/flota/canjes?proveedor=${x.proveedorId}`}>{x.proveedor}</Link></td>
                <td className="text-right">{pesos(x.credito.toNumber())}</td>
                <td className="text-right">{pesos(x.facturado.toNumber())}<span className="block text-xs text-gray-500">{num(x.litrosFacturados.toNumber())} l</span></td>
                <td className={`text-right ${x.sinFacturar.gt(0) ? "text-amber-800" : ""}`}>{pesos(x.sinFacturar.toNumber())}<span className="block text-xs text-gray-500">{num(x.litrosSinFacturar.toNumber())} l</span></td>
                <td className={`text-right font-semibold ${x.saldo.lt(0) ? "text-red-700" : ""}`}>{pesos(x.saldo.toNumber())}</td>
                <td className="text-right">{pesos(x.retencionPendiente.toNumber())}{x.litrosRetencion && <span className="block text-xs text-gray-500" title={`Al último precio cargado: ${pesos(x.precioLitroUltimo!.toNumber())} por litro`}>≈ {num(x.litrosRetencion.toNumber())} l</span>}</td>
                <td className="text-xs">{[...x.toneladas.entries()].map(([c, t]) => `${num(t.toNumber())} t ${c}`).join(" · ") || "—"}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
        <form className="mt-3 flex flex-wrap items-end gap-2 text-sm"><label className="block"><span className="etiqueta">Ver la cuenta de</span><select name="proveedor" defaultValue={provId ?? ""} className="input"><option value="">Elegí el proveedor…</option>{proveedores.map((p) => <option key={p.id} value={p.id}>{p.razonSocial}</option>)}</select></label><button className="btn-secundario">Ver</button></form>
      </section>
      {puede && (
        <div className="mb-5 grid gap-5 xl:grid-cols-2">
          <form action={canjeAccion} className="tarjeta grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <p className="font-semibold sm:col-span-2 lg:col-span-4">Nuevo canje (cereal entregado)</p>
            <label className="block"><span className="etiqueta">Fecha *</span><input type="date" name="fecha" defaultValue={hoy} required className="input" /></label>
            {selProv}
            <label className="block"><span className="etiqueta">Cereal *</span><select name="cultivoId" required className="input" defaultValue=""><option value="">Elegí…</option>{cultivos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
            <label className="block"><span className="etiqueta">Comprobante / CTG</span><input name="comprobante" className="input" /></label>
            <CalculoCanje />
            <label className="block sm:col-span-2 lg:col-span-3"><span className="etiqueta">Observaciones</span><input name="observaciones" className="input" /></label>
            <div className="flex items-end"><button className="btn-primario w-full">Registrar canje</button></div>
          </form>
          <div className="space-y-5">
            {/* FB-414: el recibo se carga en una ventana emergente */}
            {prov && (
              <div className="tarjeta flex flex-wrap items-center justify-between gap-2 p-4">
                <div><p className="font-semibold">Recibo del proveedor · {prov.razonSocial}</p><p className="text-sm text-gray-600">{facturas.filter((f) => f.saldo.gt(0.005)).length} facturas con saldo · falta pagar {pesos(facturas.reduce((a, f) => a + f.saldo.toNumber(), 0))}</p></div>
                <VentanaEmergente etiqueta="Cargar recibo" titulo={`Recibo del proveedor · ${prov.razonSocial}`}>
              <form action={reciboAccion} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <input type="hidden" name="proveedorId" value={prov.id} />
                <label className="block"><span className="etiqueta">Fecha *</span><input type="date" name="fecha" defaultValue={hoy} required className="input" /></label>
                <label className="block"><span className="etiqueta">N° de recibo</span><input name="comprobante" className="input" /></label>
                <label className="block"><span className="etiqueta">Monto aplicado</span><input name="monto" inputMode="decimal" className="input" placeholder="Vacío = suma de las cargas tildadas" /></label>
                <div className="flex items-end"><button className="btn-primario w-full">Registrar recibo</button></div>
                <div className="max-h-[65vh] overflow-auto text-sm sm:col-span-2 lg:col-span-4">
                  <CargasRecibo facturas={facturas.map((f) => ({ factura: f.factura, total: f.total.toNumber(), aplicado: f.aplicado.toNumber(), saldo: f.saldo.toNumber(), cargas: f.cargas, litros: f.litros.toNumber(), desde: fecha(f.desde), hasta: fecha(f.hasta) }))}
                    sinFactura={sinRecibo.filter((c) => !c.factura).map((c) => ({ id: c.id, fecha: fecha(c.fecha), remito: (c.comprobante ?? "").replace(/^R /, ""), litros: Math.abs(N(c.litros)), importe: Math.abs(N(c.importe)), acopio: c.acopio.nombre }))} />
                </div>
              </form>
                </VentanaEmergente>
              </div>
            )}
            {prov && (
              <form action={cobroRetencionAccion} className="tarjeta grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
                <p className="font-semibold sm:col-span-2 lg:col-span-4">Cobro del 10 % · {prov.razonSocial} {s && <span className="font-normal text-gray-500">(falta cobrar {pesos(s.retencionPendiente.toNumber())})</span>}</p>
                <input type="hidden" name="proveedorId" value={prov.id} />
                <label className="block"><span className="etiqueta">Fecha *</span><input type="date" name="fecha" defaultValue={hoy} required className="input" /></label>
                <label className="block"><span className="etiqueta">Monto *</span><input name="monto" required inputMode="decimal" className="input" /></label>
                <label className="block"><span className="etiqueta">Comprobante</span><input name="comprobante" className="input" /></label>
                <div className="flex items-end"><button className="btn-primario w-full">Registrar cobro</button></div>
              </form>
            )}
          </div>
        </div>
      )}
      {prov && (
        <section className="tarjeta overflow-x-auto p-4">
          <h2 className="mb-2 font-semibold">Cuenta del canje · {prov.razonSocial}</h2>
          {!movs.length ? <Vacio>Sin canjes, recibos ni cobros.</Vacio> : (
            <table className="tabla text-sm">
              <thead><tr><th>Fecha</th><th>Movimiento</th><th>Detalle</th><th className="text-right">Subtotal</th><th className="text-right">IVA</th><th className="text-right">Comisión + IVA</th><th className="text-right">10 %</th><th className="text-right">Importe</th><th>Comprobante</th><th /></tr></thead>
              <tbody>{movs.map((m) => (
                <tr key={m.id} className={m.anulado ? "text-gray-400 line-through" : ""}>
                  <td className="whitespace-nowrap">{fecha(m.fecha)}</td>
                  <td>{TIPOS_CANJE[m.tipo] ?? m.tipo}</td>
                  <td className="text-xs">{m.tipo === "CANJE" ? `${num(N(m.toneladas))} t ${m.cultivo?.nombre ?? ""} × ${pesos(N(m.precioTonelada))}` : m.tipo === "RECIBO" ? [m.aplicaciones.length ? `Facturas: ${m.aplicaciones.map((a) => `${a.factura} ${pesos(N(a.monto))}`).join(" · ")}` : "", m.cargas.length ? `${m.cargas.length} carga(s) cubiertas` : ""].filter(Boolean).join(" · ") : ""}{m.observaciones ? ` · ${m.observaciones}` : ""}</td>
                  <td className="text-right">{m.subtotal ? pesos(N(m.subtotal)) : ""}</td><td className="text-right">{m.iva ? pesos(N(m.iva)) : ""}</td>
                  <td className="text-right">{m.comision ? `− ${pesos(N(m.comision) + N(m.comisionIva))}` : ""}</td><td className="text-right">{m.retencion ? `− ${pesos(N(m.retencion))}` : ""}</td>
                  <td className="text-right font-medium">{m.tipo === "CANJE" ? "+ " : "− "}{pesos(N(m.monto))}</td>
                  <td className="text-xs">{m.comprobante}{m.anulado && <Insignia color="red">Anulado</Insignia>}</td>
                  <td>{!m.anulado && puedeAnular && <form action={anularCanjeAccion.bind(null, m.id, m.proveedorId)}><button className="text-xs text-red-700 underline">Anular</button></form>}</td>
                </tr>
              ))}</tbody>
              {/* FB-399: totales (sin los anulados) */}
              {(() => {
                const v = movs.filter((m) => !m.anulado), canjes = v.filter((m) => m.tipo === "CANJE");
                const sum = (xs: typeof v, f: (m: (typeof v)[number]) => number) => xs.reduce((a, m) => a + f(m), 0);
                const tns = sum(canjes, (m) => N(m.toneladas));
                const neto = sum(v, (m) => (m.tipo === "CANJE" ? 1 : -1) * N(m.monto));
                return (
                  <tfoot className="border-t-2 border-gray-300 font-semibold">
                    <tr>
                      <td colSpan={2}>Total ({v.length})</td>
                      <td className="text-xs">{tns ? `${num(tns)} t entregadas` : ""}</td>
                      <td className="text-right">{pesos(sum(canjes, (m) => N(m.subtotal)))}</td>
                      <td className="text-right">{pesos(sum(canjes, (m) => N(m.iva)))}</td>
                      <td className="text-right">− {pesos(sum(canjes, (m) => N(m.comision) + N(m.comisionIva)))}</td>
                      <td className="text-right">− {pesos(sum(canjes, (m) => N(m.retencion)))}</td>
                      <td className="text-right">{neto < 0 ? "− " : "+ "}{pesos(Math.abs(neto))}</td>
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                );
              })()}
            </table>
          )}
          {s && <p className="mt-2 text-sm">Crédito: <b>{pesos(s.credito.toNumber())}</b> · Facturas: <b>{pesos(s.facturado.toNumber())}</b> · Pendiente de facturar: <b>{pesos(s.sinFacturar.toNumber())}</b> · Saldo: <b>{pesos(s.saldo.toNumber())}</b> · 10 % a cobrar: <b>{pesos(s.retencionPendiente.toNumber())}</b>{s.litrosRetencion && <> (≈ {num(s.litrosRetencion.toNumber())} l al último precio)</>}</p>}
        </section>
      )}
    </>
  );
}
