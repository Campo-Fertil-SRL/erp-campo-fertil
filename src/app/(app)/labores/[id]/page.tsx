import Link from "next/link";
import { CATEGORIAS_INSUMO_MANUAL } from "@/lib/agro/labores";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { HistorialAuditoria } from "@/components/HistorialAuditoria";
import { anularLaborAccion } from "../acciones";

export default async function DetalleLabor({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const u = await requerirPermisoPagina("labores.ver");
  const id = Number((await params).id);
  const l = Number.isInteger(id)
    ? await prisma.labor.findUnique({ where: { id }, include: { campania: true, campo: true, lote: { include: { campo: true } }, siembra: { include: { cultivo: true } }, tipoLabor: true, contratista: true, equipo: true, consumos: { include: { articulo: true, deposito: true }, orderBy: { id: "asc" } }, insumosManuales: { orderBy: { id: "asc" } } } })
    : null;
  if (!l) notFound();
  const ok = (await searchParams).ok;
  const consumos = l.consumos.filter((c) => c.tipo === "CONSUMO");
  const ha = Number(l.hectareas);
  // FB-342: las otras partes de una labor repartida en varios campos / lotes
  const grupo = l.grupo ? await prisma.labor.findMany({ where: { grupo: l.grupo }, orderBy: { id: "asc" }, select: { id: true, hectareas: true, anulada: true, campo: { select: { nombre: true } }, lote: { select: { nombre: true, campo: { select: { nombre: true } } } } } }) : [];
  return (
    <>
      <Encabezado titulo={`${l.tipoLabor.nombre} · ${l.campo?.nombre ?? l.lote?.campo.nombre ?? ""}${l.lote ? ` ${l.lote.nombre}` : " (todo el campo)"}`} subtitulo={`${fecha(l.fecha)} · campaña ${l.campania.nombre}${l.siembra ? ` · ${l.siembra.cultivo.nombre}` : ""}`} volver="/labores">
        {l.anulada && <Insignia color="red">Anulada</Insignia>}
        {!l.anulada && tienePermiso(u, "labores.editar") && <Link href={`/labores/${id}/editar`} className="btn-secundario">Modificar</Link>}
      </Encabezado>
      {grupo.length > 1 && <Aviso tipo="info"><b>Labor repartida en {grupo.length} campos / lotes</b> ({num(grupo.reduce((t, g) => t + Number(g.hectareas), 0))} ha en total): {grupo.map((g, i) => <span key={g.id}>{i > 0 && " · "}{g.id === l.id ? <b>{g.campo?.nombre ?? g.lote?.campo.nombre}{g.lote ? ` ${g.lote.nombre}` : ""} {num(g.hectareas)} ha (esta)</b> : <Link className="underline" href={`/labores/${g.id}`}>{g.campo?.nombre ?? g.lote?.campo.nombre}{g.lote ? ` ${g.lote.nombre}` : ""} {num(g.hectareas)} ha</Link>}{g.anulada ? " (anulada)" : ""}</span>)}. Cada parte se anula por separado.</Aviso>}
      {ok === "1" && <Aviso>Labor registrada.{consumos.length ? " Los insumos del depósito se descontaron del stock." : ""}</Aviso>}
      {ok === "editada" && <Aviso>Labor modificada.{consumos.length ? " Los insumos se volvieron a descontar del stock con los datos corregidos." : ""}</Aviso>}
      {ok === "anulada" && <Aviso>Labor anulada: los insumos volvieron al stock al mismo costo.</Aviso>}
      <div className="grid gap-5 lg:grid-cols-3">
        <section className="tarjeta p-4 lg:col-span-2">
          <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
            <div><p className="text-xs text-gray-500">Hectáreas</p><p className="font-medium">{num(l.hectareas)}</p></div>
            <div><p className="text-xs text-gray-500">Horas</p><p className="font-medium">{num(l.horas)}</p></div>
            <div><p className="text-xs text-gray-500">Combustible</p><p className="font-medium">{l.combustibleLitros ? `${num(l.combustibleLitros)} l` : "—"}</p></div>
            <div><p className="text-xs text-gray-500">Equipo</p><p className="font-medium">{l.equipo ? `${l.equipo.interno} ${l.equipo.marca ?? ""}` : "—"}</p></div>
            <div><p className="text-xs text-gray-500">Operador</p><p className="font-medium">{l.operador ?? "—"}</p></div>
            <div><p className="text-xs text-gray-500">Contratista</p><p className="font-medium">{l.contratista?.razonSocial ?? "—"}</p></div>
            {l.siembra && <div className="col-span-full"><p className="text-xs text-gray-500">Siembra</p><Link className="text-marca-700 hover:underline" href={`/siembras/${l.siembra.id}`}>{l.siembra.nombre}</Link></div>}
          </div>
          {l.observaciones && <p className="mt-3 text-sm text-gray-600">{l.observaciones}</p>}
        </section>
        <section className="tarjeta p-4 text-sm">
          <h2 className="mb-2 font-semibold">Costo</h2>
          <table className="w-full">
            <tbody>
              <tr><td>Insumos{l.insumosManuales.length && consumos.length ? " (a mano y del stock)" : consumos.length ? " (del stock)" : l.insumosManuales.length ? " (cargados a mano)" : ""}</td><td className="text-right">{pesos(l.costoInsumos)}</td></tr>
              <tr><td>Servicio / labor</td><td className="text-right">{!l.contratistaId && Number(l.costoServicio) === 0 ? <span className="text-xs text-amber-700">Propio: pendiente</span> : pesos(l.costoServicio)}</td></tr>
              {l.precioHa && <tr><td colSpan={2} className="text-xs text-gray-500">{num(Number(l.hectareas))} ha × {l.monedaPrecio === "USD" ? "US$" : "$"} {num(Number(l.precioHa))}/ha · dólar divisa $ {num(Number(l.dolarPrecio))}{l.costoServicioUsd ? ` · US$ ${num(Number(l.costoServicioUsd))}` : ""}</td></tr>}
              <tr className="border-t font-semibold"><td>Total</td><td className="text-right">{pesos(l.costoTotal)}</td></tr>
              <tr className="text-gray-500"><td>Por hectárea</td><td className="text-right">{ha ? pesos(Number(l.costoTotal) / ha) : "—"}</td></tr>
            </tbody>
          </table>
        </section>
      </div>
      <section className="tarjeta mt-5 overflow-x-auto p-4">
        <h2 className="mb-2 text-sm font-semibold">Insumos consumidos</h2>
        {/* FB-268: cargados a mano (no salen del stock) */}
        {l.insumosManuales.length > 0 && (
          <table className="tabla mb-3">
            <thead><tr><th>Insumo (cargado a mano)</th><th>Tipo</th><th className="text-right">Cantidad</th><th>Valor</th><th>Fecha de compra · dólar divisa</th><th className="text-right">US$</th><th className="text-right">Importe</th></tr></thead>
            <tbody>{l.insumosManuales.map((m) => (
              <tr key={m.id}>
                <td>{m.descripcion}</td><td>{CATEGORIAS_INSUMO_MANUAL[m.categoria] ?? m.categoria}</td><td className="text-right">{m.cantidad ? `${num(Number(m.cantidad))} ${m.unidad ?? ""}` : "—"}</td>
                <td className="whitespace-nowrap">{m.valor ? `${m.moneda === "USD" ? "US$" : "$"} ${num(Number(m.valor))}${m.porHa ? "/ha" : m.cantidad && Math.abs(Number(m.valor) * Number(m.cantidad) - Number(m.moneda === "USD" ? m.importeUsd : m.importe)) < 0.02 ? ` por ${m.unidad || "unidad"}` : " total"}` : "—"}</td>
                <td className="whitespace-nowrap text-xs">{m.fechaCompra ? fecha(m.fechaCompra) : "—"}{m.dolar ? ` · $ ${num(Number(m.dolar))}` : ""}</td>
                <td className="text-right">{m.importeUsd ? num(Number(m.importeUsd)) : "—"}</td><td className="text-right">{pesos(m.importe)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
        {consumos.length === 0 ? (l.insumosManuales.length ? null : <p className="text-sm text-gray-500">Sin insumos.</p>) : (
          <table className="tabla">
            <thead><tr><th>Insumo</th><th>Depósito</th><th className="text-right">Cantidad</th><th className="text-right">Dosis/ha</th><th className="text-right">Costo unit.</th><th className="text-right">Costo</th></tr></thead>
            <tbody>
              {consumos.map((c) => (
                <tr key={c.id}>
                  <td>{c.articulo.nombre}</td><td>{c.deposito.nombre}</td>
                  <td className="text-right">{num(Math.abs(Number(c.cantidad)))} {c.articulo.unidad.toLowerCase()}</td>
                  <td className="text-right">{ha ? num(Math.abs(Number(c.cantidad)) / ha) : "—"}</td>
                  <td className="text-right">{pesos(c.costoUnitario)}</td><td className="text-right">{pesos(Math.abs(Number(c.costoTotal)))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {!l.anulada && tienePermiso(u, "labores.anular") && (
        <form action={anularLaborAccion.bind(null, id)} className="tarjeta mt-5 flex flex-wrap items-end gap-2 p-4">
          <div className="min-w-64 flex-1"><label className="etiqueta">Motivo de anulación</label><input name="motivo" className="input" required /></div>
          <button className="btn-peligro">Anular labor{consumos.length ? " (devuelve los insumos al stock)" : ""}</button>
        </form>
      )}
      {tienePermiso(u, "auditoria.ver") && <HistorialAuditoria modulos={["labores"]} registroId={id} />}
    </>
  );
}
