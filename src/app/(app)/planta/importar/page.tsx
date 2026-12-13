import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado, Vacio } from "@/components/ui";
import { fecha } from "@/lib/formato";
import { ctgSinViaje, type TipoPlanilla } from "@/lib/planta/importarPlanta";
import { ImportarPlanilla } from "./ImportarPlanilla";

export const metadata = { title: "Importar planilla de planta" };

/** FB-413: importación masiva de ingresos y egresos de planta, y los CTG que no tienen su viaje en Transporte. */
export default async function ImportarPlanta({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  await requerirPermisoPagina("planta.crear");
  const tipo: TipoPlanilla = (await searchParams).tipo === "egreso" ? "egreso" : "ingreso";
  const faltan = await ctgSinViaje();
  return (
    <>
      <Encabezado titulo="Importar planilla de planta" subtitulo="Ingresos y egresos de forma masiva, desde la planilla de Excel (una hoja por cereal)" volver={tipo === "egreso" ? "/planta/egresos" : "/planta"} />
      <nav className="mb-4 flex gap-1 text-sm">
        {(["ingreso", "egreso"] as const).map((t) => <Link key={t} href={`/planta/importar?tipo=${t}`} className={`rounded-md px-3 py-1.5 ${t === tipo ? "bg-marca-600 text-white" : "bg-gray-100 text-gray-700"}`}>{t === "ingreso" ? "Ingresos" : "Egresos"}</Link>)}
      </nav>
      <ImportarPlanilla key={tipo} tipo={tipo} />
      <section id="sin-viaje" className="mt-8">
        <h2 className="mb-2 font-semibold">CTG sin viaje en Transporte <span className="text-sm font-normal text-gray-500">({faltan.length}) — ingresos y egresos cargados cuyo CTG no está en ningún viaje</span></h2>
        <div className="tarjeta max-h-[50vh] overflow-auto p-0">
          {!faltan.length ? <div className="p-4"><Vacio>Todos los CTG tienen su viaje cargado.</Vacio></div> : (
            <table className="tabla text-sm">
              <thead className="sticky top-0"><tr><th>Movimiento</th><th>Fecha</th><th>CTG</th><th>Cereal</th><th>Productor / titular</th><th>Transporte · chofer</th></tr></thead>
              <tbody>{faltan.map((x) => (
                <tr key={`${x.tipo}-${x.id}`}>
                  <td><Link className="text-marca-700 hover:underline" href={x.href}>{x.tipo} {x.numero}</Link></td>
                  <td className="whitespace-nowrap">{fecha(x.fecha)}</td><td>{x.ctg}</td><td>{x.cereal}</td><td>{x.quien}</td><td className="text-xs">{x.transporte}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </section>
    </>
  );
}
