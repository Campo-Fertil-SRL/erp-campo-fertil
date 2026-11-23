import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { GuiaLabores } from "./GuiaLabores";
import { PestanasLabores } from "./PestanasLabores";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Labores" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "fecha", titulo: "Fecha", fija: true }, { clave: "labor", titulo: "Labor" }, { clave: "campo", titulo: "Campo", oculta: true }, { clave: "lote", titulo: "Lote" },
  { clave: "cultivo", titulo: "Cultivo" }, { clave: "quien", titulo: "Quién" }, { clave: "operador", titulo: "Operador", oculta: true },
  { clave: "horas", titulo: "Horas", numerica: true, oculta: true }, { clave: "litros", titulo: "Combustible (l)", numerica: true, oculta: true },
  { clave: "hectareas", titulo: "Ha", numerica: true }, { clave: "insumos", titulo: "Insumos", numerica: true }, { clave: "servicio", titulo: "Servicio", numerica: true },
  { clave: "total", titulo: "Total", numerica: true }, { clave: "porHa", titulo: "Costo/ha", numerica: true, oculta: true },
  { clave: "observaciones", titulo: "Observaciones", oculta: true }, { clave: "estado", titulo: "Estado" },
];

export default async function Labores({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("labores.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const fl = await prepararFiltros(u.id, "labores", await searchParams, { campania: ["campania"], anuladas: ["anuladas"] });
  const sp = fl.sp;
  const vistas = await vistasPantalla(u, "labores", sp, "/labores");
  const campanias = await prisma.campania.findMany({ where: { activo: true }, orderBy: { nombre: "desc" } });
  const campaniaId = sp.campania ? Number(sp.campania) : campanias.find((c) => c.estado === "EN_CURSO")?.id ?? campanias[0]?.id;
  const where = { ...(campaniaId ? { campaniaId } : {}), ...(sp.anuladas ? {} : { anulada: false }) };
  const [labores, tot] = await Promise.all([
    prisma.labor.findMany({ where, include: { campo: true, lote: { include: { campo: true } }, siembra: { include: { cultivo: true } }, tipoLabor: true, contratista: true, equipo: true }, orderBy: { fecha: "desc" }, take: 300 }),
    prisma.labor.aggregate({ where: { ...where, anulada: false }, _sum: { hectareas: true, costoInsumos: true, costoServicio: true, costoTotal: true } }),
  ]);
  return (
    <>
      <Encabezado titulo="Labores" subtitulo={`${labores.length} labores · ${num(tot._sum.hectareas ?? 0)} ha trabajadas · costo ${pesos(tot._sum.costoTotal ?? 0)} (insumos ${pesos(tot._sum.costoInsumos ?? 0)} + servicios ${pesos(tot._sum.costoServicio ?? 0)})`}>
        {tienePermiso(u, "labores.crear") && <Link href="/labores/nuevo" className="btn-primario">+ Nueva labor</Link>}
      </Encabezado>
      <PestanasLabores activa="labores" />
      <GuiaLabores abierta={labores.length === 0} />
      <BarraFiltros pantalla="labores" elegidos={fl.elegidos} porDefecto={fl.porDefecto} className="mb-4"
        ocultos={<>{sp.vista && <input type="hidden" name="vista" value={sp.vista} />}</>}
        filtros={[
          { clave: "campania", etiqueta: "Campaña", nodo: <><select name="campania" defaultValue={campaniaId ?? ""} className="input w-auto"> {campanias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)} </select></> },
          { clave: "anuladas", etiqueta: "Ver anuladas", nodo: <><label className="flex items-center gap-1 text-sm"><input type="checkbox" name="anuladas" value="1" defaultChecked={!!sp.anuladas} /> Ver anuladas</label></> },
        ]} />
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>No hay labores en esta campaña. Cargá cada trabajo hecho en los lotes con «+ Nueva labor».</Vacio>}
        filas={labores.map((l) => ({
          id: l.id, clase: l.anulada ? "opacity-50" : undefined,
          celdas: {
            fecha: cel(<Link className="whitespace-nowrap text-marca-700 hover:underline" href={`/labores/${l.id}`}>{fecha(l.fecha)}</Link>, l.fecha),
            labor: cel(l.tipoLabor.nombre), campo: cel(l.campo?.nombre ?? l.lote?.campo.nombre ?? "—"), lote: cel(l.lote ? `${l.lote.campo.nombre} · ${l.lote.nombre}` : "Todo el campo"),
            cultivo: cel(l.siembra?.cultivo.nombre ?? "—", l.siembra?.cultivo.nombre ?? null),
            quien: cel(l.contratista?.razonSocial ?? l.equipo?.interno ?? l.operador ?? "—", l.contratista?.razonSocial ?? l.equipo?.interno ?? l.operador ?? null),
            operador: cel(l.operador ?? "—", l.operador), horas: cel(num(l.horas), l.horas), litros: cel(num(l.combustibleLitros), l.combustibleLitros),
            hectareas: cel(num(l.hectareas), l.hectareas), insumos: cel(pesos(l.costoInsumos), l.costoInsumos), servicio: cel(pesos(l.costoServicio), l.costoServicio),
            total: cel(<span className="font-medium">{pesos(l.costoTotal)}</span>, l.costoTotal),
            porHa: cel(Number(l.hectareas) ? pesos(Number(l.costoTotal) / Number(l.hectareas)) : "—", Number(l.hectareas) ? Number(l.costoTotal) / Number(l.hectareas) : null),
            observaciones: cel(l.observaciones ?? "—", l.observaciones),
            estado: cel(l.anulada ? <Insignia color="red">Anulada</Insignia> : "", l.anulada ? 0 : 1),
          },
        }))}
      />
    </>
  );
}
