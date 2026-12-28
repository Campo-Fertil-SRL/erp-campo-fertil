import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { etiquetaPeriodo, periodoAnterior, periodoLargo, periodoValido } from "@/lib/sueldos/tipos";
import { PestanasSueldos } from "../Pestanas";
import { MesConvenios } from "./MesConvenios";
import "./Convenios.css";
import { guardarConvenioAccion, guardarPorcentajesAccion } from "../acciones";

export const metadata = { title: "Convenios del Plus" };

/** FB-350: convenios del Plus (los define el usuario) y su % de cada mes. Cada empleado tiene el suyo en la ficha. */
export default async function Convenios({ searchParams }: { searchParams: Promise<{ mes?: string; ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("sueldos.ver");
  const sp = await searchParams;
  const mes = periodoValido(sp.mes) ? sp.mes : new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 7);
  const meses = [mes]; for (let i = 0; i < 11; i++) meses.push(periodoAnterior(meses[meses.length - 1]));
  const convenios = await prisma.convenioPlus.findMany({ orderBy: [{ activo: "desc" }, { orden: "asc" }, { nombre: "asc" }], include: { porcentajes: { where: { periodo: { in: meses } } }, _count: { select: { empleados: { where: { activo: true } } } } } });
  // FB-449: vendedores de cada convenio (los que tienen el tilde en la ficha)
  const vend = await prisma.empleado.groupBy({ by: ["convenioPlusId"], where: { activo: true, esVendedor: true, convenioPlusId: { not: null } }, _count: true });
  const vendedoresDe = (id: number) => vend.find((v) => v.convenioPlusId === id)?._count ?? 0;
  const activos = convenios.filter((c) => c.activo);
  const pct = (c: (typeof convenios)[number], p: string) => c.porcentajes.find((x) => x.periodo === p)?.porcentaje;
  const puede = tienePermiso(u, "sueldos.editar");
  return (
    <>
      <Encabezado titulo="Convenios del Plus" subtitulo="Plus del mes = Plus del mes anterior × (1 + % del convenio del mes). Cada empleado tiene su convenio en la ficha (o se asigna según el gremio al subir la planilla). Sin convenio o sin % cargado: 0 % (el Plus queda igual)" />
      <PestanasSueldos activa="convenios" />
      {sp.ok && <Aviso>{sp.ok}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="tarjeta p-4">
          <h2 className="mb-1 font-semibold">Convenios</h2>
          <p className="mb-3 text-xs text-gray-500">El número de la izquierda es el orden en que se muestran (1 primero).</p>
          {!convenios.length && <p className="mb-3 text-sm text-gray-500">Todavía no hay convenios. Creá los que usan (por ejemplo, los tres del Plus) y después elegí el de cada empleado en su ficha o en el listado de empleados.</p>}
          <div className="space-y-2">{convenios.map((c) => (
            <form key={c.id} action={guardarConvenioAccion.bind(null, c.id)} className="flex flex-wrap items-center gap-2">
              <input name="orden" defaultValue={c.orden} className="input w-14 text-center" inputMode="numeric" disabled={!puede} aria-label="Orden" title="Orden en que se muestra (1 primero)" />
              <input name="nombre" defaultValue={c.nombre} className="input max-w-xs flex-1" disabled={!puede} aria-label="Nombre del convenio" />
              <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="activo" value="1" defaultChecked={c.activo} disabled={!puede} /> Activo</label>
              <span className="text-xs text-gray-500">{c._count.empleados} empleado(s)</span>
              {!c.activo && <Insignia color="red">Inactivo</Insignia>}
              {puede && <button className="btn-secundario !py-1 text-sm">Guardar</button>}
            </form>
          ))}</div>
          {puede && (
            <form action={guardarConvenioAccion.bind(null, null)} className="mt-4 flex flex-wrap items-end gap-2 border-t border-gray-100 pt-3">
              <label className="block flex-1"><span className="etiqueta">Nuevo convenio</span><input name="nombre" required className="input" placeholder="Ej. UATRE" /></label>
              <button className="btn-primario">Agregar</button>
            </form>
          )}
        </section>
        <section className="tarjeta p-4">
          <MesConvenios key={mes} mes={mes} />
          {!activos.length ? <p className="text-sm text-gray-500">Creá los convenios para cargar su % de cada mes.</p> : (
            <form key={mes} action={guardarPorcentajesAccion}>{/* FB-489: al cambiar de mes, el formulario muestra lo guardado de ese mes (antes quedaba la casilla del mes anterior) */}
              <input type="hidden" name="periodo" value={mes} />
              <h2 className="mb-3 font-semibold">% de {periodoLargo(mes)}</h2>
              <div className="grid gap-3 sm:grid-cols-2">{activos.map((c) => (
                <div key={c.id}>
                  <label className="block"><span className="etiqueta">{c.nombre}</span>
                    <span className="flex items-center gap-1"><input name={`pct_${c.id}`} defaultValue={pct(c, mes)?.toString().replace(".", ",") ?? ""} className="input" inputMode="decimal" placeholder="0" disabled={!puede} /> %</span></label>
                  {/* FB-449: si el convenio tiene vendedores, se pregunta si la actualización de este mes también les llega */}
                  {vendedoresDe(c.id) > 0 && <>
                    <input type="hidden" name={`hayvend_${c.id}`} value="1" />
                    {/* FB-492: dos opciones explícitas (la casilla se dejaba sin tildar sin querer) */}
                    <fieldset className="convenios__vendedores" disabled={!puede}>
                      <legend className="convenios__vendedores-titulo">¿Se aplica también {vendedoresDe(c.id) === 1 ? "al vendedor" : `a los ${vendedoresDe(c.id)} vendedores`} este mes?</legend>
                      <label className="convenios__vendedores-opcion"><input type="radio" name={`vend_${c.id}`} value="1" defaultChecked={c.porcentajes.find((x) => x.periodo === mes)?.aplicaVendedores ?? true} /> Sí, también a los vendedores</label>
                      <label className="convenios__vendedores-opcion"><input type="radio" name={`vend_${c.id}`} value="0" defaultChecked={c.porcentajes.find((x) => x.periodo === mes)?.aplicaVendedores === false} /> No, sin los vendedores</label>
                    </fieldset>
                  </>}
                </div>
              ))}</div>
              {puede && <button className="btn-primario mt-4">Guardar los % de {periodoLargo(mes)}</button>}
              <p className="mt-2 text-xs text-gray-500">Si el mes ya está importado, al guardar se recalcula solo su Plus (y el de los meses siguientes). Lo cargado a mano y los meses ya pagados por completo no se tocan.</p>
            </form>
          )}
        </section>
      </div>
      {convenios.length > 0 && (
        <section className="tarjeta mt-5 overflow-x-auto p-4">
          <h2 className="mb-2 font-semibold">Últimos 12 meses</h2>
          <table className="tabla text-sm"><thead><tr><th>Convenio</th>{meses.map((m) => <th key={m} className="text-right">{etiquetaPeriodo(m)}</th>)}</tr></thead>
            <tbody>{convenios.map((c) => <tr key={c.id} className={c.activo ? "" : "text-gray-400"}><td>{c.nombre}</td>{meses.map((m) => { const f = c.porcentajes.find((x) => x.periodo === m); return <td key={m} className="text-right">{f ? `${Number(f.porcentaje).toLocaleString("es-AR")} %` : "—"}{f && !f.aplicaVendedores && vendedoresDe(c.id) > 0 && <span className="block text-xs text-amber-700" title="Ese mes no se aplicó a los vendedores">sin los vendedores</span>}</td>; })}</tr>)}</tbody></table>
        </section>
      )}
    </>
  );
}
