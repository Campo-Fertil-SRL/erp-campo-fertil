import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha } from "@/lib/formato";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { formatearCuit } from "@/lib/validaciones";
import { AREAS_SUELDO, nombreGremio } from "@/lib/sueldos/tipos";
import { PestanasSueldos } from "../Pestanas";
import { asignarConvenioAccion } from "../acciones";

export const metadata = { title: "Empleados" };

/** FB-350: empleados de cada empresa (se crean al importar el resumen del contador). */
export default async function Empleados({ searchParams }: { searchParams: Promise<{ empresa?: string; q?: string; inactivos?: string; ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("sueldos.ver");
  const sp = await searchParams;
  const empresas = await prisma.razonSocial.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } });
  const q = sp.q?.trim();
  const emps = await prisma.empleado.findMany({
    where: { ...(Number(sp.empresa) ? { razonSocialId: Number(sp.empresa) } : {}), ...(sp.inactivos ? {} : { activo: true }), ...(q ? { OR: [{ nombre: { contains: q, mode: "insensitive" } }, { cuil: { contains: q.replace(/\D/g, "") || q } }, { legajo: { contains: q } }] } : {}) },
    include: { razonSocial: true, convenioPlus: true }, orderBy: [{ razonSocialId: "asc" }, { legajo: "asc" }, { nombre: "asc" }],
  });
  const convenios = await prisma.convenioPlus.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } });
  const puede = tienePermiso(u, "sueldos.editar");
  const volver = `?${new URLSearchParams(Object.entries({ empresa: sp.empresa ?? "", q: q ?? "", inactivos: sp.inactivos ?? "" }).filter(([, v]) => v)).toString()}`;
  return (
    <>
      <Encabezado titulo="Empleados" subtitulo="Se crean y actualizan al importar el resumen del contador. En la ficha se elige el área (para el costo), si es chofer y su banco / CBU" />
      <PestanasSueldos activa="empleados" />
      {sp.ok && <Aviso>{sp.ok}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label className="block"><span className="etiqueta">Empresa</span><select name="empresa" defaultValue={sp.empresa ?? ""} className="input"><option value="">Todas</option>{empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Buscar</span><input name="q" defaultValue={q ?? ""} placeholder="Nombre, CUIL o legajo" className="input" /></label>
        <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" name="inactivos" value="1" defaultChecked={!!sp.inactivos} /> Ver inactivos</label>
        <button className="btn-secundario">Ver</button>
      </form>
      {!emps.length ? <Vacio>No hay empleados. Se cargan al importar el resumen del contador.</Vacio> : (
        <form action={asignarConvenioAccion} className="tarjeta overflow-x-auto">
          <input type="hidden" name="volver" value={volver} />
          {puede && (
            <div className="flex flex-wrap items-end gap-2 border-b border-gray-100 p-3 text-sm">
              <span className="pb-2 text-gray-600">A los tildados, convenio del Plus:</span>
              <select name="convenioPlusId" className="input max-w-xs" defaultValue=""><option value="">— Sin convenio —</option>{convenios.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
              <button className="btn-secundario">Asignar</button>
              {!convenios.length && <span className="pb-2 text-xs text-amber-700">Primero creá los convenios en «Convenios del Plus».</span>}
            </div>
          )}
          <table className="tabla text-sm">
            <thead><tr>{puede && <th />}<th>Empresa</th><th>Legajo</th><th>Nombre</th><th>CUIL</th><th>Ingreso</th><th>Gremio / cat.</th><th>Área</th><th>Convenio del Plus</th><th>CBU</th><th /></tr></thead>
            <tbody>{emps.map((e) => (
              <tr key={e.id} className={e.activo ? "" : "text-gray-400"}>
                {puede && <td>{!e.esChofer && <input type="checkbox" name="emp" value={e.id} aria-label={`Elegir a ${e.nombre}`} />}</td>}
                <td className="text-xs">{e.razonSocial.nombre}</td><td>{e.legajo}</td>
                <td><Link className="text-marca-700 hover:underline" href={`/sueldos/empleados/${e.id}`}>{e.nombre}</Link></td>
                <td className="whitespace-nowrap">{formatearCuit(e.cuil)}</td><td className="whitespace-nowrap">{e.fechaIngreso ? fecha(e.fechaIngreso) : "—"}</td>
                <td>{nombreGremio(e.gremio)}{e.categoria ? ` · ${e.categoria}` : ""}</td>
                <td>{e.esChofer ? <Insignia>Chofer · solo banco</Insignia> : AREAS_SUELDO[e.area] ?? e.area}</td>
                <td>{e.esChofer ? "—" : e.convenioPlus?.nombre ?? <span className="text-amber-700">Sin convenio</span>}</td>
                <td className="text-xs">{e.cbu ?? "—"}</td>
                <td>{!e.activo && <Insignia color="red">Inactivo</Insignia>}</td>
              </tr>
            ))}</tbody>
          </table>
        </form>
      )}
    </>
  );
}
