"use client";
// FB-350: importar el resumen de sueldos del contador (vista previa y confirmación).
import { useActionState } from "react";
import { Desvinculaciones } from "./Desvinculaciones";
import { confirmarResumenAccion, revisarResumenAccion, type EstadoImportacion } from "../acciones";
import { AREAS_SUELDO, TIPOS_LIQUIDACION, etiquetaLiquidacion, nombreGremio, periodoLargo } from "@/lib/sueldos/tipos";
import "./ImportadorSueldos.css";

/** «2026-11» → «2026-11-30» */
const $ = (v: string) => `$ ${Number(v).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function ImportadorSueldos({ empresas }: { empresas: { valor: string; etiqueta: string }[] }) {
  const [rev, revisar, revisando] = useActionState<EstadoImportacion, FormData>(revisarResumenAccion, undefined);
  const [conf, confirmar, confirmando] = useActionState<EstadoImportacion, FormData>(confirmarResumenAccion, undefined);
  const p = rev?.previa;
  const conErrores = p?.filas.filter((f) => f.errores.length).length ?? 0;
  const bloqueantes = p?.erroresArchivo.filter((e) => !e.endsWith("(se ignora)")) ?? [];
  const puede = p && !p.faltantes.length && p.filas.length && !conErrores && !bloqueantes.length && p.razonSocialId && p.periodo;
  return (
    <div className="space-y-4">
      <form action={revisar} className="tarjeta grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block sm:col-span-2"><span className="etiqueta">Recibos (.pdf) o resumen del contador (.xlsx)</span><input type="file" name="archivo" accept=".pdf,.xlsx,.csv" required className="input" /><span className="mt-1 block text-xs text-gray-500">Los recibos en PDF traen además lo que paga el empleador (contribuciones y costo total).</span></label>
        <label className="block"><span className="etiqueta">Empresa</span><select name="razonSocialId" className="input" defaultValue=""><option value="">Según el nombre del archivo</option>{empresas.map((e) => <option key={e.valor} value={e.valor}>{e.etiqueta}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Mes</span><input type="month" name="periodo" className="input" /><span className="mt-1 block text-xs text-gray-500">Vacío: según el nombre del archivo</span></label>
        {/* FB-456: el SAC liquidado aparte queda como otra liquidación del mes («DIC26 SAC») */}
        <label className="importador-sueldos__tipo"><span className="etiqueta">Recibo</span><select name="tipo" className="input" defaultValue=""><option value="">Según el nombre del archivo</option>{Object.entries(TIPOS_LIQUIDACION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><span className="importador-sueldos__ayuda">Si el nombre dice «SAC» o «aguinaldo», va como SAC; si dice «final», como liquidación final.</span></label>
        <div className="sm:col-span-2 lg:col-span-4"><button className="btn-primario" disabled={revisando}>{revisando ? "Revisando…" : "Revisar archivo"}</button></div>
      </form>
      {rev?.error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{rev.error}</p>}
      {p && (
        <div className="tarjeta space-y-3 p-4">
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <span>Empresa: <b>{p.empresa ?? <span className="text-red-700">no se reconoció: elegila arriba</span>}</b></span>
            <span>Mes: <b>{p.periodo ? periodoLargo(p.periodo) : <span className="text-red-700">no se reconoció: elegilo arriba</span>}</b></span>
            <span>Recibo: <b className={p.tipo !== "MENSUAL" ? "importador-sueldos__sac" : undefined}>{TIPOS_LIQUIDACION[p.tipo]}</b></span>
            <span>Empleados: <b>{p.filas.length}</b> ({p.filas.filter((f) => !f.empleadoId).length} nuevos, {p.filas.filter((f) => f.esChofer).length} choferes)</span>
            <span>Neto total: <b>{$(p.totales.neto)}</b></span>
            {p.totales.costoEmpleador && <span>Costo total del empleador: <b>{$(p.totales.costoEmpleador)}</b></span>}
            <span className="text-gray-500">{p.origen === "PDF" ? `Recibos en PDF${p.cuitEmpresa ? ` · CUIT ${p.cuitEmpresa}` : ""}` : "Resumen en Excel"}</span>
          </div>
          {p.erroresArchivo.length > 0 && <ul className="list-disc pl-5 text-sm text-red-700">{p.erroresArchivo.map((e) => <li key={e}>{e}</li>)}</ul>}
          {p.faltantes.length > 0 && <p className="text-sm text-red-700">Faltan columnas: {p.faltantes.join(", ")}.</p>}
          {p.yaImportado && p.tipo === "FINAL" && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Este mes ya tiene liquidaciones finales de esta empresa: se agregan los empleados de este archivo (los que ya estaban se actualizan; a los demás no se los toca).</p>}
          {p.yaImportado && p.tipo !== "FINAL" && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{p.tipo === "SAC" ? "El SAC de este mes" : "Este mes"} de esta empresa ya estaba importado: se actualizan los importes{p.conPagos ? ` (${p.conPagos} empleados ya tienen pagos: se mantienen)` : ""}. El Plus cargado a mano se respeta.</p>}
          {conErrores > 0 && <p className="text-sm text-red-700">Hay {conErrores} fila(s) con errores: corregí el archivo y volvé a revisarlo.</p>}
          <div className="max-h-[28rem] overflow-auto">
            <table className="tabla text-xs">
              <thead><tr><th>Fila</th><th>Legajo</th><th>Nombre</th><th>CUIL</th><th>Gremio / cat.</th><th>Área</th><th className="text-right">Remunerativo</th><th className="text-right">No remun.</th><th className="text-right">Retenciones</th><th className="text-right">Neto</th>{p.origen === "PDF" && <th className="text-right">Contrib. empleador</th>}{p.origen === "PDF" && <th className="text-right">Costo empleador</th>}<th>Revisar</th></tr></thead>
              <tbody>{p.filas.map((f) => (
                <tr key={f.n} className={f.errores.length ? "bg-red-50" : f.esChofer ? "text-gray-500" : ""}>
                  <td>{f.n}</td><td>{f.legajo}</td><td>{f.nombre}{!f.empleadoId && <span className="ml-1 rounded bg-blue-50 px-1 text-blue-700">nuevo</span>}</td><td>{f.cuil}</td>
                  <td className="whitespace-nowrap" title={nombreGremio(f.gremio)}>{f.gremio ?? "Sin gremio"}{f.categoria ? ` · ${f.categoria}` : ""}</td><td className="whitespace-nowrap">{f.esChofer ? "Chofer" : AREAS_SUELDO[f.area]}</td>
                  <td className="whitespace-nowrap text-right">{$(f.remunerativo)}</td><td className="whitespace-nowrap text-right">{$(f.noRemunerativo)}</td><td className="whitespace-nowrap text-right">{$(f.retenciones)}</td><td className="whitespace-nowrap text-right font-medium">{$(f.neto)}</td>
                  {p.origen === "PDF" && <td className="whitespace-nowrap text-right">{f.contribuciones ? $(f.contribuciones) : "—"}</td>}
                  {p.origen === "PDF" && <td className="whitespace-nowrap text-right">{f.costoEmpleador ? $(f.costoEmpleador) : "—"}</td>}
                  <td className="text-red-700">{f.errores.join(" · ")}{f.avisos.length ? <span className="text-amber-700">{f.errores.length ? " · " : ""}{f.avisos.join(" · ")}</span> : null}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {puede && (
            <form action={confirmar} className="flex flex-wrap items-center gap-3">
              <input type="hidden" name="filas" value={JSON.stringify(p.filas)} />
              <input type="hidden" name="razonSocialId" value={p.razonSocialId ?? ""} />
              <input type="hidden" name="periodo" value={p.periodo ?? ""} />
              <input type="hidden" name="tipo" value={p.tipo} />
              <input type="hidden" name="archivo" value={p.archivo} />
              <input type="hidden" name="cuitEmpresa" value={p.cuitEmpresa ?? ""} />
              {/* FB-485: la liquidación final da de baja a los empleados del archivo */}
              {p.tipo === "FINAL" && <p className="importador-sueldos__baja-aviso">Quedan <b>dados de baja</b> (inactivos): {p.filas.map((f) => f.nombre).join(", ")}.</p>}
              {/* FB-487: en el mensual, el botón abre el popup de desvinculaciones */}
              {p.tipo === "MENSUAL" && p.periodo ? (
                <Desvinculaciones key={`${p.archivo}-${p.periodo}`} etiquetaLf={etiquetaLiquidacion({ periodo: p.periodo, tipo: "FINAL" })} enArchivo={p.filas.length - p.enLf.length} deshabilitado={confirmando}
                  etiquetaBoton={confirmando ? "Importando…" : `Importar ${p.filas.length - p.enLf.length} empleados`}
                  candidatos={[...p.filas.filter((f) => !p.enLf.includes(f.cuil)).map((f) => ({ clave: `c${f.cuil}`, nombre: f.nombre, legajo: f.legajo, cuil: f.cuil, enArchivo: true })), ...p.otrosActivos.map((e) => ({ clave: `e${e.id}`, nombre: e.nombre, legajo: e.legajo ?? "", empleadoId: e.id, enArchivo: false }))].sort((a, b) => a.nombre.localeCompare(b.nombre))}
                  sinVariacionInicial={p.sinVariacion.map((id) => { const f = p.filas.find((x) => x.empleadoId === id); return f ? `c${f.cuil}` : `e${id}`; })} />
              ) : <button className="btn-primario" disabled={confirmando}>{confirmando ? "Importando…" : `Importar ${p.filas.length - p.enLf.length} empleados${p.tipo === "SAC" ? " (SAC)" : p.tipo === "FINAL" ? " (liquidación final)" : ""}`}</button>}
              <span className="text-xs text-gray-500">El área se propone según el gremio (ETA → campo, ACOP → planta, COM y otros → administración, TRA → choferes) y se cambia en la ficha del empleado. Los choferes se pagan como los demás; sus cargas sociales van a los camiones que manejaron en el mes.{p.tipo === "FINAL" ? " En la liquidación final el Plus se carga a mano." : ""}</span>
            </form>
          )}
          {conf?.error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">No se importó nada: {conf.error}</p>}
        </div>
      )}
    </div>
  );
}
