import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ESTADOS_VIAJE, RETORNO, infoEstado, numeroViaje } from "@/lib/viajes/calculos";
import { fecha, num, pesos } from "@/lib/formato";
import { Encabezado, Insignia, Vacio } from "@/components/ui";

export const metadata = { title: "Viajes" };
const POR_PAGINA = 50;

export default async function Viajes({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("viajes.ver");
  const sp = await searchParams;
  const pagina = Math.max(1, Number(sp.pagina) || 1);
  const where: Record<string, unknown> = {};
  if (sp.estado === "activos") where.estado = { in: ["PENDIENTE", "ASIGNADO", "CARGANDO", "EN_VIAJE", "EN_DESTINO", "DESCARGANDO", "RETORNANDO"] };
  else if (sp.estado) where.estado = sp.estado;
  if (sp.camion) where.camionId = Number(sp.camion);
  if (sp.chofer) where.choferId = Number(sp.chofer);
  if (sp.cliente) where.clienteId = Number(sp.cliente);
  if (sp.desde || sp.hasta) where.fecha = { ...(sp.desde ? { gte: new Date(`${sp.desde}T00:00:00Z`) } : {}), ...(sp.hasta ? { lte: new Date(`${sp.hasta}T00:00:00Z`) } : {}) };
  if (sp.q && /^\D*\d+$/.test(sp.q)) where.numero = Number(sp.q.replace(/\D/g, ""));

  const [viajes, total, camiones, choferes, clientes, totales] = await Promise.all([
    prisma.viaje.findMany({ where, include: { cliente: true, origen: true, destino: true, camion: true, chofer: true }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], skip: (pagina - 1) * POR_PAGINA, take: POR_PAGINA }),
    prisma.viaje.count({ where }),
    prisma.equipo.findMany({ where: { categoria: "CAMION" }, orderBy: { interno: "asc" } }),
    prisma.chofer.findMany({ orderBy: { apellido: "asc" } }),
    prisma.cliente.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" } }),
    prisma.viaje.aggregate({ where: { ...where, estado: where.estado ?? { not: "CANCELADO" } }, _sum: { importe: true, toneladas: true } }),
  ]);
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const qs = (p: number) => `?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([k, v]) => v && k !== "pagina")) as Record<string, string>, pagina: String(p) })}`;

  return (
    <>
      <Encabezado titulo="Viajes" subtitulo={`${total} viajes · ${num(totales._sum.toneladas ?? 0)} t · ${pesos(totales._sum.importe ?? 0)} facturación (sin cancelados)`}>
        {tienePermiso(u, "viajes.exportar") && <a className="btn-secundario" href={`/api/exportar-viajes${qs(1)}`}>Exportar CSV</a>}
        {tienePermiso(u, "viajes.crear") && <Link href="/viajes/nuevo" className="btn-primario">+ Nuevo viaje</Link>}
      </Encabezado>
      <form className="mb-4 flex flex-wrap gap-2">
        <input name="q" defaultValue={sp.q} placeholder="N° de viaje" className="input w-32" />
        <select name="estado" defaultValue={sp.estado ?? ""} className="input w-auto">
          <option value="">Todos los estados</option>
          <option value="activos">En curso / pendientes</option>
          {ESTADOS_VIAJE.map((e) => <option key={e.codigo} value={e.codigo}>{e.nombre}</option>)}
        </select>
        <select name="camion" defaultValue={sp.camion ?? ""} className="input w-auto">
          <option value="">Todos los camiones</option>
          {camiones.map((c) => <option key={c.id} value={c.id}>{c.interno}</option>)}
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
            <thead><tr><th>N°</th><th>Fecha</th><th>Cliente</th><th>Recorrido</th><th>Camión</th><th>Chofer</th><th className="text-right">t</th><th className="text-right">Importe</th><th>Estado</th><th>Retorno</th></tr></thead>
            <tbody>
              {viajes.map((v) => {
                const e = infoEstado(v.estado);
                const r = RETORNO[v.retornoEstado as keyof typeof RETORNO];
                return (
                  <tr key={v.id} className={v.estado === "CANCELADO" ? "opacity-60" : ""}>
                    <td className="font-medium"><Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{numeroViaje(v.numero)}</Link>{v.viajeIdaId && <span className="ml-1 text-xs text-gray-500">(vuelta)</span>}</td>
                    <td className="whitespace-nowrap">{fecha(v.fecha)}</td>
                    <td>{v.cliente.razonSocial}</td>
                    <td>{v.origen.nombre} → {v.destino.nombre}</td>
                    <td>{v.camion?.interno ?? "—"}</td>
                    <td>{v.chofer ? `${v.chofer.apellido}, ${v.chofer.nombre}` : "—"}</td>
                    <td className="text-right">{num(v.toneladas)}</td>
                    <td className="text-right whitespace-nowrap">{pesos(v.importe)}</td>
                    <td><Insignia color={e.color}>{e.nombre}</Insignia></td>
                    <td>{v.retornoEstado !== "NO_APLICA" && r && <Insignia color={r.color}>{r.nombre}</Insignia>}</td>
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
