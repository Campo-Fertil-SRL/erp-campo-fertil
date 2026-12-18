import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { Aviso, Encabezado } from "@/components/ui";
import { formatearCuit } from "@/lib/validaciones";
import { AREAS_SUELDO, etiquetaPeriodo, nombreGremio, periodoAnterior } from "@/lib/sueldos/tipos";
import { PestanasSueldos } from "../../Pestanas";
import { centrosCosto } from "@/lib/costos/centros";
import { cargarPlusMesAccion, editarEmpleadoAccion } from "../../acciones";

export const metadata = { title: "Empleado" };

export default async function Empleado({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requerirPermisoPagina("sueldos.ver");
  const id = Number((await params).id);
  const e = Number.isInteger(id) ? await prisma.empleado.findUnique({ where: { id }, include: { razonSocial: true, sueldos: { include: { periodoSueldo: true }, orderBy: { periodoSueldo: { periodo: "desc" } }, take: 12 } } }) : null;
  if (!e) notFound();
  const sp = await searchParams;
  const convenios = await prisma.convenioPlus.findMany({ where: { OR: [{ activo: true }, { id: e.convenioPlusId ?? 0 }] }, orderBy: [{ orden: "asc" }, { nombre: "asc" }] });
  const puede = tienePermiso(u, "sueldos.editar");
  const centros = await centrosCosto(false);
  const otros = await prisma.empleado.findMany({ where: { activo: true, id: { not: e.id } }, include: { razonSocial: { select: { nombre: true } } }, orderBy: { nombre: "asc" } });
  return (
    <>
      <Encabezado titulo={e.nombre} subtitulo={`${e.equivalenteAId ? `Equivalente${e.soloPlus ? " por L2" : ""} · ` : e.soloPlus ? "Solo Plus (L2) · " : e.sueldoFijo ? "Sueldo fijo (sin recibo) · " : ""}${e.razonSocial.nombre} · legajo ${e.legajo ?? "—"} · CUIL ${formatearCuit(e.cuil)} · ${nombreGremio(e.gremio)}${e.categoria ? ` · ${e.categoria}` : ""}${e.fechaIngreso ? ` · ingreso ${fecha(e.fechaIngreso)}` : ""}`} volver="/sueldos/empleados" />
      <PestanasSueldos activa="empleados" />
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      {sp.ok && <Aviso>{sp.ok}</Aviso>}
      <form action={editarEmpleadoAccion.bind(null, id)} className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <label className="block"><span className="etiqueta">Área (para el costo)</span><select name="area" defaultValue={e.area} className="input" disabled={!puede}>{Object.entries(AREAS_SUELDO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" name="esChofer" value="1" defaultChecked={e.esChofer} disabled={!puede} /> Es chofer: no se paga acá (va con su liquidación); sus cargas sociales del recibo van a los camiones que manejó</label>
        <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" name="esVendedor" value="1" defaultChecked={e.esVendedor} disabled={!puede} /> Es vendedor: al cargar el % del convenio de cada mes se elige si la actualización también le llega</label>
        <label className="block"><span className="etiqueta">Convenio del Plus</span><select name="convenioPlusId" defaultValue={e.convenioPlusId ?? ""} className="input" disabled={!puede}><option value="">— Sin convenio (el Plus no se actualiza) —</option>{convenios.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        {/* FB-377: cómo cobra: por recibo, sueldo fijo (sin recibo) o solo el Plus (L2) */}
        <label className="block"><span className="etiqueta">Cómo cobra</span><select name="modalidad" defaultValue={e.equivalenteAId ? "EQUIVALENTE" : e.soloPlus ? "SOLO_PLUS" : e.sueldoFijo ? "FIJO" : "RECIBO"} className="input" disabled={!puede || e.esChofer}><option value="RECIBO">Por recibo (del contador)</option><option value="FIJO">Sueldo fijo mensual (sin recibo)</option><option value="SOLO_PLUS">Solo el Plus (L2)</option><option value="EQUIVALENTE">Equivalente al sueldo de otro empleado</option></select><span className="mt-1 block text-xs text-gray-500">Los de sueldo fijo y los de solo Plus se agregan solos a cada mes que se importe de su empresa.</span></label>
        <label className="block"><span className="etiqueta">Sueldo fijo mensual (si cobra sueldo fijo)</span><input name="sueldoFijo" defaultValue={e.sueldoFijo ? String(e.sueldoFijo).replace(".", ",") : ""} inputMode="decimal" className="input" disabled={!puede || e.esChofer} placeholder="Solo para «sueldo fijo»" /><span className="mt-1 block text-xs text-gray-500">Lo decide el directorio / la gerencia; al cambiarlo, rige desde los meses que todavía no tienen pagos.</span></label>
        <label className="block"><span className="etiqueta">Equivalente a (si es «equivalente»)</span><select name="equivalenteAId" defaultValue={e.equivalenteAId ?? ""} className="input" disabled={!puede}><option value="">—</option>{otros.map((o) => <option key={o.id} value={o.id}>{o.nombre} ({o.razonSocial.nombre})</option>)}</select>
          <span className="mt-1 flex items-center gap-2 text-sm"><input type="checkbox" name="equivL2" value="1" defaultChecked={!!e.equivalenteAId && e.soloPlus} disabled={!puede} /> Se paga por L2 (el monto va al Plus)</span>
          <span className="mt-1 block text-xs text-gray-500">Cada mes toma el neto de esa persona; en el mes se puede cambiar a mano.</span></label>
        <label className="block"><span className="etiqueta">Centro de costo</span><select name="centroCosto" defaultValue={e.centroCosto ?? ""} className="input" disabled={!puede}><option value="">— Sin centro de costo —</option>{centros.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
        <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" name="cobraPlus" value="1" defaultChecked={e.cobraPlus} disabled={!puede} /> Cobra el Plus del mes</label>
        <label className="block"><span className="etiqueta">Gremio</span><input name="gremio" defaultValue={e.gremio ?? ""} className="input" disabled={!puede} placeholder="ETA, COM, ACOP, TRA…" /><span className="mt-1 block text-xs text-gray-500">Del resumen del contador o deducido de la categoría del recibo.</span></label>
        <label className="block"><span className="etiqueta">Banco</span><input name="banco" defaultValue={e.banco ?? ""} className="input" disabled={!puede} /></label>
        <label className="block"><span className="etiqueta">CBU</span><input name="cbu" defaultValue={e.cbu ?? ""} className="input" inputMode="numeric" placeholder="22 dígitos" disabled={!puede} /></label>
        <label className="block sm:col-span-2 lg:col-span-3 xl:col-span-4"><span className="etiqueta">Observaciones</span><input name="observaciones" defaultValue={e.observaciones ?? ""} className="input" disabled={!puede} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="activo" value="1" defaultChecked={e.activo} disabled={!puede} /> Activo</label>
        {puede && <div className="flex gap-2 sm:col-span-2 lg:col-span-3 xl:col-span-4"><button className="btn-primario">Guardar</button><Link href="/sueldos/empleados" className="btn-secundario">Cancelar</Link></div>}
      </form>
      {/* FB-450: el Plus de un mes a mano (sin planilla): el del mes anterior para arrancar el cálculo, o corregir uno */}
      {puede && e.cobraPlus && (() => {
        const hoy = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 7);
        const mesDef = e.plusBasePeriodo ?? periodoAnterior(hoy);
        return (
          <form action={cargarPlusMesAccion.bind(null, id)} className="tarjeta mt-5 flex flex-wrap items-end gap-2 p-4 text-sm">
            <p className="w-full font-semibold">Plus de un mes (a mano)</p>
            <label className="block"><span className="etiqueta">Mes</span><input type="month" name="periodo" defaultValue={mesDef} required className="input" /></label>
            <label className="block"><span className="etiqueta">Plus $</span><input name="plus" defaultValue={e.plusBase && e.plusBasePeriodo === mesDef ? String(e.plusBase).replace(".", ",") : ""} inputMode="decimal" required className="input w-40 text-right" /></label>
            <button className="btn-primario">Guardar Plus</button>
            <p className="w-full text-xs text-gray-500">Por ejemplo, el Plus del mes anterior para que el mes siguiente se calcule con el % del convenio. Si ese mes ya está importado, se guarda en ese mes (como cargado a mano); si no, queda como base.{e.plusBase && e.plusBasePeriodo ? ` Cargado hoy: ${pesos(e.plusBase)} de ${etiquetaPeriodo(e.plusBasePeriodo)}.` : ""}</p>
          </form>
        );
      })()}
      <section className="tarjeta mt-5 p-4">
        <h2 className="mb-2 font-semibold">Últimos meses</h2>
        {!e.sueldos.length ? <p className="text-sm text-gray-500">Sin sueldos importados.</p> : (
          <table className="tabla text-sm"><thead><tr><th>Mes</th><th className="text-right">Remunerativo</th><th className="text-right">No remun.</th><th className="text-right">Neto</th><th className="text-right">Plus</th></tr></thead>
            <tbody>{e.sueldos.map((s) => (
              <tr key={s.id}><td><Link className="text-marca-700 hover:underline" href={`/sueldos/${s.periodoId}`}>{etiquetaPeriodo(s.periodoSueldo.periodo)}</Link></td><td className="text-right">{pesos(s.remunerativo)}</td><td className="text-right">{pesos(s.noRemunerativo)}</td><td className="text-right">{pesos(s.neto)}{s.sinRecibo && <span className="block text-xs text-gray-500">fijo</span>}</td><td className="text-right">{pesos(s.plus)}</td></tr>
            ))}</tbody></table>
        )}
      </section>
    </>
  );
}
