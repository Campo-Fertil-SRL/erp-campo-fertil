import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import Link from "next/link";
import { Aviso, Encabezado, Vacio } from "@/components/ui";
import { num } from "@/lib/formato";
import { recalcularMermas } from "@/lib/planta/mermas";
import { FormMermas } from "./FormMermas";
import { BotonConfirmar } from "@/components/BotonConfirmar";
import { guardarMermasAccion, recalcularMermasAccion } from "./acciones";

export const metadata = { title: "Planta · Mermas por cereal" };

const t = (x: { toString(): string } | null) => (x === null ? "" : x.toString().replace(".", ","));

/** FB-208: mermas de cada cereal (humedad base, tabla de humedad, volátil, manipuleo y zaranda). */
export default async function MermasCereal({ searchParams }: { searchParams: Promise<{ ok?: string; cereal?: string }> }) {
  const sp = await searchParams;
  const u = await requerirPermisoPagina("planta.ver");
  const puede = tienePermiso(u, "planta.editar");
  // FB-209: qué cambiaría al recalcular la merma de los ingresos ya cargados
  const previa = puede ? await recalcularMermas(u.id, false) : null;
  const cereales = await prisma.productoCarga.findMany({ where: { activo: true, esCereal: true }, orderBy: { nombre: "asc" }, include: { tablaMermaHumedad: { orderBy: { humedad: "asc" } } } });
  return (
    <>
      <Encabezado titulo="Planta · Mermas por cereal" subtitulo="La merma que se propone en cada ingreso: % de la tabla en (humedad base + humedad de ingreso − humedad a la que se secó) + volátil + manipuleo + zaranda, sobre los kg sin merma (se puede cambiar a mano en el ingreso)" volver="/planta" />
      {sp.ok && <div className="mb-3"><Aviso>{sp.ok}</Aviso></div>}
      {previa && previa.cantidad > 0 && (
        <form action={recalcularMermasAccion} className="tarjeta mb-4 border-amber-300 bg-amber-50 p-4 text-sm">
          <p className="mb-2 font-semibold">Recalcular la merma de los ingresos ya cargados</p>
          <p className="mb-2">Con las mermas cargadas acá, cambia la merma de <b>{previa.cantidad}</b> ingreso(s) (no anulados). Los kg sin merma (balanza) no cambian; se actualizan los kg con merma, el stock y las cosechas. Reemplaza también las mermas escritas a mano.</p>
          <ul className="mb-3 list-disc pl-5">{previa.porCereal.map((c) => <li key={c.cereal}><b>{c.cereal}</b>: {c.cantidad} ingreso(s) · merma total {num(c.antes)} kg → <b>{num(c.despues)} kg</b></li>)}</ul>
          <BotonConfirmar texto={`Recalcular ${previa.cantidad} ingreso(s)`} pregunta={`¿Recalcular la merma de ${previa.cantidad} ingreso(s) ya cargados? Se reemplazan también las mermas escritas a mano.`} />
        </form>
      )}
      {/* FB-212: ver un solo cereal */}
      {cereales.length > 1 && (
        <nav className="mb-4 flex flex-wrap gap-2 text-sm">
          {[{ id: 0, nombre: "Todos" }, ...cereales].map((c) => {
            const activo = (sp.cereal ? Number(sp.cereal) : 0) === c.id;
            return <Link key={c.id} href={c.id ? `/planta/mermas?cereal=${c.id}` : "/planta/mermas"} className={`rounded-full border px-3 py-1 ${activo ? "border-marca-600 bg-marca-600 text-white" : "border-gray-300 bg-white hover:border-marca-400"}`}>{c.nombre}</Link>;
          })}
        </nav>
      )}
      {!cereales.length ? <Vacio>No hay cereales marcados. En Configuración → Productos transportados, tildá «Es cereal» en los que corresponda.</Vacio> : cereales.filter((c) => !sp.cereal || String(c.id) === sp.cereal).map((c) => (
        <section key={c.id} className="tarjeta mb-4 p-4">
          <h2 className="mb-3 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">{c.nombre}{!c.tablaMermaHumedad.length && <span className="ml-2 text-xs font-normal normal-case tracking-normal text-amber-700">sin tabla de humedad: se usa kg × puntos / 100</span>}</h2>
          <FormMermas accion={guardarMermasAccion.bind(null, c.id)} puede={puede} valores={{
            humedadBase: t(c.humedadBase), volatil: t(c.mermaVolatil), manipuleo: t(c.mermaManipuleo), zaranda: t(c.mermaZaranda),
            tabla: c.tablaMermaHumedad.map((f) => `${t(f.humedad)}\t${t(f.porcentaje)}`).join("\n"),
          }} />
        </section>
      ))}
    </>
  );
}
