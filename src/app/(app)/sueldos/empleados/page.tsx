import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha } from "@/lib/formato";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { formatearCuit } from "@/lib/validaciones";
import { AREAS_SUELDO, etiquetaPeriodo, nombreGremio, periodoAnterior, periodoValido } from "@/lib/sueldos/tipos";
import { pesos } from "@/lib/formato";
import { PestanasSueldos } from "../Pestanas";
import { asignarCentroAccion, asignarConvenioAccion, cargarPlusCbuAccion, crearEmpleadoFijoAccion } from "../acciones";
import { centrosCosto } from "@/lib/costos/centros";
import { MarcarTodas } from "@/components/MarcarTodas";
import { VentanaEmergente } from "@/components/VentanaEmergente";

export const metadata = { title: "Empleados" };

/** FB-350: empleados de cada empresa (se crean al importar el resumen del contador). */
export default async function Empleados({ searchParams }: { searchParams: Promise<{ empresa?: string; q?: string; inactivos?: string; area?: string; centro?: string; mes?: string; ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("sueldos.ver");
  const sp = await searchParams;
  const empresas = await prisma.razonSocial.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } });
  const q = sp.q?.trim();
  // FB-417: filtros por área (o choferes) y por centro de costo («-» = sin centro)
  const area = sp.area === "CHOFER" || (sp.area && sp.area in AREAS_SUELDO) ? sp.area : "";
  const centro = sp.centro?.trim() ?? "";
  const emps = await prisma.empleado.findMany({
    where: { ...(area === "CHOFER" ? { esChofer: true } : area ? { area, esChofer: false } : {}), ...(centro === "-" ? { centroCosto: null } : centro ? { centroCosto: centro } : {}), ...(Number(sp.empresa) ? { razonSocialId: Number(sp.empresa) } : {}), ...(sp.inactivos ? {} : { activo: true }), ...(q ? { OR: [{ nombre: { contains: q, mode: "insensitive" } }, { cuil: { contains: q.replace(/\D/g, "") || q } }, { legajo: { contains: q } }] } : {}) },
    include: { razonSocial: true, convenioPlus: true }, orderBy: [{ razonSocialId: "asc" }, { legajo: "asc" }, { nombre: "asc" }],
  });
  const convenios = await prisma.convenioPlus.findMany({ where: { activo: true }, orderBy: [{ orden: "asc" }, { nombre: "asc" }] });
  const centros = await centrosCosto(false);
  const todos = await prisma.empleado.findMany({ where: { activo: true }, include: { razonSocial: { select: { nombre: true } } }, orderBy: { nombre: "asc" } });
  const nombreCentro = new Map(centros.map((c) => [c.valor, c.etiqueta]));
  const puede = tienePermiso(u, "sueldos.editar");
  // FB-361: por defecto, el mes anterior al primero importado (su Plus es la base del cálculo con el %)
  const primero = await prisma.periodoSueldo.findFirst({ orderBy: { periodo: "asc" }, select: { periodo: true } });
  const mesPlus = periodoValido(sp.mes) ? sp.mes : primero ? periodoAnterior(primero.periodo) : new Date().toISOString().slice(0, 7);
  const volver = `?${new URLSearchParams(Object.entries({ empresa: sp.empresa ?? "", q: q ?? "", inactivos: sp.inactivos ?? "", area, centro }).filter(([, v]) => v)).toString()}`;
  return (
    <>
      <Encabezado titulo="Empleados" subtitulo="Se crean y actualizan al importar el resumen del contador, o con «+ Nuevo empleado». En la ficha se elige el área (para el costo), si es chofer y su banco / CBU">
        {/* FB-447: alta de cualquier empleado (con recibo / L1, solo Plus / L2, sueldo fijo o equivalente a otro) */}
        {puede && (
          <VentanaEmergente etiqueta="+ Nuevo empleado" titulo="Nuevo empleado" ancho="max-w-[min(95vw,60rem)]">
            <form action={crearEmpleadoFijoAccion} className="grid gap-3 text-left text-sm font-normal sm:grid-cols-2 lg:grid-cols-3">
              <label className="block"><span className="etiqueta">Empresa</span><select name="razonSocialId" required className="input" defaultValue={empresas.length === 1 ? String(empresas[0].id) : ""}><option value="">Elegí…</option>{empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></label>
              <label className="block"><span className="etiqueta">Nombre y apellido</span><input name="nombre" required className="input" /></label>
              <label className="block"><span className="etiqueta">CUIL</span><input name="cuil" required inputMode="numeric" className="input" /></label>
              <label className="block sm:col-span-2 lg:col-span-3"><span className="etiqueta">Cómo cobra</span>
                <select name="modalidad" className="input" defaultValue="RECIBO">
                  <option value="RECIBO">Con recibo (L1): el sueldo viene en el resumen del contador</option>
                  <option value="SOLO_PLUS">Solo el Plus (L2), sin recibo</option>
                  <option value="FIJO">Sueldo fijo mensual, sin recibo</option>
                  <option value="EQUIVALENTE">Equivalente al sueldo de otro, sin recibo</option>
                </select>
              </label>
              <label className="block"><span className="etiqueta">Legajo (opcional)</span><input name="legajo" className="input" /></label>
              <label className="block"><span className="etiqueta">Fecha de ingreso (opcional)</span><input type="date" name="fechaIngreso" className="input" /></label>
              <label className="block"><span className="etiqueta">Área (para el costo)</span><select name="area" required className="input" defaultValue="ADMINISTRACION">{Object.entries(AREAS_SUELDO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="block"><span className="etiqueta">Centro de costo</span><select name="centroCosto" className="input" defaultValue=""><option value="">— Sin centro —</option>{centros.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
              <label className="block"><span className="etiqueta">CBU (opcional)</span><input name="cbu" inputMode="numeric" placeholder="22 dígitos" className="input" /></label>
              <label className="block"><span className="etiqueta">Sueldo fijo mensual (solo si es sueldo fijo)</span><input name="sueldoFijo" inputMode="decimal" className="input" /></label>
              <label className="block"><span className="etiqueta">Equivalente a (solo si es «equivalente»)</span><select name="equivalenteAId" className="input" defaultValue=""><option value="">—</option>{todos.map((o) => <option key={o.id} value={o.id}>{o.nombre} ({o.razonSocial.nombre})</option>)}</select><span className="mt-1 flex items-center gap-2 text-sm"><input type="checkbox" name="equivL2" value="1" /> Se paga por L2</span></label>
              <div className="space-y-1 pt-5">
                <label className="flex items-center gap-2"><input type="checkbox" name="cobraPlus" value="1" /> Cobra el Plus del mes</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="esChofer" value="1" /> Es chofer</label>
              </div>
              <p className="text-xs text-gray-500 sm:col-span-2 lg:col-span-3">Con recibo (L1): se completa solo al importar el resumen del contador de su empresa (por el CUIL). Sin recibo (L2, sueldo fijo o equivalente): se agrega solo a cada mes que importes de su empresa.</p>
              <div className="sm:col-span-2 lg:col-span-3"><button className="btn-primario">Crear empleado</button></div>
            </form>
          </VentanaEmergente>
        )}
      </Encabezado>
      <PestanasSueldos activa="empleados" />
      {sp.ok && <Aviso>{sp.ok}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      {puede && (
        <details className="tarjeta mb-4 p-3 text-sm" open={!!sp.mes}>
          <summary className="cursor-pointer font-medium">Cargar de forma masiva el Plus de un mes y los CBU</summary>
          <p className="mt-2 text-gray-600">Bajá la planilla (trae a todos los empleados con lo que ya tienen cargado), completá las columnas <b>CBU</b> y <b>Plus</b> y subila. También sirve la base de datos de sueldos (Empresa, Legajo, Nombre, CUIL, Gremio, CBU, «Plus septiembre…»). Las celdas vacías o con «-» no cambian nada. Con la columna Gremio, a cada uno se le asigna el convenio del Plus de su gremio (los % se cargan en «Convenios del Plus»). El Plus de un mes que no se importó (por ejemplo septiembre) queda como base y desde el mes siguiente se calcula solo con el %. Lo que no se pueda cargar se saltea y se avisa la fila y el motivo.</p>
          <form action={cargarPlusCbuAccion} className="mt-2 flex flex-wrap items-end gap-2">
            <label className="block"><span className="etiqueta">Mes del Plus</span><input type="month" name="mes" defaultValue={mesPlus} required className="input" /></label>
            <button className="btn-secundario" formAction="/api/sueldos-plus-cbu" formMethod="get" formNoValidate>Bajar planilla de ese mes</button>
            <label className="block"><span className="etiqueta">Planilla completa</span><input type="file" name="archivo" accept=".xlsx,.csv" required className="input" /></label>
            <button className="btn-primario">Cargar</button>
          </form>
        </details>
      )}
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label className="block"><span className="etiqueta">Empresa</span><select name="empresa" defaultValue={sp.empresa ?? ""} className="input"><option value="">Todas</option>{empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Buscar</span><input name="q" defaultValue={q ?? ""} placeholder="Nombre, CUIL o legajo" className="input" /></label>
        <label className="block"><span className="etiqueta">Área</span><select name="area" defaultValue={area} className="input"><option value="">Todas</option>{Object.entries(AREAS_SUELDO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}<option value="CHOFER">Choferes</option></select></label>
        <label className="block"><span className="etiqueta">Centro de costo</span><select name="centro" defaultValue={centro} className="input"><option value="">Todos</option><option value="-">— Sin centro —</option>{centros.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
        <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" name="inactivos" value="1" defaultChecked={!!sp.inactivos} /> Ver inactivos</label>
        <input type="hidden" name="mes" value={mesPlus} />
        <button className="btn-secundario">Ver</button>
        {(area || centro) && <span className="pb-2 text-sm text-gray-600">{emps.length} empleado(s)</span>}
      </form>
      {!emps.length ? <Vacio>No hay empleados. Se cargan al importar el resumen del contador o con «+ Nuevo empleado».</Vacio> : (
        <form action={asignarConvenioAccion} className="tarjeta overflow-x-auto">
          <input type="hidden" name="volver" value={volver} />
          {puede && (
            <div className="flex flex-wrap items-end gap-2 border-b border-gray-100 p-3 text-sm">
              <span className="pb-2 text-gray-600">A los tildados, convenio del Plus:</span>
              <select name="convenioPlusId" className="input max-w-xs" defaultValue=""><option value="">— Sin convenio —</option>{convenios.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
              <button className="btn-secundario">Asignar</button>
              <span className="pb-2 pl-3 text-gray-600">Centro de costo:</span>
              <select name="centroCosto" className="input max-w-xs" defaultValue=""><option value="">— Sin centro —</option>{centros.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select>
              <button className="btn-secundario" formAction={asignarCentroAccion}>Asignar centro</button>
            </div>
          )}
          <table className="tabla text-sm">
            <thead><tr>{puede && <th><MarcarTodas name="emp" /></th>}<th>Empresa</th><th>Legajo</th><th>Nombre</th><th>CUIL</th><th>Ingreso</th><th>Gremio / cat.</th><th>Área</th><th>Convenio del Plus</th><th>Centro de costo</th><th>CBU</th><th className="text-right">Plus base</th><th /></tr></thead>
            <tbody>{emps.map((e) => (
              <tr key={e.id} className={e.activo ? "" : "text-gray-400"}>
                {puede && <td><input type="checkbox" name="emp" value={e.id} aria-label={`Elegir a ${e.nombre}`} /></td>}
                <td className="text-xs">{e.razonSocial.nombre}</td><td>{e.legajo}</td>
                <td><Link className="text-marca-700 hover:underline" href={`/sueldos/empleados/${e.id}`}>{e.nombre}</Link></td>
                <td className="whitespace-nowrap">{formatearCuit(e.cuil)}</td><td className="whitespace-nowrap">{e.fechaIngreso ? fecha(e.fechaIngreso) : "—"}</td>
                <td>{nombreGremio(e.gremio)}{e.categoria ? ` · ${e.categoria}` : ""}</td>
                <td>{e.esChofer ? <Insignia>Chofer · solo banco</Insignia> : AREAS_SUELDO[e.area] ?? e.area}{e.esVendedor && <span className="ml-1"><Insignia color="blue">Vendedor</Insignia></span>}{e.equivalenteAId ? <span className="block text-xs text-gray-500">Equivalente{e.soloPlus ? " por L2" : ""}</span> : e.soloPlus ? <span className="block text-xs text-gray-500">Solo Plus (L2)</span> : e.sueldoFijo && <span className="block text-xs text-gray-500">Fijo {pesos(e.sueldoFijo)}{e.cobraPlus ? "" : " · sin Plus"}</span>}</td>
                <td>{e.esChofer || !e.cobraPlus ? <span className="text-gray-400">no cobra Plus</span> : e.convenioPlus?.nombre ?? <span className="text-amber-700">Sin convenio</span>}</td>
                <td className="text-xs">{e.centroCosto ? nombreCentro.get(e.centroCosto) ?? e.centroCosto : "—"}</td>
                <td className="text-xs">{e.cbu ?? "—"}</td>
                <td className="whitespace-nowrap text-right text-xs">{e.plusBase !== null && e.plusBasePeriodo ? `${pesos(e.plusBase)} (${etiquetaPeriodo(e.plusBasePeriodo)})` : ""}</td>
                <td>{!e.activo && <Insignia color="red">Inactivo</Insignia>}</td>
              </tr>
            ))}</tbody>
          </table>
        </form>
      )}
    </>
  );
}
