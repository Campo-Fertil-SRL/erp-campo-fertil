import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha } from "@/lib/formato";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { formatearCuit } from "@/lib/validaciones";
import { AREAS_SUELDO, nombreGremio } from "@/lib/sueldos/tipos";
import { PestanasSueldos } from "../Pestanas";

export const metadata = { title: "Empleados" };

/** FB-350: empleados de cada empresa (se crean al importar el resumen del contador). */
export default async function Empleados({ searchParams }: { searchParams: Promise<{ empresa?: string; q?: string; inactivos?: string; ok?: string; error?: string }> }) {
  await requerirPermisoPagina("sueldos.ver");
  const sp = await searchParams;
  const empresas = await prisma.razonSocial.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } });
  const q = sp.q?.trim();
  const emps = await prisma.empleado.findMany({
    where: { ...(Number(sp.empresa) ? { razonSocialId: Number(sp.empresa) } : {}), ...(sp.inactivos ? {} : { activo: true }), ...(q ? { OR: [{ nombre: { contains: q, mode: "insensitive" } }, { cuil: { contains: q.replace(/\D/g, "") || q } }, { legajo: { contains: q } }] } : {}) },
    include: { razonSocial: true }, orderBy: [{ razonSocialId: "asc" }, { legajo: "asc" }, { nombre: "asc" }],
  });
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
        <div className="tarjeta overflow-x-auto">
          <table className="tabla text-sm">
            <thead><tr><th>Empresa</th><th>Legajo</th><th>Nombre</th><th>CUIL</th><th>Ingreso</th><th>Gremio / cat.</th><th>Área</th><th>CBU</th><th /></tr></thead>
            <tbody>{emps.map((e) => (
              <tr key={e.id} className={e.activo ? "" : "text-gray-400"}>
                <td className="text-xs">{e.razonSocial.nombre}</td><td>{e.legajo}</td>
                <td><Link className="text-marca-700 hover:underline" href={`/sueldos/empleados/${e.id}`}>{e.nombre}</Link></td>
                <td className="whitespace-nowrap">{formatearCuit(e.cuil)}</td><td className="whitespace-nowrap">{e.fechaIngreso ? fecha(e.fechaIngreso) : "—"}</td>
                <td>{nombreGremio(e.gremio)}{e.categoria ? ` · ${e.categoria}` : ""}</td>
                <td>{e.esChofer ? <Insignia>Chofer · solo banco</Insignia> : AREAS_SUELDO[e.area] ?? e.area}</td>
                <td className="text-xs">{e.cbu ?? "—"}</td>
                <td>{!e.activo && <Insignia color="red">Inactivo</Insignia>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}
