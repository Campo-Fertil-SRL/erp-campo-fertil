import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { ESTADOS_ACTIVOS, faltantesViaje, numeroViaje } from "@/lib/viajes/calculos";
import { repararEquiposSinViaje } from "@/lib/viajes/servicio";
import { Encabezado, Insignia, Kpi, Vacio } from "@/components/ui";
import { COLOR_ESTADO_UNIDAD } from "@/lib/flota/estadosUnidad";

export const metadata = { title: "Tablero de transporte" };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const aFecha = (s: string | undefined, def: Date) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : def);

/** Tablero de Transporte (FB-032): estado de cada camión, fletes del período, clientes y retornos. La facturación no se lleva por acá (FB-082). */
export default async function TableroTransporte({ searchParams }: { searchParams: Promise<{ desde?: string; hasta?: string }> }) {
  const u = await requerirPermisoPagina("viajes.ver");
  await repararEquiposSinViaje(u.id); // FB-140: ningún camión queda «En viaje» sin un viaje en curso
  const sp = await searchParams;
  const hoy = new Date(`${iso(new Date())}T00:00:00Z`);
  const desde = aFecha(sp.desde, new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 1)));
  const hasta = aFecha(sp.hasta, hoy);
  const periodo = { fecha: { gte: desde, lte: hasta }, estado: { not: "CANCELADO" } };

  const [camiones, activos, viajes, unidades] = await Promise.all([
    prisma.equipo.findMany({ where: { activo: true, categoria: "CAMION" }, include: { estado: true, choferHabitual: true }, orderBy: [{ interno: "asc" }] }),
    prisma.viaje.findMany({ where: { camionId: { not: null }, OR: [{ estado: { in: ESTADOS_ACTIVOS } }, { estado: "PENDIENTE", viajeIdaId: { not: null } }] }, include: { origen: true, destino: true, cliente: true, chofer: true, acoplado: true, retornoOrigen: true, retornoDestino: true }, orderBy: { fecha: "desc" } }),
    prisma.viaje.findMany({ where: periodo, include: { cliente: true, origen: true, destino: true, viajeRetorno: { include: { destino: true, cliente: true } }, viajeIda: true } }),
    prisma.unidad.findMany({ where: { activo: true }, include: { acoplado: true } }),
  ]);
  // FB-172: los camiones en el orden de la prioridad de carga de su unidad (sin prioridad, al final)
  const prioridad = (camionId: number) => unidades.find((x) => x.camionId === camionId)?.prioridadCarga ?? null;
  camiones.sort((a, b) => (prioridad(a.id) ?? 1e9) - (prioridad(b.id) ?? 1e9) || a.interno.localeCompare(b.interno));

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

  return (
    <>
      <Encabezado titulo="Tablero de transporte" subtitulo={`Del ${fecha(desde)} al ${fecha(hasta)} · montos netos sin IVA`}>
        <Link href="/transporte/prioridad" className="btn-secundario">Estado y prioridad de carga</Link>
        <Link href="/viajes/nuevo" className="btn-primario">+ Nuevo viaje</Link>
      </Encabezado>
      <form className="mb-5 flex flex-wrap items-end gap-2">
        <label><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={iso(desde)} className="input w-auto" /></label>
        <label><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={iso(hasta)} className="input w-auto" /></label>
        <button className="btn-secundario">Ver período</button>
      </form>

      <section className="mb-5 grid grid-cols-2 gap-3">
        <Kpi titulo="Fletes del período" valor={viajes.length} detalle={`${num(tnTotal)} t · ${pesos(suma(viajes))}`} href={`/viajes?desde=${iso(desde)}&hasta=${iso(hasta)}`} />
        <Kpi titulo="Con retorno" valor={`${conRetorno.length} de ${idas.length}`} detalle={idas.length ? `${Math.round((conRetorno.length / idas.length) * 100)} % de los viajes con destino de retorno` : "Sin viajes con destino de retorno"} />
      </section>

      <section className="tarjeta mb-5 overflow-x-auto p-4">
        <h2 className="mb-3 text-sm font-semibold">Estado de los camiones (hoy), por prioridad de carga
          {/* FB-211 */}
          {(() => { const n = activos.filter((x) => faltantesViaje(x).length).length; return n ? <span className="ml-2 font-normal"><Insignia color="amber">{n} viaje(s) pendiente(s) de completar</Insignia></span> : null; })()}
        </h2>
        {camiones.length === 0 ? <Vacio>No hay tractores cargados.</Vacio> : (
          <table className="tabla">
            <thead><tr><th className="text-center">Prioridad</th><th>Unidad (tractor + acoplado)</th><th>Estado</th><th>Viaje</th><th>Recorrido</th><th>Cliente</th><th>Chofer</th><th>Retorno</th></tr></thead>
            <tbody>
              {camiones.map((c) => {
                // Si la ida ya descargó y el retorno espera cargar, se muestra el retorno; si no, el viaje en curso
                const deCamion = activos.filter((x) => x.camionId === c.id);
                const v = deCamion.find((x) => x.estado !== "PENDIENTE") ?? deCamion[0];
                const acoplado = v ? v.acoplado : unidades.find((u) => u.camionId === c.id)?.acoplado ?? null;
                return (
                  <tr key={c.id}>
                    <td className="text-center text-base font-semibold">{prioridad(c.id) ?? <span className="text-sm font-normal text-gray-400">—</span>}</td>
                    <td className="whitespace-nowrap font-medium"><Link className="text-marca-700 hover:underline" href={`/camiones/${c.id}`}>{c.patente ?? c.interno}</Link>{acoplado && <> + {acoplado.patente ?? acoplado.interno}</>} <span className="block text-xs font-normal text-gray-500">{c.interno}</span></td>
                    <td>{v && v.estado === "PENDIENTE" && c.estado.nombre === "Disponible" ? <Insignia color="amber">Retorno: esperando carga</Insignia> : <Insignia color={COLOR_ESTADO_UNIDAD[c.estado.nombre] ?? "gray"}>{c.estado.nombre}</Insignia>}</td>
                    <td>{v ? <Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{numeroViaje(v.numero)}</Link> : "—"}{v && <span className="block text-xs text-gray-500">desde {fecha(v.fecha)}</span>}
                      {/* FB-211: viajes en curso a los que les faltan datos (también el anterior que espera la descarga) */}
                      {deCamion.map((x) => ({ x, falta: faltantesViaje(x) })).filter((p) => p.falta.length).map(({ x, falta }) => (
                        <span key={x.id} className="mt-1 block" title={`Falta: ${falta.join(", ")}`}>
                          <Link href={`/viajes/${x.id}/editar`}><Insignia color="amber">Pendiente de completar{x.id !== v?.id ? ` · ${numeroViaje(x.numero)}` : ""}</Insignia></Link>
                          <span className="block text-xs text-amber-800">Falta: {falta.join(", ")}</span>
                        </span>
                      ))}
                    </td>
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

    </>
  );
}
