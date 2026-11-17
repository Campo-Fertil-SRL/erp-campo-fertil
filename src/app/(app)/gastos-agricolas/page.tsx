import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { METODOS_PRORRATEO } from "@/lib/agro/calculos";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Gastos agrícolas" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "fecha", titulo: "Fecha" }, { clave: "descripcion", titulo: "Descripción", fija: true }, { clave: "categoria", titulo: "Categoría" }, { clave: "clase", titulo: "Clase" },
  { clave: "distribucion", titulo: "Distribución" }, { clave: "campo", titulo: "Campo", oculta: true }, { clave: "proveedor", titulo: "Proveedor" },
  { clave: "importe", titulo: "Importe", numerica: true }, { clave: "estado", titulo: "Estado" },
];

export default async function Gastos({ searchParams }: { searchParams: Promise<{ campania?: string; vista?: string }> }) {
  const u = await requerirPermisoPagina("gastos_agricolas.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const fl = await prepararFiltros(u.id, "gastos-agricolas", await searchParams, { campania: ["campania"] });
  const sp = fl.sp;
  const vistas = await vistasPantalla(u, "gastos-agricolas", sp, "/gastos-agricolas");
  const campanias = await prisma.campania.findMany({ where: { activo: true }, orderBy: { nombre: "desc" } });
  const campaniaId = sp.campania ? Number(sp.campania) : campanias.find((c) => c.estado === "EN_CURSO")?.id ?? campanias[0]?.id;
  const gastos = await prisma.gastoAgricola.findMany({ where: campaniaId ? { campaniaId } : {}, include: { categoria: true, proveedor: true, campo: true, _count: { select: { distribucion: true } } }, orderBy: { fecha: "desc" } });
  const total = gastos.filter((g) => !g.anulado).reduce((a, g) => a + Number(g.importe), 0);
  return (
    <>
      <Encabezado titulo="Gastos agrícolas" subtitulo={`${gastos.length} gastos · ${pesos(total)} (sin anulados)`}>
        {tienePermiso(u, "gastos_agricolas.crear") && <Link href="/gastos-agricolas/nuevo" className="btn-primario">+ Nuevo gasto</Link>}
      </Encabezado>
      <BarraFiltros pantalla="gastos-agricolas" elegidos={fl.elegidos} porDefecto={fl.porDefecto} className="mb-4"
        ocultos={<>{sp.vista && <input type="hidden" name="vista" value={sp.vista} />}</>}
        filtros={[
          { clave: "campania", etiqueta: "Campaña", nodo: <><select name="campania" defaultValue={campaniaId ?? ""} className="input w-auto">{campanias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></> },
        ]} />
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>No hay gastos en esta campaña.</Vacio>}
        filas={gastos.map((g) => ({
          id: g.id, clase: g.anulado ? "opacity-50" : undefined,
          celdas: {
            fecha: cel(fecha(g.fecha), g.fecha),
            descripcion: cel(<Link className="text-marca-700 hover:underline" href={`/gastos-agricolas/${g.id}`}>{g.descripcion}</Link>, g.descripcion),
            categoria: cel(g.categoria.nombre), clase: cel(g.clase),
            distribucion: cel(`${METODOS_PRORRATEO.find((m) => m.valor === g.metodo)?.etiqueta} · ${g._count.distribucion} siembra(s)${g.campo ? ` · ${g.campo.nombre}` : ""}`),
            campo: cel(g.campo?.nombre ?? "—", g.campo?.nombre ?? null),
            proveedor: cel(g.proveedor?.razonSocial ?? "—", g.proveedor?.razonSocial ?? null),
            importe: cel(pesos(g.importe), g.importe),
            estado: cel(g.anulado ? <Insignia color="red">Anulado</Insignia> : "", g.anulado ? 0 : 1),
          },
        }))}
      />
    </>
  );
}
