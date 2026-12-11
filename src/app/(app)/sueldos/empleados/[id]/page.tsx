import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { Aviso, Encabezado } from "@/components/ui";
import { formatearCuit } from "@/lib/validaciones";
import { AREAS_SUELDO, etiquetaPeriodo, nombreGremio } from "@/lib/sueldos/tipos";
import { PestanasSueldos } from "../../Pestanas";
import { editarEmpleadoAccion } from "../../acciones";

export const metadata = { title: "Empleado" };

export default async function Empleado({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const u = await requerirPermisoPagina("sueldos.ver");
  const id = Number((await params).id);
  const e = Number.isInteger(id) ? await prisma.empleado.findUnique({ where: { id }, include: { razonSocial: true, sueldos: { include: { periodoSueldo: true }, orderBy: { periodoSueldo: { periodo: "desc" } }, take: 12 } } }) : null;
  if (!e) notFound();
  const sp = await searchParams;
  const convenios = await prisma.convenioPlus.findMany({ where: { OR: [{ activo: true }, { id: e.convenioPlusId ?? 0 }] }, orderBy: [{ orden: "asc" }, { nombre: "asc" }] });
  const puede = tienePermiso(u, "sueldos.editar");
  const sectores = await prisma.sectorSueldo.findMany({ where: { OR: [{ activo: true }, { id: e.sectorId ?? 0 }] }, include: { convenioPlus: true }, orderBy: { nombre: "asc" } });
  const delSector = sectores.find((x) => x.id === e.sectorId)?.convenioPlus?.nombre;
  return (
    <>
      <Encabezado titulo={e.nombre} subtitulo={`${e.sueldoFijo ? "Sueldo fijo (sin recibo) · " : ""}${e.razonSocial.nombre} · legajo ${e.legajo ?? "—"} · CUIL ${formatearCuit(e.cuil)} · ${nombreGremio(e.gremio)}${e.categoria ? ` · ${e.categoria}` : ""}${e.fechaIngreso ? ` · ingreso ${fecha(e.fechaIngreso)}` : ""}`} volver="/sueldos/empleados" />
      <PestanasSueldos activa="empleados" />
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <form action={editarEmpleadoAccion.bind(null, id)} className="tarjeta grid max-w-3xl gap-4 p-4 sm:grid-cols-2">
        <label className="block"><span className="etiqueta">Área (para el costo)</span><select name="area" defaultValue={e.area} className="input" disabled={!puede}>{Object.entries(AREAS_SUELDO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" name="esChofer" value="1" defaultChecked={e.esChofer} disabled={!puede} /> Es chofer: no se paga acá (va con su liquidación); sus cargas sociales del recibo van a los camiones que manejó</label>
        <label className="block"><span className="etiqueta">Sector</span><select name="sectorId" defaultValue={e.sectorId ?? ""} className="input" disabled={!puede}><option value="">— Sin sector (el Plus no se actualiza) —</option>{sectores.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.convenioPlus ? ` · ${c.convenioPlus.nombre}` : " · no se actualiza"}</option>)}</select><span className="mt-1 block text-xs text-gray-500">El Plus se actualiza con el convenio del sector. Los sectores se configuran en «Convenios del Plus».</span></label>
        <label className="block"><span className="etiqueta">Convenio del Plus propio (solo si es distinto al del sector)</span><select name="convenioPlusId" defaultValue={e.convenioPlusId ?? ""} className="input" disabled={!puede}><option value="">— El del sector{delSector ? ` (${delSector})` : ""} —</option>{convenios.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Sueldo fijo mensual (sin recibo)</span><input name="sueldoFijo" defaultValue={e.sueldoFijo ? String(e.sueldoFijo).replace(".", ",") : ""} inputMode="decimal" className="input" disabled={!puede || e.esChofer} placeholder="Vacío = cobra por recibo" /><span className="mt-1 block text-xs text-gray-500">Lo decide el directorio / la gerencia. Se agrega solo a cada mes que se importe de su empresa; al cambiarlo, rige desde los meses que todavía no tienen pagos.</span></label>
        <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" name="cobraPlus" value="1" defaultChecked={e.cobraPlus} disabled={!puede} /> Cobra el Plus del mes</label>
        <label className="block"><span className="etiqueta">Gremio</span><input name="gremio" defaultValue={e.gremio ?? ""} className="input" disabled={!puede} placeholder="ETA, COM, ACOP, TRA…" /><span className="mt-1 block text-xs text-gray-500">Del resumen del contador o deducido de la categoría del recibo.</span></label>
        <label className="block"><span className="etiqueta">Banco</span><input name="banco" defaultValue={e.banco ?? ""} className="input" disabled={!puede} /></label>
        <label className="block"><span className="etiqueta">CBU</span><input name="cbu" defaultValue={e.cbu ?? ""} className="input" inputMode="numeric" placeholder="22 dígitos" disabled={!puede} /></label>
        <label className="block sm:col-span-2"><span className="etiqueta">Observaciones</span><input name="observaciones" defaultValue={e.observaciones ?? ""} className="input" disabled={!puede} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="activo" value="1" defaultChecked={e.activo} disabled={!puede} /> Activo</label>
        {puede && <div className="flex gap-2 sm:col-span-2"><button className="btn-primario">Guardar</button><Link href="/sueldos/empleados" className="btn-secundario">Cancelar</Link></div>}
      </form>
      <section className="tarjeta mt-5 max-w-3xl p-4">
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
