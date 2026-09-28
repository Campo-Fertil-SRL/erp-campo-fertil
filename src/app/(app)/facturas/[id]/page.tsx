import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { TIPOS_COMPROBANTE, nombreComprobante, numeroRecibo, type TipoComprobante } from "@/lib/finanzas/calculos";
import { pendientesVenta } from "@/lib/finanzas/ventas";
import { numeroViaje } from "@/lib/viajes/calculos";
import { detalleViajeFactura } from "@/lib/finanzas/ventas";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { AnularConMotivo } from "@/components/finanzas/Acciones";
import { anularComprobanteClienteAccion } from "../../finanzas-acciones";

export const metadata = { title: "Comprobante" };

export default async function DetalleComprobante({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const u = await requerirPermisoPagina("facturacion.ver");
  const id = Number((await params).id);
  const sp = await searchParams;
  const c = Number.isInteger(id) ? await prisma.comprobanteCliente.findUnique({
    where: { id },
    include: { cliente: true, items: { orderBy: { id: "asc" } }, viajes: { orderBy: { numero: "asc" }, include: { origen: true, destino: true } }, comprobanteAsociado: true, asociados: true, imputaciones: { include: { cobranza: true } } },
  }) : null;
  if (!c) notFound();
  const [p] = c.tipo !== "NOTA_CREDITO" && c.estado === "EMITIDO" ? await pendientesVenta({ ids: [c.id] }) : [];
  const usuario = c.usuarioId ? await prisma.usuario.findUnique({ where: { id: c.usuarioId }, select: { nombre: true } }) : null;
  return (
    <>
      <Encabezado titulo={nombreComprobante(c)} subtitulo={`${TIPOS_COMPROBANTE[c.tipo as TipoComprobante]?.nombre} · ${c.cliente.razonSocial}`} volver="/facturas">
        {c.estado === "ANULADO" ? <span className="self-center"><Insignia color="red">Anulado</Insignia></span> : p && p.pendiente.lte(0) ? <span className="self-center"><Insignia color="green">Cobrada</Insignia></span> : null}
        {c.estado === "EMITIDO" && c.tipo !== "NOTA_CREDITO" && p?.pendiente.gt(0) && tienePermiso(u, "cobranzas.crear") && <Link href={`/cobranzas/nueva?cliente=${c.clienteId}`} className="btn-primario">Registrar cobranza</Link>}
      </Encabezado>
      {sp.ok && <Aviso>Comprobante registrado.</Aviso>}
      {c.estado === "ANULADO" && <Aviso tipo="error">Anulado: {c.motivoAnulacion}</Aviso>}
      <section className="tarjeta mb-5 grid gap-3 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div><span className="text-gray-500">Cliente</span><br /><Link className="text-marca-700 hover:underline" href={`/cuentas-corrientes/clientes/${c.clienteId}`}>{c.cliente.razonSocial}</Link>{c.cliente.cuit && <div className="text-xs text-gray-500">CUIT {c.cliente.cuit}</div>}</div>
        <div><span className="text-gray-500">Fecha · vencimiento</span><br />{fecha(c.fecha)} · {fecha(c.vencimiento)}</div>
        <div><span className="text-gray-500">Concepto</span><br />{c.concepto ?? "—"}</div>
        <div><span className="text-gray-500">Registrado por</span><br />{usuario?.nombre ?? "—"} · {c.origen === "ARCA" ? `CAE ${c.cae}` : "carga manual"}</div>
        {c.comprobanteAsociado && <div><span className="text-gray-500">Se aplica a</span><br /><Link className="text-marca-700 hover:underline" href={`/facturas/${c.comprobanteAsociado.id}`}>{nombreComprobante(c.comprobanteAsociado)}</Link></div>}
        {c.asociados.length > 0 && <div><span className="text-gray-500">Notas asociadas</span><br />{c.asociados.map((a) => <Link key={a.id} className="mr-2 text-marca-700 hover:underline" href={`/facturas/${a.id}`}>{nombreComprobante(a)}{a.estado === "ANULADO" ? " (anulada)" : ""}</Link>)}</div>}
      </section>
      <section className="tarjeta mb-5 overflow-x-auto">
        <table className="tabla">
          <thead><tr><th>Descripción</th><th className="text-right">Cant.</th><th className="text-right">Precio unit.</th><th className="text-right">IVA</th><th className="text-right">Subtotal</th></tr></thead>
          <tbody>{c.items.map((i) => <tr key={i.id}><td>{i.descripcion}</td><td className="text-right">{num(i.cantidad)}</td><td className="text-right">{pesos(i.precioUnitario)}</td><td className="text-right">{num(i.alicuotaIva)} %</td><td className="text-right">{pesos(i.subtotal)}</td></tr>)}</tbody>
          <tfoot className="text-sm">
            <tr><td colSpan={4} className="text-right text-gray-500">Neto</td><td className="text-right">{pesos(c.subtotal)}</td></tr>
            <tr><td colSpan={4} className="text-right text-gray-500">IVA</td><td className="text-right">{pesos(c.iva)}</td></tr>
            {Number(c.otrosImpuestos) > 0 && <tr><td colSpan={4} className="text-right text-gray-500">Percepciones / otros</td><td className="text-right">{pesos(c.otrosImpuestos)}</td></tr>}
            <tr><td colSpan={4} className="text-right font-semibold">Total</td><td className="text-right font-semibold">{pesos(c.total)}</td></tr>
          </tfoot>
        </table>
      </section>
      {c.viajes.length > 0 && (
        <section className="tarjeta mb-5 overflow-x-auto p-4 text-sm">
          <h2 className="mb-2 font-semibold">Viajes facturados</h2>
          <table className="tabla">
            <thead><tr><th>Viaje</th><th>CTG / RTO</th><th>Origen / destino</th><th className="text-right">Cant. descarga</th><th className="text-right">Tarifa</th><th className="text-right">Importe sin IVA</th></tr></thead>
            <tbody>{c.viajes.map((v) => { const d = detalleViajeFactura(v); return (
              <tr key={v.id}><td><Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{numeroViaje(v.numero)}</Link></td><td>{d.ctg || "—"}</td><td>{d.recorrido}</td>
                <td className="text-right">{d.descarga ? `${d.descarga} t` : "—"}</td><td className="text-right">{d.tarifa || "—"}</td><td className="text-right">{pesos(d.importe)}</td></tr>
            ); })}</tbody>
          </table>
        </section>
      )}
      {c.tipo !== "NOTA_CREDITO" && (
        <section className="tarjeta mb-5 p-4 text-sm">
          <h2 className="mb-2 font-semibold">Cobranzas imputadas {p && <span className="font-normal text-gray-500">· pendiente {pesos(p.pendiente.toString())}</span>}</h2>
          {c.imputaciones.length === 0 ? <p className="text-gray-500">Sin cobranzas.</p> : (
            <ul className="space-y-1">{c.imputaciones.map((i) => <li key={i.id} className={i.cobranza.anulada ? "text-gray-500 line-through" : ""}><Link className="text-marca-700 hover:underline" href={`/cobranzas/${i.cobranzaId}`}>{numeroRecibo(i.cobranza.numero)}</Link> · {fecha(i.cobranza.fecha)} · {pesos(i.importe)}{i.cobranza.anulada ? " (anulada)" : ""}</li>)}</ul>
          )}
        </section>
      )}
      {c.estado === "EMITIDO" && tienePermiso(u, "facturacion.anular") && <AnularConMotivo accion={anularComprobanteClienteAccion.bind(null, c.id)} etiqueta="Anular comprobante" aclaracion="Solo si no tiene cobranzas ni notas asociadas. Los viajes vuelven a quedar sin facturar. Si ya fue autorizado por ARCA, en lugar de anular se emite una nota de crédito." />}
    </>
  );
}
