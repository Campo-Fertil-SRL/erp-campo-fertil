import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { ESTADOS_ACTIVOS, numeroViaje } from "@/lib/viajes/calculos";
import { Encabezado, Insignia, Kpi, Vacio } from "@/components/ui";

export const metadata = { title: "Tablero de transporte" };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const aFecha = (s: string | undefined, def: Date) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : def);

/** Tablero de Transporte (FB-032): estado de cada camión, fletes del período, clientes, retornos y facturación. */
export default async function TableroTransporte({ searchParams }: { searchParams: Promise<{ desde?: string; hasta?: string }> }) {
  await requerirPermisoPagina("viajes.ver");
  const sp = await searchParams;
  const hoy = new Date(`${iso(new Date())}T00:00:00Z`);
  const desde = aFecha(sp.desde, new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 1)));
  const hasta = aFecha(sp.hasta, hoy);
  const periodo = { fecha: { gte: desde, lte: hasta }, estado: { not: "CANCELADO" } };

  const [camiones, activos, viajes, unidades, facturadosPeriodo, pendientesTodos] = await Promise.all([
    prisma.equipo.findMany({ where: { activo: true, categoria: "CAMION" }, include: { estado: true, choferHabitual: true }, orderBy: [{ interno: "asc" }] }),
    prisma.viaje.findMany({ where: { camionId: { not: null }, OR: [{ estado: { in: ESTADOS_ACTIVOS } }, { estado: "PENDIENTE", viajeIdaId: { not: null } }] }, include: { origen: true, destino: true, cliente: true, chofer: true, acoplado: true, retornoOrigen: true, retornoDestino: true }, orderBy: { fecha: "desc" } }),
    prisma.viaje.findMany({ where: periodo, include: { cliente: true, origen: true, destino: true, viajeRetorno: { include: { destino: true, cliente: true } }, viajeIda: true } }),
    prisma.unidad.findMany({ where: { activo: true }, include: { acoplado: true } }),
    // Facturación por FECHA DE FACTURA (FB-038): viajes cuya factura se emitió en el período
    prisma.viaje.findMany({ where: { factura: { fecha: { gte: desde, lte: hasta }, estado: { not: "ANULADO" } } }, select: { importe: true } }),
    // Pendientes de facturar: todos los finalizados sin factura hasta la fecha elegida
    prisma.viaje.findMany({ where: { estado: "FINALIZADO", facturaId: null, importe: { gt: 0 }, fecha: { lte: hasta }, cliente: { interno: false } }, include: { cliente: true, origen: true, destino: true }, orderBy: { fecha: "asc" } }),
  ]);

  // Clientes a los que más se viaja en el período
  const porCliente = new Map<number, { nombre: string; viajes: number; tn: number; neto: number }>();
  for (const v of viajes) {
    const c = porCliente.get(v.clienteId) ?? { nombre: v.cliente.razonSocial, viajes: 0, tn: 0, neto: 0 };
    c.viajes++; c.tn += Number(v.toneladasDestino ?? v.toneladas ?? 0); c.neto += Number(v.importe);
    porCliente.set(v.clienteId, c);
  }
  const ranking = [...porCliente.values()].sort((a, b) => b.viajes - a.viajes || b.neto - a.neto);
  const tnTotal = viajes.reduce((a, v) => a + Number(v.toneladasDestino ?? v.toneladas ?? 0), 0);

  // Retornos: viajes de ida que tuvieron (o no) un viaje de vuelta
  const idas = viajes.filter((v) => !v.viajeIdaId && v.retornoEstado !== "NO_APLICA");
  const conRetorno = idas.filter((v) => v.viajeRetorno);
  const sinRetorno = idas.filter((v) => !v.viajeRetorno);

  const suma = (l: { importe: { toString(): string } }[]) => l.reduce((a, v) => a + Number(v.importe.toString()), 0);
  const facturados = facturadosPeriodo;
  const pendientes = pendientesTodos;

  return (
    <>
      <Encabezado titulo="Tablero de transporte" subtitulo={`Del ${fecha(desde)} al ${fecha(hasta)} · montos netos sin IVA`}>
        <Link href="/viajes/nuevo" className="btn-primario">+ Nuevo viaje</Link>
      </Encabezado>
      <form className="mb-5 flex flex-wrap items-end gap-2">
        <label><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={iso(desde)} className="input w-auto" /></label>
        <label><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={iso(hasta)} className="input w-auto" /></label>
        <button className="btn-secundario">Ver período</button>
      </form>

      <section className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo="Fletes del período" valor={viajes.length} detalle={`${num(tnTotal)} t · ${pesos(suma(viajes))}`} href={`/viajes?desde=${iso(desde)}&hasta=${iso(hasta)}`} />
        <Kpi titulo="Facturados en el período" valor={facturados.length} detalle={`${pesos(suma(facturados))} · por fecha de factura`} />
        <Kpi titulo="Pendientes de facturar" valor={pendientes.length} detalle={`${pesos(suma(pendientes))} · finalizados sin factura`} href="/facturas/nueva" />
        <Kpi titulo="Con retorno" valor={`${conRetorno.length} de ${idas.length}`} detalle={idas.length ? `${Math.round((conRetorno.length / idas.length) * 100)} % de los viajes con destino de retorno` : "Sin viajes con destino de retorno"} />
      </section>

      <section className="tarjeta mb-5 overflow-x-auto p-4">
        <h2 className="mb-3 text-sm font-semibold">Estado de los camiones (hoy)</h2>
        {camiones.length === 0 ? <Vacio>No hay tractores cargados.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Unidad (tractor + acoplado)</th><th>Estado</th><th>Viaje</th><th>Recorrido</th><th>Cliente</th><th>Chofer</th><th>Retorno</th></tr></thead>
            <tbody>
              {camiones.map((c) => {
                // Si la ida ya descargó y el retorno espera cargar, se muestra el retorno; si no, el viaje en curso
                const deCamion = activos.filter((x) => x.camionId === c.id);
                const v = deCamion.find((x) => x.estado !== "PENDIENTE") ?? deCamion[0];
                const acoplado = v ? v.acoplado : unidades.find((u) => u.camionId === c.id)?.acoplado ?? null;
                return (
                  <tr key={c.id}>
                    <td className="whitespace-nowrap font-medium"><Link className="text-marca-700 hover:underline" href={`/camiones/${c.id}`}>{c.patente ?? c.interno}</Link>{acoplado && <> + {acoplado.patente ?? acoplado.interno}</>} <span className="block text-xs font-normal text-gray-500">{c.interno}</span></td>
                    <td>{v ? (v.estado === "PENDIENTE" ? <Insignia color="amber">Retorno: esperando carga</Insignia> : <Insignia color="blue">En viaje</Insignia>) : <Insignia color={c.estado.nombre === "Disponible" ? "green" : "amber"}>{c.estado.nombre}</Insignia>}</td>
                    <td>{v ? <Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{numeroViaje(v.numero)}</Link> : "—"}{v && <span className="block text-xs text-gray-500">desde {fecha(v.fecha)}</span>}</td>
                    <td>{v ? `${v.origen.nombre} → ${v.destino.nombre}` : "—"}</td>
                    <td>{v?.cliente.razonSocial ?? "—"}</td>
                    <td>{v?.chofer ? `${v.chofer.apellido}, ${v.chofer.nombre}` : c.choferHabitual ? <span className="text-gray-500">{c.choferHabitual.apellido}, {c.choferHabitual.nombre}</span> : "—"}</td>
                    <td>{!v ? "—" : v.retornoEstado === "ANULADO" ? <Insignia color="red">Retorno anulado</Insignia> : v.retornoDestino ? `${(v.retornoOrigen ?? v.destino).nombre} → ${v.retornoDestino.nombre}` : v.retornoEstado === "SIN_RETORNO" ? <span className="text-gray-500">Sin retorno</span> : v.retornoEstado === "PENDIENTE" ? <span className="text-amber-700">A definir</span> : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="tarjeta overflow-x-auto p-4">
          <h2 className="mb-3 text-sm font-semibold">¿A quién se viaja más?</h2>
          {ranking.length === 0 ? <Vacio>Sin viajes en el período.</Vacio> : (
            <table className="tabla">
              <thead><tr><th>Cliente</th><th className="text-right">Viajes</th><th className="text-right">Toneladas</th><th className="text-right">Facturación neta</th></tr></thead>
              <tbody>{ranking.slice(0, 15).map((c) => <tr key={c.nombre}><td>{c.nombre}</td><td className="text-right">{c.viajes}</td><td className="text-right">{num(c.tn)}</td><td className="text-right">{pesos(c.neto)}</td></tr>)}</tbody>
            </table>
          )}
        </section>

        <section className="tarjeta overflow-x-auto p-4">
          <h2 className="mb-3 text-sm font-semibold">Retornos</h2>
          {idas.length === 0 ? <Vacio>Ningún viaje del período fue a un destino que requiere retorno.</Vacio> : (
            <table className="tabla">
              <thead><tr><th>Viaje de ida</th><th>Destino</th><th>Retorno</th></tr></thead>
              <tbody>
                {[...conRetorno, ...sinRetorno].map((v) => (
                  <tr key={v.id}>
                    <td><Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{numeroViaje(v.numero)}</Link> <span className="text-xs text-gray-500">{fecha(v.fecha)}</span></td>
                    <td>{v.destino.nombre}</td>
                    <td>{v.viajeRetorno ? <><Insignia color="green">Con retorno</Insignia> <Link className="text-marca-700 hover:underline" href={`/viajes/${v.viajeRetorno.id}`}>{numeroViaje(v.viajeRetorno.numero)}</Link> <span className="text-xs text-gray-500">{v.viajeRetorno.cliente.razonSocial} → {v.viajeRetorno.destino.nombre}</span></> : <Insignia color={v.retornoEstado === "ANULADO" ? "red" : v.retornoEstado === "VACIO" ? "orange" : v.retornoEstado === "PENDIENTE" ? "amber" : "gray"}>{v.retornoEstado === "ANULADO" ? "Retorno anulado" : v.retornoEstado === "VACIO" ? "Regresó vacío" : v.retornoEstado === "PENDIENTE" ? "Retorno pendiente" : "Sin retorno"}</Insignia>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <section className="tarjeta mt-5 overflow-x-auto p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Pendientes de facturar ({pendientes.length} · {pesos(suma(pendientes))}) · viajes finalizados sin factura hasta el {fecha(hasta)}</h2>
          {pendientes.length > 0 && <Link href="/facturas/nueva" className="btn-secundario !py-1.5 text-sm">Facturar</Link>}
        </div>
        {pendientes.length === 0 ? <Vacio>No hay viajes finalizados sin facturar.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Viaje</th><th>Fecha</th><th>Cliente</th><th>Recorrido</th><th className="text-right">Neto sin IVA</th></tr></thead>
            <tbody>{pendientes.map((v) => <tr key={v.id}><td><Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{numeroViaje(v.numero)}</Link></td><td>{fecha(v.fecha)}</td><td>{v.cliente.razonSocial}</td><td>{v.origen.nombre} → {v.destino.nombre}</td><td className="text-right">{pesos(v.importe)}</td></tr>)}</tbody>
          </table>
        )}
      </section>
    </>
  );
}
