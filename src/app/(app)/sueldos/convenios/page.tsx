import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { AREAS_SUELDO, etiquetaPeriodo, periodoAnterior, periodoLargo, periodoValido } from "@/lib/sueldos/tipos";
import { PestanasSueldos } from "../Pestanas";
import { MesConvenios } from "./MesConvenios";
import { guardarConvenioAccion, guardarPorcentajesAccion, guardarSectorAccion } from "../acciones";

export const metadata = { title: "Convenios del Plus" };

/** FB-350: convenios del Plus (los define el usuario) y su % de cada mes. Cada empleado tiene el suyo en la ficha. */
export default async function Convenios({ searchParams }: { searchParams: Promise<{ mes?: string; ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("sueldos.ver");
  const sp = await searchParams;
  const mes = periodoValido(sp.mes) ? sp.mes : new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 7);
  const meses = [mes]; for (let i = 0; i < 11; i++) meses.push(periodoAnterior(meses[meses.length - 1]));
  const convenios = await prisma.convenioPlus.findMany({ orderBy: [{ activo: "desc" }, { orden: "asc" }, { nombre: "asc" }], include: { porcentajes: { where: { periodo: { in: meses } } }, _count: { select: { empleados: { where: { activo: true } } } } } });
  const activos = convenios.filter((c) => c.activo);
  const pct = (c: (typeof convenios)[number], p: string) => c.porcentajes.find((x) => x.periodo === p)?.porcentaje;
  const puede = tienePermiso(u, "sueldos.editar");
  const sectores = await prisma.sectorSueldo.findMany({ orderBy: [{ activo: "desc" }, { nombre: "asc" }], include: { _count: { select: { empleados: { where: { activo: true } } } } } });
  return (
    <>
      <Encabezado titulo="Convenios del Plus" subtitulo="Plus del mes = Plus del mes anterior × (1 + % del convenio del mes). Cada sector se actualiza con un convenio (índice); en la ficha de un empleado se le puede poner otro. Sin sector o sector sin convenio: 0 % (el Plus queda igual)" />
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
            <form action={guardarPorcentajesAccion}>
              <input type="hidden" name="periodo" value={mes} />
              <h2 className="mb-3 font-semibold">% de {periodoLargo(mes)}</h2>
              <div className="grid gap-3 sm:grid-cols-2">{activos.map((c) => (
                <label key={c.id} className="block"><span className="etiqueta">{c.nombre}</span>
                  <span className="flex items-center gap-1"><input name={`pct_${c.id}`} defaultValue={pct(c, mes)?.toString().replace(".", ",") ?? ""} className="input" inputMode="decimal" placeholder="0" disabled={!puede} /> %</span></label>
              ))}</div>
              {puede && <button className="btn-primario mt-4">Guardar los % de {periodoLargo(mes)}</button>}
              <p className="mt-2 text-xs text-gray-500">Si el mes ya está importado, después de cargar los % entrá a ese mes y tocá «Recalcular el Plus».</p>
            </form>
          )}
        </section>
      </div>
      <section className="tarjeta mt-5 p-4">
        <h2 className="mb-1 font-semibold">Sectores</h2>
        <p className="mb-3 text-sm text-gray-500">Con qué convenio se actualiza el Plus de los empleados de cada sector (ej. Administración y Ventas con Comercio) y su área para el costo. Los sectores sin convenio (ej. Choferes) no se actualizan. El sector de cada empleado se elige en el listado de Empleados, en su ficha o con la planilla (columna Sector).</p>
        {!sectores.length && <p className="mb-3 text-sm text-gray-500">Todavía no hay sectores: se crean solos al subir la planilla con la columna Sector, o acá abajo.</p>}
        <div className="space-y-2">{sectores.map((sc) => (
          <form key={sc.id} action={guardarSectorAccion.bind(null, sc.id)} className="flex flex-wrap items-center gap-2 text-sm">
            <input name="nombre" defaultValue={sc.nombre} className="input max-w-[12rem]" disabled={!puede} aria-label="Nombre del sector" />
            <label className="flex items-center gap-1">Convenio: <select name="convenioPlusId" defaultValue={sc.convenioPlusId ?? ""} className="input max-w-[14rem]" disabled={!puede}><option value="">— No se actualiza —</option>{convenios.filter((c) => c.activo || c.id === sc.convenioPlusId).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
            <label className="flex items-center gap-1">Área: <select name="area" defaultValue={sc.area} className="input max-w-[11rem]" disabled={!puede}>{Object.entries(AREAS_SUELDO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="flex items-center gap-1"><input type="checkbox" name="activo" value="1" defaultChecked={sc.activo} disabled={!puede} /> Activo</label>
            <span className="text-xs text-gray-500">{sc._count.empleados} empleado(s)</span>
            {puede && <button className="btn-secundario !py-1">Guardar</button>}
          </form>
        ))}</div>
        {puede && (
          <form action={guardarSectorAccion.bind(null, null)} className="mt-4 flex flex-wrap items-end gap-2 border-t border-gray-100 pt-3 text-sm">
            <label className="block"><span className="etiqueta">Nuevo sector</span><input name="nombre" required className="input" placeholder="Ej. Ventas" /></label>
            <label className="block"><span className="etiqueta">Convenio</span><select name="convenioPlusId" className="input" defaultValue=""><option value="">— No se actualiza —</option>{activos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
            <label className="block"><span className="etiqueta">Área (costo)</span><select name="area" className="input" defaultValue="ADMINISTRACION">{Object.entries(AREAS_SUELDO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <button className="btn-primario">Agregar</button>
          </form>
        )}
      </section>
      {convenios.length > 0 && (
        <section className="tarjeta mt-5 overflow-x-auto p-4">
          <h2 className="mb-2 font-semibold">Últimos 12 meses</h2>
          <table className="tabla text-sm"><thead><tr><th>Convenio</th>{meses.map((m) => <th key={m} className="text-right">{etiquetaPeriodo(m)}</th>)}</tr></thead>
            <tbody>{convenios.map((c) => <tr key={c.id} className={c.activo ? "" : "text-gray-400"}><td>{c.nombre}</td>{meses.map((m) => <td key={m} className="text-right">{pct(c, m) !== undefined ? `${Number(pct(c, m)).toLocaleString("es-AR")} %` : "—"}</td>)}</tr>)}</tbody></table>
        </section>
      )}
    </>
  );
}
