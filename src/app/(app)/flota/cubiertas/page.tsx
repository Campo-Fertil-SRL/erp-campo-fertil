import Link from "next/link";
import { numeroOrden } from "@/lib/compras/calculos";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { costoKmCubierta } from "@/lib/flota/calculos";
import { fecha, num, pesos } from "@/lib/formato";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { AccionCubierta, AltaCubiertas } from "../AccionesCubierta";

export const metadata = { title: "Cubiertas" };
const ESTADOS: Record<string, [string, string]> = { STOCK: ["En stock", "gray"], INSTALADA: ["Instalada", "green"], RETIRADA: ["Retirada", "amber"], REPARACION: ["En reparación", "orange"], RECAPADO: ["En recapado", "purple"], BAJA: ["Baja", "red"] };

export default async function Cubiertas({ searchParams }: { searchParams: Promise<{ estado?: string; equipo?: string; ver?: string; cubierta?: string }> }) {
  const u = await requerirPermisoPagina("cubiertas.ver");
  const sp = await searchParams;
  const where: Record<string, unknown> = {};
  if (sp.estado) where.estado = sp.estado;
  else where.estado = { not: "BAJA" };
  if (sp.equipo) where.equipoId = Number(sp.equipo);
  if (sp.cubierta) { delete where.estado; where.id = Number(sp.cubierta) || 0; }
  const [cubiertas, equipos, proveedores, porEstado] = await Promise.all([
    prisma.cubierta.findMany({ where, include: { equipo: true, eventos: { orderBy: { fecha: "asc" } }, recepcion: { select: { orden: { select: { id: true, numero: true } } } } }, orderBy: { codigo: "asc" } }),
    prisma.equipo.findMany({ where: { activo: true, categoria: { in: ["CAMION", "ACOPLADO"] } }, orderBy: { interno: "asc" } }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: [{ rubro: "asc" }, { razonSocial: "asc" }] }),
    prisma.cubierta.groupBy({ by: ["estado"], _count: true }),
  ]);
  const puedeMover = tienePermiso(u, "cubiertas.editar");
  const eqOpc = equipos.map((e) => ({ valor: String(e.id), etiqueta: `${e.patente ?? e.interno}${e.kilometros ? ` (${e.kilometros.toLocaleString("es-AR")} km)` : ""}` }));
  return (
    <>
      <Encabezado titulo="Cubiertas" subtitulo={porEstado.map((p) => `${ESTADOS[p.estado]?.[0] ?? p.estado}: ${p._count}`).join(" · ") || "Sin cubiertas"} />
      {tienePermiso(u, "cubiertas.crear") && <AltaCubiertas proveedores={[...proveedores.filter((p) => p.rubro === "CUBIERTAS"), ...proveedores.filter((p) => p.rubro !== "CUBIERTAS")].map((p) => ({ valor: String(p.id), etiqueta: p.razonSocial }))} />}
      {sp.cubierta && <p className="mb-2 text-sm">Mostrando una cubierta · <Link href="/flota/cubiertas" className="text-marca-700 hover:underline">ver todas</Link></p>}
      <form className="mb-3 flex flex-wrap gap-2">
        <select name="estado" defaultValue={sp.estado ?? ""} className="input w-auto"><option value="">Todas menos bajas</option>{Object.entries(ESTADOS).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select>
        <select name="equipo" defaultValue={sp.equipo ?? ""} className="input w-auto"><option value="">Todos los equipos</option>{equipos.map((e) => <option key={e.id} value={e.id}>{e.patente ?? e.interno}</option>)}</select>
        <button className="btn-secundario">Filtrar</button>
      </form>
      <div className="tarjeta overflow-x-auto">
        {cubiertas.length === 0 ? <Vacio>No hay cubiertas con estos filtros.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Código</th><th>Medida · marca</th><th>Estado</th><th>Equipo · posición</th><th className="text-right">Km recorridos</th><th className="text-right">Recapados</th><th className="text-right">Costo acumulado</th><th className="text-right">$ por km</th><th>Historial</th>{puedeMover && <th>Acción</th>}</tr></thead>
            <tbody>
              {cubiertas.map((c) => {
                const [txt, color] = ESTADOS[c.estado] ?? [c.estado, "gray"];
                const ck = costoKmCubierta(c.costoAcumulado.toString(), c.kmAcumulados);
                return (
                  <tr key={c.id} className="align-top">
                    <td className="font-medium">{c.codigo}</td>
                    <td>{c.medida}<div className="text-xs text-gray-500">{[c.marca, c.modelo].filter(Boolean).join(" ")}</div>{c.recepcion && <Link className="text-xs text-marca-700 hover:underline" href={`/compras/${c.recepcion.orden.id}`}>Compra {numeroOrden(c.recepcion.orden.numero)}</Link>}</td>
                    <td><Insignia color={color}>{txt}</Insignia></td>
                    <td>{c.equipo ? `${c.equipo.patente ?? c.equipo.interno} · ${c.posicion}` : "—"}</td>
                    <td className="text-right">{num(c.kmAcumulados)}</td>
                    <td className="text-right">{c.recapados}</td>
                    <td className="text-right">{pesos(c.costoAcumulado)}</td>
                    <td className="text-right">{ck ? pesos(ck.toString()) : "—"}</td>
                    <td className="text-xs text-gray-600"><details><summary className="cursor-pointer">{c.eventos.length} eventos</summary>{c.eventos.map((e) => <div key={e.id}>{fecha(e.fecha)} · {e.tipo}{e.detalle ? `: ${e.detalle}` : ""}{e.costo ? ` · ${pesos(e.costo)}` : ""}</div>)}</details></td>
                    {puedeMover && <td><AccionCubierta id={c.id} estado={c.estado} equipos={eqOpc} /></td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <p className="mt-2 text-xs text-gray-500">Posiciones sugeridas: 1DI/1DD (primer eje), 2II/2IE/2DI/2DE (duales), A1II… (acoplado). Una posición de un equipo admite una sola cubierta instalada.</p>
    </>
  );
}
