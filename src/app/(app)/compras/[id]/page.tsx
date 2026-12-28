import { Fragment } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Decimal } from "decimal.js";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, importeEn, num, pesos } from "@/lib/formato";
import { ACCION_TRANSICION, ESTADOS_RECIBIBLES, TRANSICIONES_OC, infoEstadoOC, numeroOrden, numeroRecepcion, permisoTransicion, type EstadoOC } from "@/lib/compras/calculos";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { AccionesOrden } from "./AccionesOrden";
import { nombreCentro } from "@/lib/costos/centros";
import { nombreComprobante } from "@/lib/finanzas/calculos";
import { FormRecepcion } from "./FormRecepcion";
import { cambiarEstadoOrdenAccion, recibirAccion } from "../acciones";

export const metadata = { title: "Orden de compra" };

export default async function DetalleOrden({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("compras.ver");
  const id = Number((await params).id);
  const sp = await searchParams;
  const oc = Number.isInteger(id) ? await prisma.ordenCompra.findUnique({
    where: { id },
    include: {
      proveedor: true, deposito: true, equipo: true, campo: true,
      items: { include: { articulo: true }, orderBy: { id: "asc" } },
      recepciones: { include: { deposito: true, items: { include: { itemOrden: { include: { articulo: true } } } }, cubiertas: { select: { id: true, codigo: true }, orderBy: { codigo: "asc" } } }, orderBy: { id: "asc" } },
      historial: { orderBy: { id: "asc" } },
      comprobantes: { orderBy: { fecha: "asc" } },
    },
  }) : null;
  if (!oc) notFound();
  const usuarios = await prisma.usuario.findMany({ where: { id: { in: [...oc.historial.map((h) => h.usuarioId), ...oc.recepciones.map((r) => r.usuarioId), oc.creadoPorId, oc.aprobadoPorId].filter((x): x is number => !!x) } }, select: { id: true, nombre: true } });
  const quien = (uid: number | null) => usuarios.find((x) => x.id === uid)?.nombre ?? "—";
  const depositos = await prisma.deposito.findMany({ where: { activo: true }, orderBy: { id: "asc" } });

  const info = infoEstadoOC(oc.estado);
  const estado = oc.estado as EstadoOC;
  const opciones = TRANSICIONES_OC[estado]
    .filter((h) => tienePermiso(u, permisoTransicion(estado, h)))
    .map((h) => ({ estado: h, nombre: ACCION_TRANSICION[h] ?? h, peligro: h === "CANCELADA", motivo: h === "CANCELADA" || h === "BORRADOR" }));
  const pendientes = oc.items
    .map((i) => ({ i, p: new Decimal(i.cantidad.toString()).sub(new Decimal(i.cantidadRecibida.toString())) }))
    .filter((x) => x.p.gt(0))
    .map(({ i, p }) => ({ itemId: String(i.id), articulo: i.articulo.nombre, unidad: i.articulo.unidad.toLowerCase(), pendiente: p.toString(), esCubierta: i.articulo.tipo === "CUBIERTA", esInsumo: i.articulo.tipo === "INSUMO_AGRO" }));
  const puedeRecibir = ESTADOS_RECIBIBLES.includes(estado) && tienePermiso(u, "recepciones.crear") && pendientes.length > 0;

  return (
    <>
      <Encabezado titulo={`Orden de compra ${numeroOrden(oc.numero)}`} subtitulo={`${oc.proveedor?.razonSocial ?? "Sin proveedor"} · ${fecha(oc.fecha)}`} volver="/compras">
        <span className="self-center"><Insignia color={info.color}>{info.nombre}</Insignia></span>
        {oc.estado === "BORRADOR" && tienePermiso(u, ["compras.crear", "compras.editar"]) && <Link href={`/compras/${oc.id}/editar`} className="btn-secundario">Editar</Link>}
        <a href={`/api/compras/${oc.id}/pdf`} target="_blank" className="btn-secundario">PDF</a>
      </Encabezado>
      {sp.ok && <Aviso>Orden {sp.ok === "creada" ? "creada" : "guardada"}.</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      {oc.esDemo && <Aviso tipo="info">Dato de demostración.</Aviso>}

      <div className="mb-5"><AccionesOrden accion={cambiarEstadoOrdenAccion.bind(null, oc.id)} opciones={opciones} /></div>

      <section className="tarjeta mb-5 grid gap-3 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div><span className="text-gray-500">Proveedor</span><br />{oc.proveedor ? <Link className="text-marca-700 hover:underline" href={`/proveedores/${oc.proveedor.id}`}>{oc.proveedor.razonSocial}</Link> : "— (definir antes de emitir)"}</div>
        <div><span className="text-gray-500">Depósito de destino</span><br />{oc.deposito.nombre}</div>
        <div><span className="text-gray-500">Centro de costo</span><br />{await nombreCentro(oc.centroCosto)}{oc.equipo && <> · {oc.equipo.patente ?? oc.equipo.interno}</>}{oc.campo && <> · {oc.campo.nombre}</>}</div>
        <div><span className="text-gray-500">Entrega prevista · pago</span><br />{fecha(oc.fechaEntrega)} · {oc.condicionPago ?? "—"}</div>
        <div><span className="text-gray-500">Creada por</span><br />{quien(oc.creadoPorId)}</div>
        <div><span className="text-gray-500">Aprobada por</span><br />{oc.aprobadoPorId ? `${quien(oc.aprobadoPorId)} (${fecha(oc.aprobadoEn)})` : "—"}</div>
        {oc.observaciones && <div className="sm:col-span-2"><span className="text-gray-500">Observaciones</span><br />{oc.observaciones}</div>}
      </section>

      <section className="tarjeta mb-5 overflow-x-auto">
        <table className="tabla">
          <thead><tr><th>Artículo</th><th className="text-right">Cantidad</th><th className="text-right">Recibido</th><th className="text-right">Precio unit.</th><th className="text-right">IVA</th><th className="text-right">Subtotal</th></tr></thead>
          <tbody>
            {oc.items.map((i) => (
              <tr key={i.id}>
                <td>{i.articulo.nombre}{i.detalle && <div className="text-xs text-gray-500">{i.detalle}</div>}</td>
                <td className="text-right">{num(i.cantidad)} {i.articulo.unidad.toLowerCase()}</td>
                <td className="text-right">{new Decimal(i.cantidadRecibida.toString()).gte(new Decimal(i.cantidad.toString())) ? <span className="text-green-700">{num(i.cantidadRecibida)} ✓</span> : num(i.cantidadRecibida)}</td>
                <td className="text-right">{importeEn(i.precioUnitario, i.moneda)}</td>
                <td className="text-right">{num(i.alicuotaIva)} %</td>
                <td className="text-right">{importeEn(i.subtotal, i.moneda)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="text-sm">
            {/* FB-495: los renglones en pesos y en dólares se suman aparte */}
            {([["ARS", oc.subtotal, oc.iva, oc.total], ["USD", oc.subtotalUsd, oc.ivaUsd, oc.totalUsd]] as const).filter(([m]) => oc.items.some((i) => i.moneda === m)).map(([m, s, iv, t]) => (
              <Fragment key={m}>
                <tr><td colSpan={5} className="text-right text-gray-500">Subtotal{m === "USD" ? " en dólares" : oc.items.some((i) => i.moneda === "USD") ? " en pesos" : ""}</td><td className="text-right">{importeEn(s, m)}</td></tr>
                <tr><td colSpan={5} className="text-right text-gray-500">IVA</td><td className="text-right">{importeEn(iv, m)}</td></tr>
                <tr><td colSpan={5} className="text-right font-semibold">Total{m === "USD" ? " en dólares" : oc.items.some((i) => i.moneda === "USD") ? " en pesos" : ""}</td><td className="text-right font-semibold">{importeEn(t, m)}</td></tr>
              </Fragment>
            ))}
          </tfoot>
        </table>
      </section>

      {puedeRecibir && (
        <section className="tarjeta mb-5 p-4">
          <h2 className="mb-3 font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">Recibir mercadería</h2>
          <FormRecepcion accion={recibirAccion.bind(null, oc.id)} pendientes={pendientes} depositos={depositos.map((d) => ({ valor: String(d.id), etiqueta: d.nombre }))} depositoId={String(oc.depositoId)} />
        </section>
      )}
      {estado === "APROBADA" && <Aviso tipo="info">Para registrar la recepción, primero emití la orden (enviala al proveedor).</Aviso>}

      <section className="tarjeta mb-5 p-4 text-sm">
        <h2 className="mb-2 font-semibold">Recepciones</h2>
        {oc.recepciones.length === 0 ? <Vacio>Todavía no se recibió mercadería.</Vacio> : (
          <ul className="space-y-2">
            {oc.recepciones.map((r) => (
              <li key={r.id} className="rounded-md border border-gray-100 p-2">
                <span className="font-medium">{numeroRecepcion(r.numero)}</span> · {fecha(r.fecha)} · {r.deposito.nombre}{r.remito && <> · remito {r.remito}</>} · {quien(r.usuarioId)}
                <div className="text-xs text-gray-600">{r.items.map((x) => `${x.itemOrden.articulo.nombre}: ${num(x.cantidad)} a ${pesos(x.costoUnitario)}`).join(" · ")}{r.cotizacion && ` (lo que está en dólares, pasado a pesos con el dólar divisa a ${pesos(r.cotizacion)})`}</div>
                {r.cubiertas.length > 0 && <div className="text-xs">Cubiertas: {r.cubiertas.map((c, k) => <span key={c.id}>{k > 0 && ", "}<Link className="text-marca-700 hover:underline" href={`/flota/cubiertas?cubierta=${c.id}`}>{c.codigo}</Link></span>)}</div>}
                {r.observaciones && <div className="text-xs text-gray-500">{r.observaciones}</div>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {(oc.comprobantes.length > 0 || (["EMITIDA", "PARCIAL", "RECIBIDA"].includes(oc.estado) && tienePermiso(u, "comprobantes_proveedores.crear"))) && (
        <section className="tarjeta mb-5 p-4 text-sm">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Facturas del proveedor</h2>
            {tienePermiso(u, "comprobantes_proveedores.crear") && oc.proveedorId && <Link href={`/facturas-proveedores/nueva?proveedor=${oc.proveedorId}&orden=${oc.id}`} className="btn-secundario">+ Cargar factura</Link>}
          </div>
          {oc.comprobantes.length === 0 ? <p className="text-gray-500">Todavía no se cargó la factura.</p> : <ul className="space-y-1">{oc.comprobantes.map((c) => <li key={c.id} className={c.estado === "ANULADO" ? "text-gray-500 line-through" : ""}><Link className="text-marca-700 hover:underline" href={`/facturas-proveedores/${c.id}`}>{nombreComprobante(c)}</Link> · {fecha(c.fecha)} · {pesos(c.total)}</li>)}</ul>}
        </section>
      )}

      <section className="tarjeta p-4 text-sm">
        <h2 className="mb-2 font-semibold">Historial</h2>
        <ul className="space-y-1">
          {oc.historial.map((h) => <li key={h.id}>{h.fecha.toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })} · {h.desde ? `${infoEstadoOC(h.desde).nombre} → ` : ""}<b>{infoEstadoOC(h.hacia).nombre}</b> · {quien(h.usuarioId)}{h.observacion && <span className="text-gray-500"> — {h.observacion}</span>}</li>)}
        </ul>
      </section>
    </>
  );
}
