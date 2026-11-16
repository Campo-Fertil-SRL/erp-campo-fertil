import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado, Vacio } from "@/components/ui";
import { FormMermas } from "./FormMermas";
import { guardarMermasAccion } from "./acciones";

export const metadata = { title: "Planta · Mermas por cereal" };

const t = (x: { toString(): string } | null) => (x === null ? "" : x.toString().replace(".", ","));

/** FB-208: mermas de cada cereal (humedad base, tabla de humedad, volátil, manipuleo y zaranda). */
export default async function MermasCereal() {
  const u = await requerirPermisoPagina("planta.ver");
  const puede = tienePermiso(u, "planta.editar");
  const cereales = await prisma.productoCarga.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, include: { tablaMermaHumedad: { orderBy: { humedad: "asc" } } } });
  return (
    <>
      <Encabezado titulo="Planta · Mermas por cereal" subtitulo="La merma que se propone en cada ingreso: % de la tabla de humedad + volátil + manipuleo + zaranda, sobre los kg sin merma (se puede cambiar a mano en el ingreso)" volver="/planta" />
      {!cereales.length ? <Vacio>No hay cereales cargados.</Vacio> : cereales.map((c) => (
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
