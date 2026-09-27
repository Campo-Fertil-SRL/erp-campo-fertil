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

  const [camiones, activos, viajes] = await Promise.all([
    prisma.equipo.findMany({ where: { activo: true, categoria: "CAMION" }, include: { estado: true, choferHabitual: true }, orderBy: [{ interno: "asc" }] }),
    prisma.viaje.findMany({ where: { estado: { in: ESTADOS_ACTIVOS }, camionId: { not: null } }, include: { origen: true, destino: true, cliente: true, chofer: true, acoplado: true }, orderBy: { fecha: "desc" } }),
    prisma.viaje.findMany({ where: periodo, include: { cliente: true, origen: true, destino: true, viajeRetorno: { include: { destino: true, cliente: true } }, viajeIda: true } }),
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

  // Facturación: finalizados facturados y pendientes de facturar
  const finalizados = viajes.filter((v) => v.estado === "FINALIZADO" && Number(v.importe) > 0);
  const facturados = finalizados.filter((v) => v.facturaId);
  const pendientes = finalizados.filter((v) => !v.facturaId);
  const suma = (l: typeof viajes) => l.reduce((a, v) => a + Number(v.importe), 0);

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
        <Kpi titulo="Facturados" valor={facturados.length} detalle={pesos(suma(facturados))} />
        <Kpi titulo="Pendientes de facturar" valor={pendientes.length} detalle={pesos(suma(pendientes))} href="/facturas/nueva" />
        <Kpi titulo="Con retorno" valor={`${conRetorno.length} de ${idas.length}`} detalle={idas.length ? `${Math.round((conRetorno.length / idas.length) * 100)} % de los viajes con destino de retorno` : "Sin viajes con destino de retorno"} />
      </section>

      <section className="tarjeta mb-5 overflow-x-auto p-4">
        <h2 className="mb-3 text-sm font-semibold">Estado de los camiones (hoy)</h2>
        {camiones.length === 0 ? <Vacio>No hay tractores cargados.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Camión</th><th>Estado</th><th>Viaje</th><th>Recorrido</th><th>Cliente</th><th>Chofer</th></tr></thead>
            <tbody>
              {camiones.map((c) => {
                const v = activos.find((x) => x.camionId === c.id);
                return (
                  <tr key={c.id}>
                    <td className="whitespace-nowrap font-medium"><Link className="text-marca-700 hover:underline" href={`/camiones/${c.id}`}>{c.patente ?? "—"}</Link> <span className="text-xs text-gray-500">{c.interno}</span></td>
                    <td>{v ? <Insignia color="blue">En viaje</Insignia> : <Insignia color={c.estado.nombre === "Disponible" ? "green" : "amber"}>{c.estado.nombre}</Insignia>}</td>
                    <td>{v ? <Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{numeroViaje(v.numero)}</Link> : "—"}{v && <span className="block text-xs text-gray-500">desde {fecha(v.fecha)}</span>}</td>
                    <td>{v ? `${v.origen.nombre} → ${v.destino.nombre}` : "—"}</td>
                    <td>{v?.cliente.razonSocial ?? "—"}</td>
                    <td>{v?.chofer ? `${v.chofer.apellido}, ${v.chofer.nombre}` : c.choferHabitual ? <span className="text-gray-500">{c.choferHabitual.apellido}, {c.choferHabitual.nombre}</span> : "—"}</td>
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
                    <td>{v.viajeRetorno ? <><Insignia color="green">Con retorno</Insignia> <Link className="text-marca-700 hover:underline" href={`/viajes/${v.viajeRetorno.id}`}>{numeroViaje(v.viajeRetorno.numero)}</Link> <span className="text-xs text-gray-500">{v.viajeRetorno.cliente.razonSocial} → {v.viajeRetorno.destino.nombre}</span></> : <Insignia color={v.retornoEstado === "VACIO" ? "orange" : v.retornoEstado === "PENDIENTE" ? "amber" : "gray"}>{v.retornoEstado === "VACIO" ? "Regresó vacío" : v.retornoEstado === "PENDIENTE" ? "Retorno pendiente" : "Sin retorno"}</Insignia>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <section className="tarjeta mt-5 overflow-x-auto p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Pendientes de facturar ({pendientes.length} · {pesos(suma(pendientes))})</h2>
          {pendientes.length > 0 && <Link href="/facturas/nueva" className="btn-secundario !py-1.5 text-sm">Facturar</Link>}
        </div>
        {pendientes.length === 0 ? <Vacio>Todos los viajes finalizados del período están facturados.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Viaje</th><th>Fecha</th><th>Cliente</th><th>Recorrido</th><th className="text-right">Neto sin IVA</th></tr></thead>
            <tbody>{pendientes.map((v) => <tr key={v.id}><td><Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{numeroViaje(v.numero)}</Link></td><td>{fecha(v.fecha)}</td><td>{v.cliente.razonSocial}</td><td>{v.origen.nombre} → {v.destino.nombre}</td><td className="text-right">{pesos(v.importe)}</td></tr>)}</tbody>
          </table>
        )}
      </section>
    </>
  );
}
