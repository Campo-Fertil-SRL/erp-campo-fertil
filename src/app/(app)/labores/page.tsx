import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { Encabezado, Insignia, Vacio } from "@/components/ui";

export const metadata = { title: "Labores" };

export default async function Labores({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("labores.ver");
  const sp = await searchParams;
  const campanias = await prisma.campania.findMany({ where: { activo: true }, orderBy: { nombre: "desc" } });
  const campaniaId = sp.campania ? Number(sp.campania) : campanias.find((c) => c.estado === "EN_CURSO")?.id ?? campanias[0]?.id;
  const where = { ...(campaniaId ? { campaniaId } : {}), ...(sp.anuladas ? {} : { anulada: false }) };
  const [labores, tot] = await Promise.all([
    prisma.labor.findMany({ where, include: { lote: { include: { campo: true } }, siembra: { include: { cultivo: true } }, tipoLabor: true, contratista: true, equipo: true }, orderBy: { fecha: "desc" }, take: 300 }),
    prisma.labor.aggregate({ where: { ...where, anulada: false }, _sum: { hectareas: true, costoInsumos: true, costoServicio: true, costoTotal: true } }),
  ]);
  return (
    <>
      <Encabezado titulo="Labores" subtitulo={`${labores.length} labores · ${num(tot._sum.hectareas ?? 0)} ha trabajadas · costo ${pesos(tot._sum.costoTotal ?? 0)} (insumos ${pesos(tot._sum.costoInsumos ?? 0)} + servicios ${pesos(tot._sum.costoServicio ?? 0)})`}>
        {tienePermiso(u, "labores.crear") && <Link href="/labores/nuevo" className="btn-primario">+ Nueva labor</Link>}
      </Encabezado>
      <form className="mb-4 flex flex-wrap gap-2">
        <select name="campania" defaultValue={campaniaId ?? ""} className="input w-auto">
          {campanias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="anuladas" value="1" defaultChecked={!!sp.anuladas} /> Ver anuladas</label>
        <button className="btn-secundario">Filtrar</button>
      </form>
      <div className="tarjeta overflow-x-auto">
        {labores.length === 0 ? <Vacio>No hay labores en esta campaña.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Labor</th><th>Lote</th><th>Cultivo</th><th>Quién</th><th className="text-right">Ha</th><th className="text-right">Insumos</th><th className="text-right">Servicio</th><th className="text-right">Total</th><th></th></tr></thead>
            <tbody>
              {labores.map((l) => (
                <tr key={l.id} className={l.anulada ? "opacity-50" : ""}>
                  <td className="whitespace-nowrap"><Link className="text-marca-700 hover:underline" href={`/labores/${l.id}`}>{fecha(l.fecha)}</Link></td>
                  <td>{l.tipoLabor.nombre}</td>
                  <td>{l.lote.campo.nombre} · {l.lote.nombre}</td>
                  <td>{l.siembra?.cultivo.nombre ?? "—"}</td>
                  <td>{l.contratista?.razonSocial ?? l.equipo?.interno ?? l.operador ?? "—"}</td>
                  <td className="text-right">{num(l.hectareas)}</td>
                  <td className="text-right">{pesos(l.costoInsumos)}</td>
                  <td className="text-right">{pesos(l.costoServicio)}</td>
                  <td className="text-right font-medium">{pesos(l.costoTotal)}</td>
                  <td>{l.anulada && <Insignia color="red">Anulada</Insignia>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
