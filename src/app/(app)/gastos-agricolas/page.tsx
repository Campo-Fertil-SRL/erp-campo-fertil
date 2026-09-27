import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { METODOS_PRORRATEO } from "@/lib/agro/calculos";
import { Encabezado, Insignia, Vacio } from "@/components/ui";

export const metadata = { title: "Gastos agrícolas" };

export default async function Gastos({ searchParams }: { searchParams: Promise<{ campania?: string }> }) {
  const u = await requerirPermisoPagina("gastos_agricolas.ver");
  const sp = await searchParams;
  const campanias = await prisma.campania.findMany({ where: { activo: true }, orderBy: { nombre: "desc" } });
  const campaniaId = sp.campania ? Number(sp.campania) : campanias.find((c) => c.estado === "EN_CURSO")?.id ?? campanias[0]?.id;
  const gastos = await prisma.gastoAgricola.findMany({ where: campaniaId ? { campaniaId } : {}, include: { categoria: true, proveedor: true, campo: true, _count: { select: { distribucion: true } } }, orderBy: { fecha: "desc" } });
  const total = gastos.filter((g) => !g.anulado).reduce((a, g) => a + Number(g.importe), 0);
  return (
    <>
      <Encabezado titulo="Gastos agrícolas" subtitulo={`${gastos.length} gastos · ${pesos(total)} (sin anulados)`}>
        {tienePermiso(u, "gastos_agricolas.crear") && <Link href="/gastos-agricolas/nuevo" className="btn-primario">+ Nuevo gasto</Link>}
      </Encabezado>
      <form className="mb-4 flex flex-wrap gap-2">
        <select name="campania" defaultValue={campaniaId ?? ""} className="input w-auto">{campanias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
        <button className="btn-secundario">Filtrar</button>
      </form>
      <div className="tarjeta overflow-x-auto">
        {gastos.length === 0 ? <Vacio>No hay gastos en esta campaña.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Descripción</th><th>Categoría</th><th>Clase</th><th>Distribución</th><th>Proveedor</th><th className="text-right">Importe</th><th></th></tr></thead>
            <tbody>
              {gastos.map((g) => (
                <tr key={g.id} className={g.anulado ? "opacity-50" : ""}>
                  <td>{fecha(g.fecha)}</td>
                  <td><Link className="text-marca-700 hover:underline" href={`/gastos-agricolas/${g.id}`}>{g.descripcion}</Link></td>
                  <td>{g.categoria.nombre}</td><td>{g.clase}</td>
                  <td>{METODOS_PRORRATEO.find((m) => m.valor === g.metodo)?.etiqueta} · {g._count.distribucion} siembra(s){g.campo ? ` · ${g.campo.nombre}` : ""}</td>
                  <td>{g.proveedor?.razonSocial ?? "—"}</td>
                  <td className="text-right">{pesos(g.importe)}</td>
                  <td>{g.anulado && <Insignia color="red">Anulado</Insignia>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
