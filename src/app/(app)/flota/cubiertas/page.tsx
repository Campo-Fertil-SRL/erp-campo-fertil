import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { numeroOrden } from "@/lib/compras/calculos";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { costoKmCubierta } from "@/lib/flota/calculos";
import { fecha, num, pesos } from "@/lib/formato";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { AccionCubierta, AltaCubiertas } from "../AccionesCubierta";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Cubiertas" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "codigo", titulo: "Código", fija: true }, { clave: "medida", titulo: "Medida · marca" }, { clave: "marca", titulo: "Marca y modelo", oculta: true }, { clave: "estado", titulo: "Estado" },
  { clave: "equipo", titulo: "Equipo · posición" }, { clave: "km", titulo: "Km recorridos", numerica: true }, { clave: "recapados", titulo: "Recapados", numerica: true },
  { clave: "costo", titulo: "Costo acumulado", numerica: true }, { clave: "costoKm", titulo: "$ por km", numerica: true }, { clave: "historial", titulo: "Historial" }, { clave: "accion", titulo: "Acción" },
];
const ESTADOS: Record<string, [string, string]> = { STOCK: ["En stock", "gray"], INSTALADA: ["Instalada", "green"], RETIRADA: ["Retirada", "amber"], REPARACION: ["En reparación", "orange"], RECAPADO: ["En recapado", "purple"], BAJA: ["Baja", "red"] };

export default async function Cubiertas({ searchParams }: { searchParams: Promise<{ estado?: string; equipo?: string; ver?: string; cubierta?: string; vista?: string }> }) {
  const u = await requerirPermisoPagina("cubiertas.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const fl = await prepararFiltros(u.id, "cubiertas", await searchParams, { estado: ["estado"], equipo: ["equipo"] });
  const sp = fl.sp;
  const vistas = await vistasPantalla(u, "cubiertas", sp, "/flota/cubiertas");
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
      <BarraFiltros pantalla="cubiertas" elegidos={fl.elegidos} porDefecto={fl.porDefecto} className="mb-3"
        ocultos={<>{sp.vista && <input type="hidden" name="vista" value={sp.vista} />}</>}
        filtros={[
          { clave: "estado", etiqueta: "Estado", nodo: <><select name="estado" defaultValue={sp.estado ?? ""} className="input w-auto"><option value="">Todas menos bajas</option>{Object.entries(ESTADOS).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select></> },
          { clave: "equipo", etiqueta: "Equipo", nodo: <><select name="equipo" defaultValue={sp.equipo ?? ""} className="input w-auto"><option value="">Todos los equipos</option>{equipos.map((e) => <option key={e.id} value={e.id}>{e.patente ?? e.interno}</option>)}</select></> },
        ]} />
      <TablaVistas
        datos={vistas}
        columnas={puedeMover ? COLUMNAS : COLUMNAS.filter((c) => c.clave !== "accion")}
        vacio={<Vacio>No hay cubiertas con estos filtros.</Vacio>}
        filas={cubiertas.map((c) => {
          const [txt, color] = ESTADOS[c.estado] ?? [c.estado, "gray"];
          const ck = costoKmCubierta(c.costoAcumulado.toString(), c.kmAcumulados);
          return {
            id: c.id, clase: "align-top",
            celdas: {
              codigo: cel(<span className="font-medium">{c.codigo}</span>, c.codigo),
              medida: cel(<>{c.medida}<div className="text-xs text-gray-500">{[c.marca, c.modelo].filter(Boolean).join(" ")}</div>{c.recepcion && <Link className="text-xs text-marca-700 hover:underline" href={`/compras/${c.recepcion.orden.id}`}>Compra {numeroOrden(c.recepcion.orden.numero)}</Link>}</>, c.medida),
              marca: cel([c.marca, c.modelo].filter(Boolean).join(" ") || "—", c.marca),
              estado: cel(<Insignia color={color}>{txt}</Insignia>, txt),
              equipo: cel(c.equipo ? `${c.equipo.patente ?? c.equipo.interno} · ${c.posicion}` : "—", c.equipo ? c.equipo.patente ?? c.equipo.interno : null),
              km: cel(num(c.kmAcumulados), c.kmAcumulados), recapados: cel(c.recapados),
              costo: cel(pesos(c.costoAcumulado), c.costoAcumulado), costoKm: cel(ck ? pesos(ck.toString()) : "—", ck ? Number(ck) : null),
              historial: cel(<span className="text-xs text-gray-600"><details><summary className="cursor-pointer">{c.eventos.length} eventos</summary>{c.eventos.map((e) => <div key={e.id}>{fecha(e.fecha)} · {e.tipo}{e.detalle ? `: ${e.detalle}` : ""}{e.costo ? ` · ${pesos(e.costo)}` : ""}</div>)}</details></span>, c.eventos.length),
              accion: cel(puedeMover ? <AccionCubierta id={c.id} estado={c.estado} equipos={eqOpc} /> : "", null),
            },
          };
        })}
      />
      <p className="mt-2 text-xs text-gray-500">Posiciones sugeridas: 1DI/1DD (primer eje), 2II/2IE/2DI/2DE (duales), A1II… (acoplado). Una posición de un equipo admite una sola cubierta instalada.</p>
    </>
  );
}
