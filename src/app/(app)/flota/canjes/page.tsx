import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { saldosCanje } from "@/lib/flota/canjes";
import { anularEntregaCanjeAccion, entregaCanjeAccion } from "./acciones";

export const metadata = { title: "Canje de cereal" };

/** FB-379: cuenta del canje de cereal por combustible, por proveedor (combustible recibido − cereal entregado). */
export default async function Canjes({ searchParams }: { searchParams: Promise<{ proveedor?: string; ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("combustible.ver");
  const sp = await searchParams;
  const provId = Number(sp.proveedor) || null;
  const [saldos, proveedores, cultivos, movs] = await Promise.all([
    saldosCanje(),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.cultivo.findMany({ orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    provId ? prisma.canjeCereal.findMany({ where: { proveedorId: provId }, include: { cultivo: true, movimientoAcopio: { select: { acopioId: true, litros: true, precioLitro: true, acopio: { select: { nombre: true } } } } }, orderBy: [{ fecha: "asc" }, { id: "asc" }] }) : Promise.resolve([]),
  ]);
  const hoy = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const prov = provId ? proveedores.find((p) => p.id === provId) : null;
  let saldo = 0;
  const filas = movs.map((m) => { if (!m.anulado) saldo += (m.tipo === "RECIBIDO" ? 1 : -1) * Number(m.monto); return { m, saldo }; });
  return (
    <>
      <Encabezado titulo="Canje de cereal" subtitulo="Combustible recibido por canje (toneladas × precio) contra el cereal entregado. Saldo positivo: cereal que le debemos entregar al proveedor" volver="/flota/acopios" />
      {sp.ok && <Aviso>{sp.ok}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <section className="tarjeta mb-5 overflow-x-auto p-4">
        <h2 className="mb-2 font-semibold">Saldos por proveedor</h2>
        {!saldos.length ? <Vacio>Todavía no hay canjes. Se cargan en el acopio: «Ingreso de litros» → «Por canje de cereal».</Vacio> : (
          <table className="tabla text-sm">
            <thead><tr><th>Proveedor</th><th className="text-right">Combustible recibido</th><th className="text-right">Cereal entregado</th><th className="text-right">Saldo</th><th>Toneladas pendientes</th><th>Último movimiento</th></tr></thead>
            <tbody>{saldos.map((x) => (
              <tr key={x.proveedorId} className={x.proveedorId === provId ? "bg-marca-50" : ""}>
                <td><Link className="text-marca-700 hover:underline" href={`/flota/canjes?proveedor=${x.proveedorId}`}>{x.proveedor}</Link></td>
                <td className="text-right">{pesos(x.recibido.toNumber())}</td><td className="text-right">{pesos(x.entregado.toNumber())}</td>
                <td className={`text-right font-medium ${x.saldo.gt(0) ? "text-amber-800" : ""}`}>{pesos(x.saldo.toNumber())}</td>
                <td className="text-xs">{[...x.toneladas.entries()].filter(([, t]) => !t.isZero()).map(([c, t]) => `${num(t.toNumber())} t ${c}`).join(" · ") || "—"}</td>
                <td className="whitespace-nowrap">{fecha(x.ultima)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
      {tienePermiso(u, "combustible.crear") && (
        <form action={entregaCanjeAccion} className="tarjeta mb-5 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <p className="font-semibold sm:col-span-2 lg:col-span-4">Registrar cereal entregado a cuenta del canje</p>
          <label className="block"><span className="etiqueta">Fecha *</span><input type="date" name="fecha" defaultValue={hoy} required className="input" /></label>
          <label className="block"><span className="etiqueta">Proveedor *</span><select name="proveedorId" required defaultValue={provId ?? ""} className="input"><option value="">Elegí…</option>{proveedores.map((p) => <option key={p.id} value={p.id}>{p.razonSocial}</option>)}</select></label>
          <label className="block"><span className="etiqueta">Cereal *</span><select name="cultivoId" required className="input" defaultValue=""><option value="">Elegí…</option>{cultivos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
          <label className="block"><span className="etiqueta">Toneladas *</span><input name="toneladas" required inputMode="decimal" className="input" /></label>
          <label className="block"><span className="etiqueta">Precio por tonelada ($) *</span><input name="precioTonelada" required inputMode="decimal" className="input" /></label>
          <label className="block"><span className="etiqueta">Comprobante / CTG</span><input name="comprobante" className="input" /></label>
          <label className="block sm:col-span-2"><span className="etiqueta">Observaciones</span><input name="observaciones" className="input" /></label>
          <div className="flex items-end"><button className="btn-primario">Registrar entrega</button></div>
        </form>
      )}
      {prov && (
        <section className="tarjeta overflow-x-auto p-4">
          <h2 className="mb-2 font-semibold">Cuenta del canje · {prov.razonSocial}</h2>
          {!filas.length ? <Vacio>Sin movimientos.</Vacio> : (
            <table className="tabla text-sm">
              <thead><tr><th>Fecha</th><th>Movimiento</th><th>Cereal</th><th className="text-right">Toneladas</th><th className="text-right">$/t</th><th className="text-right">Recibido</th><th className="text-right">Entregado</th><th className="text-right">Saldo</th><th>Detalle</th><th /></tr></thead>
              <tbody>{filas.map(({ m, saldo: s }) => (
                <tr key={m.id} className={m.anulado ? "text-gray-400 line-through" : ""}>
                  <td className="whitespace-nowrap">{fecha(m.fecha)}</td>
                  <td>{m.tipo === "RECIBIDO" ? "Combustible recibido" : "Cereal entregado"}</td>
                  <td>{m.cultivo.nombre}</td><td className="text-right">{num(Number(m.toneladas))}</td><td className="text-right">{pesos(Number(m.precioTonelada))}</td>
                  <td className="text-right">{m.tipo === "RECIBIDO" ? pesos(Number(m.monto)) : ""}</td><td className="text-right">{m.tipo === "ENTREGA" ? pesos(Number(m.monto)) : ""}</td>
                  <td className="text-right font-medium">{m.anulado ? "" : pesos(s)}</td>
                  <td className="text-xs">{m.movimientoAcopio ? <Link className="text-marca-700 underline" href={`/flota/acopios/${m.movimientoAcopio.acopioId}`}>{num(Number(m.movimientoAcopio.litros))} l en {m.movimientoAcopio.acopio.nombre} ({pesos(Number(m.movimientoAcopio.precioLitro))}/l)</Link> : null}{[m.comprobante, m.observaciones].filter(Boolean).join(" · ")}{m.anulado && <Insignia color="red">Anulado</Insignia>}</td>
                  <td>{m.tipo === "ENTREGA" && !m.anulado && tienePermiso(u, "combustible.anular") && <form action={anularEntregaCanjeAccion.bind(null, m.id, m.proveedorId)}><button className="text-xs text-red-700 underline">Anular</button></form>}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </section>
      )}
    </>
  );
}
