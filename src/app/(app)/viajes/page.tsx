import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ESTADOS_VIAJE, diferenciaToneladas, infoEstado, numeroViaje } from "@/lib/viajes/calculos";
import { tn, fecha, num, pesos } from "@/lib/formato";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";

export const metadata = { title: "Viajes" };
const POR_PAGINA = 50;

export default async function Viajes({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("viajes.ver");
  const sp = await searchParams;
  const pagina = Math.max(1, Number(sp.pagina) || 1);
  const where: Record<string, unknown> = {};
  if (sp.estado === "activos") where.estado = { in: ["PENDIENTE", "ASIGNADO", "CARGANDO", "EN_VIAJE", "EN_DESTINO", "DESCARGANDO", "RETORNANDO"] };
  else if (sp.estado) where.estado = sp.estado;
  if (sp.unidad) where.unidadId = Number(sp.unidad);
  if (sp.chofer) where.choferId = Number(sp.chofer);
  if (sp.cliente) where.clienteId = Number(sp.cliente);
  if (sp.desde || sp.hasta) where.fecha = { ...(sp.desde ? { gte: new Date(`${sp.desde}T00:00:00Z`) } : {}), ...(sp.hasta ? { lte: new Date(`${sp.hasta}T00:00:00Z`) } : {}) };
  // Buscar por N° de viaje o por CTG / N° de remito
  const q = sp.q?.trim();
  if (q) where.OR = [...(/^\D*\d{1,9}$/.test(q) ? [{ numero: Number(q.replace(/\D/g, "")) }] : []), { cartaPorte: { contains: q, mode: "insensitive" } }];

  const [viajes, total, unidades, choferes, clientes, totales] = await Promise.all([
    prisma.viaje.findMany({ where, include: { cliente: true, origen: true, destino: true, unidad: true, camion: true, acoplado: true, chofer: true, transportista: true, viajeIda: true, viajeRetorno: true, campo: true }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], skip: (pagina - 1) * POR_PAGINA, take: POR_PAGINA }),
    prisma.viaje.count({ where }),
    prisma.unidad.findMany({ orderBy: { nombre: "asc" } }),
    prisma.chofer.findMany({ orderBy: { apellido: "asc" } }),
    prisma.cliente.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" } }),
    prisma.viaje.aggregate({ where: { ...where, estado: where.estado ?? { not: "CANCELADO" } }, _sum: { importe: true, toneladas: true } }),
  ]);
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const qs = (p: number) => `?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([k, v]) => v && k !== "pagina" && k !== "ok")) as Record<string, string>, pagina: String(p) })}`;

  return (
    <>
      <Encabezado titulo="Viajes" subtitulo={`${total} viajes · ${num(totales._sum.toneladas ?? 0)} t · ${pesos(totales._sum.importe ?? 0)} facturación neta sin IVA (sin cancelados)`}>
        {tienePermiso(u, "viajes.exportar") && <a className="btn-secundario" href={`/api/exportar-viajes${qs(1)}`}>Exportar CSV</a>}
        {tienePermiso(u, "viajes.crear") && <Link href="/viajes/nuevo" className="btn-primario">+ Nuevo viaje</Link>}
      </Encabezado>
      {sp.ok && <Aviso>{sp.ok}</Aviso>}
      <form className="mb-4 flex flex-wrap gap-2">
        <input name="q" defaultValue={sp.q} placeholder="N° de viaje o CTG / remito" className="input w-56" />
        <select name="estado" defaultValue={sp.estado ?? ""} className="input w-auto">
          <option value="">Todos los estados</option>
          <option value="activos">En curso / pendientes</option>
          {ESTADOS_VIAJE.map((e) => <option key={e.codigo} value={e.codigo}>{e.nombre}</option>)}
        </select>
        <select name="unidad" defaultValue={sp.unidad ?? ""} className="input w-auto">
          <option value="">Todos los equipos</option>
          {unidades.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
        <select name="chofer" defaultValue={sp.chofer ?? ""} className="input w-auto">
          <option value="">Todos los choferes</option>
          {choferes.map((c) => <option key={c.id} value={c.id}>{c.apellido}, {c.nombre}</option>)}
        </select>
        <select name="cliente" defaultValue={sp.cliente ?? ""} className="input w-auto">
          <option value="">Todos los clientes</option>
          {clientes.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}
        </select>
        <input type="date" name="desde" defaultValue={sp.desde} className="input w-auto" title="Desde" />
        <input type="date" name="hasta" defaultValue={sp.hasta} className="input w-auto" title="Hasta" />
        <button className="btn-secundario">Filtrar</button>
      </form>
      <div className="tarjeta overflow-x-auto">
        {viajes.length === 0 ? <Vacio>No hay viajes con estos filtros.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>N°</th><th>Fecha</th><th>Cliente</th><th>Recorrido</th><th>Equipo</th><th>Chofer / fletero</th><th className="text-right">t origen</th><th className="text-right">t destino</th><th className="text-right">Dif.</th><th className="text-right">Facturación neta</th><th>Estado</th><th>Retorno</th></tr></thead>
            <tbody>
              {viajes.map((v) => {
                const e = infoEstado(v.estado);
                const dif = diferenciaToneladas(v.toneladas, v.toneladasDestino);
                return (
                  <tr key={v.id} className={v.estado === "CANCELADO" ? "opacity-60" : ""}>
                    <td className="font-medium whitespace-nowrap"><Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{numeroViaje(v.numero)}</Link>{v.cartaPorte && <span className="block text-xs font-normal text-gray-500">CTG/remito {v.cartaPorte}</span>}</td>
                    <td className="whitespace-nowrap">{fecha(v.fecha)}</td>
                    <td>{v.cliente.razonSocial}{v.mercaderiaPropia && <div className="text-xs text-marca-700">Propia · {v.campo?.nombre ?? "—"}</div>}</td>
                    <td>{v.origen.nombre} → {v.destino.nombre}</td>
                    <td className="whitespace-nowrap">{v.tipoTransporte === "CONTRATADO" ? <span className="text-gray-500">Tercero</span> : v.unidad ? <>{v.unidad.nombre}<div className="text-xs text-gray-500">{v.camion?.patente ?? v.camion?.interno}{v.acoplado ? ` + ${v.acoplado.patente ?? v.acoplado.interno}` : ""}</div></> : v.camion?.patente ?? v.camion?.interno ?? "—"}</td>
                    <td>{v.tipoTransporte === "CONTRATADO" ? v.transportista?.razonSocial ?? "—" : v.chofer ? `${v.chofer.apellido}, ${v.chofer.nombre}` : "—"}</td>
                    <td className="text-right">{tn(v.toneladas)}</td>
                    <td className="text-right">{tn(v.toneladasDestino)}</td>
                    <td className={`text-right whitespace-nowrap ${dif && dif.diferencia.isNegative() ? "text-red-700" : ""}`}>{dif ? tn(dif.diferencia.toString()) : "—"}</td>
                    <td className="text-right whitespace-nowrap">{pesos(v.importe)}</td>
                    <td><Insignia color={e.color}>{e.nombre}</Insignia></td>
                    <td className="whitespace-nowrap text-xs">
                      {v.viajeIda && <Link className="text-marca-700 hover:underline" href={`/viajes/${v.viajeIda.id}`}>↩ retorno de {numeroViaje(v.viajeIda.numero)}</Link>}
                      {v.viajeRetorno && <Link className="text-marca-700 hover:underline" href={`/viajes/${v.viajeRetorno.id}`}>↪ vuelta {numeroViaje(v.viajeRetorno.numero)}</Link>}
                      {!v.viajeIda && !v.viajeRetorno && v.retornoEstado === "PENDIENTE" && <Insignia color="amber">Sin retorno</Insignia>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {paginas > 1 && (
        <div className="mt-3 flex items-center justify-end gap-2 text-sm">
          {pagina > 1 && <Link className="btn-secundario" href={qs(pagina - 1)}>← Anterior</Link>}
          <span className="text-gray-500">Página {pagina} de {paginas}</span>
          {pagina < paginas && <Link className="btn-secundario" href={qs(pagina + 1)}>Siguiente →</Link>}
        </div>
      )}
    </>
  );
}
