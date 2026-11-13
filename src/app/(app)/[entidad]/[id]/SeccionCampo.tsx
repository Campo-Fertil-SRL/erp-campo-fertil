import Link from "next/link";
import { Decimal } from "decimal.js";
import { prisma } from "@/lib/db";
import { tienePermiso } from "@/lib/auth-core";
import { fecha, num } from "@/lib/formato";
import { rendimiento } from "@/lib/agro/calculos";
import { FormRapido } from "@/components/FormRapido";
import { Insignia } from "@/components/ui";
import { agregarCultivoAccion, agregarGanadoAccion, agregarLoteAccion, cambiarFechasCultivoAccion, registrarCosechaAccion, terminarGanadoAccion } from "../../campos/acciones";
import { intervaloSiembra, ocupacionEn, type Intervalo } from "@/lib/agro/ocupacion";

const ESTADO: Record<string, [string, string]> = { PLANIFICADA: ["Planificada", "gray"], SEMBRADA: ["Sembrada", "green"], COSECHADA: ["Cosechada", "amber"], CERRADA: ["Cerrada", "gray"] };

/** Lotes del campo con sus cultivos (varios por lote) y lo cosechado, por ciclo. Altas rápidas en la misma pantalla.
 *  Desde FB-182 se ve en su propia pantalla (/campos/cultivos/:id), con las fechas de cada cultivo editables. */
export async function SeccionCampo({ campoId, ciclo: cicloPedido, permisos }: { campoId: number; ciclo?: string; permisos: string[] }) {
  const u = { permisos };
  const [campo, lotes, campanias, cultivos] = await Promise.all([
    prisma.campo.findUniqueOrThrow({ where: { id: campoId } }),
    prisma.lote.findMany({
      where: { campoId },
      orderBy: { nombre: "asc" },
      include: {
        siembras: { where: { activo: true }, include: { campania: true, cultivo: true, cosechas: { where: { activo: true }, orderBy: { fecha: "asc" } } }, orderBy: [{ fechaSiembra: "asc" }, { cultivoId: "asc" }] },
        usosGanaderos: { where: { activo: true }, orderBy: { desde: "asc" } },
      },
    }),
    prisma.campania.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, include: { cultivo: true } }),
    prisma.cultivo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
  ]);
  const cicloDe = (c: { ciclo: string | null; nombre: string }) => c.ciclo ?? c.nombre;
  const ciclos = [...new Set(campanias.map(cicloDe))].sort().reverse();
  const enCurso = campanias.find((c) => c.estado === "EN_CURSO");
  const ciclo = cicloPedido && ciclos.includes(cicloPedido) ? cicloPedido : enCurso ? cicloDe(enCurso) : ciclos[0];
  const campaniasCiclo = campanias.filter((c) => cicloDe(c) === ciclo);

  const activos = lotes.filter((l) => l.activo);
  const sumaLotes = activos.reduce((a, l) => a + Number(l.superficie ?? 0), 0);
  // Uso de cada lote por período (FB-019): cultivos y ganado con fechas; la ocupación se muestra a hoy
  const hoyD = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const intervalos = new Map<number, Intervalo[]>(lotes.map((l) => [l.id, [
    ...l.siembras.map((s) => ({ ha: Number(s.superficieSembrada), ...intervaloSiembra(s), etiqueta: s.cultivo.nombre })),
    ...l.usosGanaderos.map((u) => ({ ha: Number(u.hectareas), ini: u.desde, fin: u.hasta, etiqueta: "Ganado" })),
  ]]));
  const hoyLote = (l: (typeof lotes)[number]) => ocupacionEn(intervalos.get(l.id)!, l.superficie === null ? null : Number(l.superficie), hoyD);
  const sumaGanado = activos.reduce((a, l) => a + hoyLote(l).ganado, 0);
  const excede = campo.superficieTotal !== null && sumaLotes > Number(campo.superficieTotal);
  const puedeLote = tienePermiso(u, "lotes.crear");
  const puedeSiembra = tienePermiso(u, "siembras.crear");
  const puedeCosecha = tienePermiso(u, "cosechas.crear");
  const puedeEditarLote = tienePermiso(u, "lotes.editar");
  const puedeGanado = tienePermiso(u, "ganaderia.editar"); // la ganadería la lleva otra gente (FB-078)
  const puedeFechas = tienePermiso(u, "siembras.editar");
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  const hoy = new Date().toISOString().slice(0, 10);

  return (
    <section className="tarjeta mb-5 p-4 md:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Lotes y cultivos ({activos.length} lotes · {num(sumaLotes)} ha{sumaGanado ? ` · hoy ${num(sumaGanado)} ha con ganado` : ""})</h2>
        {ciclos.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 text-sm">
            <span className="text-gray-500">Ciclo:</span>
            {ciclos.map((c) => (
              <Link key={c} href={`/campos/cultivos/${campoId}?ciclo=${encodeURIComponent(c)}`} className={`rounded-full px-2.5 py-0.5 ${c === ciclo ? "bg-marca-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-marca-50"}`}>{c}</Link>
            ))}
          </div>
        )}
      </div>
      {excede && <p className="mb-2 text-sm text-orange-700">⚠ La suma de los lotes ({num(sumaLotes)} ha) supera la superficie total del campo ({num(campo.superficieTotal)} ha).</p>}
      {!ciclos.length && <p className="mb-3 text-sm text-gray-500">Para cargar cultivos en los lotes primero creá una campaña (Agricultura → Campañas).</p>}

      {puedeLote && (
        <div className="mb-4 rounded-md border border-dashed border-marca-300 p-3">
          <p className="mb-2 text-sm font-medium text-marca-800">+ Agregar lote</p>
          <FormRapido accion={agregarLoteAccion.bind(null, campoId)} boton="Agregar lote" campos={[
            { nombre: "nombre", etiqueta: "Nombre / número", requerido: true, ancho: "w-36" },
            { nombre: "superficie", etiqueta: "Superficie (ha)", tipo: "numero", ancho: "w-32" },
            { nombre: "superficieProductiva", etiqueta: "Productivas (ha)", tipo: "numero", ancho: "w-32" },
            { nombre: "haGanaderas", etiqueta: "Con ganado (ha)", tipo: "numero", ancho: "w-32" },
          ]} />
        </div>
      )}
      {lotes.length === 0 && <p className="text-sm text-gray-500">Todavía no hay lotes cargados.</p>}
      <div className="space-y-4">
        {lotes.map((l) => {
          const siembras = l.siembras.filter((s) => cicloDe(s.campania) === ciclo);
          const ocupadas = siembras.reduce((a, s) => a + Number(s.superficieSembrada), 0);
          const hoyL = hoyLote(l);
          const ganado = hoyL.ganado;
          const libres = hoyL.libres;
          return (
            <div key={l.id} className={`rounded-lg border border-gray-200 ${l.activo ? "" : "opacity-60"}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 bg-marca-50/70 px-3 py-2">
                <div>
                  <Link className="font-semibold text-marca-800 hover:underline" href={`/lotes/${l.id}`}>Lote {l.nombre}</Link>
                  <span className="ml-2 text-sm text-gray-600">{l.superficie === null ? "superficie sin cargar" : `${num(l.superficie)} ha`}{l.superficieProductiva ? ` (${num(l.superficieProductiva)} productivas)` : ""}</span>
                  {ganado > 0 && <span className="ml-2"><Insignia color="amber">{num(ganado)} ha con ganado hoy</Insignia></span>}
                  {l.revisar && <span className="ml-2"><Insignia color="orange">Completar datos</Insignia></span>}
                  {!l.activo && <span className="ml-2"><Insignia>Inactivo</Insignia></span>}
                </div>
                <span className={`text-xs ${libres !== null && libres < 0 ? "text-red-700" : "text-gray-600"}`}>Hoy: {num(hoyL.cultivos)} ha con cultivos{ganado ? ` · ${num(ganado)} ha con ganado` : ""}{libres !== null ? ` · ${num(libres)} ha libres` : ""}{ciclo ? ` · en ${ciclo}: ${num(ocupadas)} ha sembradas` : ""}</span>
              </div>
              <div className="overflow-x-auto p-3">
                {siembras.length === 0 ? <p className="text-sm text-gray-500">Sin cultivos en {ciclo ?? "este ciclo"}.</p> : (
                  <table className="tabla">
                    <thead><tr><th>Cultivo</th><th>Campaña</th><th className="text-right">Ha</th><th>Ocupa el lote</th><th>Estado</th><th className="text-right">Cosechado (t)</th><th className="text-right">Rinde (kg/ha)</th><th>Cosechas</th></tr></thead>
                    <tbody>
                      {siembras.map((s) => {
                        const tn = s.cosechas.reduce((a, c) => a.add(c.toneladas.toString()), new Decimal(0));
                        const r = rendimiento(tn.toString(), (s.hectareasCosechadas ?? s.superficieSembrada).toString());
                        const [txt, color] = ESTADO[s.estado] ?? [s.estado, "gray"];
                        return (
                          <tr key={s.id}>
                            <td className="font-medium"><Link className="text-marca-700 hover:underline" href={`/siembras/${s.id}`}>{s.cultivo.nombre}</Link></td>
                            <td>{s.campania.nombre}</td>
                            <td className="text-right">{num(s.superficieSembrada)}</td>
                            <td className="whitespace-nowrap text-xs">
                              {/* FB-188: se muestran las fechas cargadas; sin fecha queda vacío (el control de ocupación del lote usa la campaña) */}
                              {s.fechaSiembra || s.fechaFin ? `${s.fechaSiembra ? fecha(s.fechaSiembra) : "sin fecha"} → ${s.fechaFin ? fecha(s.fechaFin) : "sin fecha"}` : <span className="text-gray-500">Sin fecha</span>}
                              {/* FB-182: inicio (siembra) y fin (libera el lote) editables desde acá */}
                              {puedeFechas && (
                                <details className="mt-1">
                                  <summary className="cursor-pointer text-marca-700">Cambiar fechas</summary>
                                  <div className="mt-1">
                                    <FormRapido accion={cambiarFechasCultivoAccion.bind(null, campoId, s.id)} boton="Guardar" campos={[
                                      { nombre: "fechaSiembra", etiqueta: "Siembra (inicio)", tipo: "fecha", valor: iso(s.fechaSiembra), ancho: "w-40" },
                                      { nombre: "fechaFin", etiqueta: "Libera el lote (fin)", tipo: "fecha", valor: iso(s.fechaFin), ancho: "w-40" },
                                    ]} />
                                    <p className="text-[11px] text-gray-500">Se pueden dejar vacías (sin fecha): borrá la fecha y guardá.</p>
                                  </div>
                                </details>
                              )}
                            </td>
                            <td><Insignia color={color}>{txt}</Insignia></td>
                            <td className="text-right">{tn.isZero() ? "—" : num(tn.toString())}</td>
                            <td className="text-right">{r.kgHa && !tn.isZero() ? num(r.kgHa.toString()) : "—"}</td>
                            <td className="text-xs text-gray-600">{s.cosechas.map((c) => `${fecha(c.fecha)}: ${num(c.toneladas)} t`).join(" · ") || "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                {l.usosGanaderos.length > 0 && (
                  <div className="mt-3 rounded-md bg-amber-50/70 p-2 text-sm">
                    <p className="mb-1 font-medium text-amber-900">Ganado</p>
                    {l.usosGanaderos.map((u) => (
                      <div key={u.id} className="flex flex-wrap items-end gap-3 border-t border-amber-100 py-1.5 first:border-0">
                        <span className="min-w-56">{num(u.hectareas)} ha · desde {fecha(u.desde)} · {u.hasta ? `libera el lote el ${fecha(u.hasta)}` : "sigue (sin fecha de fin)"}{u.observaciones ? <span className="block text-xs text-gray-500">{u.observaciones}</span> : null}</span>
                        {puedeGanado && <FormRapido accion={terminarGanadoAccion.bind(null, campoId, u.id)} boton={u.hasta ? "Cambiar fecha" : "Terminar"} campos={[{ nombre: "hasta", etiqueta: "Libera el lote el", tipo: "fecha", requerido: true, valor: u.hasta ? u.hasta.toISOString().slice(0, 10) : "", ancho: "w-40" }]} />}
                        {puedeGanado && <FormRapido accion={terminarGanadoAccion.bind(null, campoId, u.id)} ocultos={{ anular: "SI" }} boton="Anular" confirmar="¿Anular este período de ganado? (usalo solo si se cargó por error)" campos={[]} />}
                      </div>
                    ))}
                  </div>
                )}
                {l.activo && puedeGanado && (
                  <details className="mt-3 rounded-md bg-gray-50 p-2">
                    <summary className="cursor-pointer text-sm font-medium text-marca-700">+ Cargar ganado en este lote</summary>
                    <div className="mt-2">
                      <FormRapido accion={agregarGanadoAccion.bind(null, campoId)} ocultos={{ loteId: String(l.id) }} boton="Cargar" campos={[
                        { nombre: "hectareas", etiqueta: "Hectáreas", tipo: "numero", requerido: true, valor: libres !== null && libres > 0 ? String(libres) : "", ancho: "w-24" },
                        { nombre: "desde", etiqueta: "Desde", tipo: "fecha", requerido: true, valor: hoy, ancho: "w-40" },
                        { nombre: "hasta", etiqueta: "Libera el lote el (opcional)", tipo: "fecha", ancho: "w-44" },
                        { nombre: "observaciones", etiqueta: "Observaciones", ancho: "w-48" },
                      ]} />
                      <p className="mt-1 text-xs text-gray-500">Si ya sabés cuándo sale el ganado, cargá la fecha: desde ese día se puede sembrar en el lote.</p>
                    </div>
                  </details>
                )}
                {l.activo && (puedeSiembra || puedeCosecha) && ciclo && (
                  <div className="mt-3 grid gap-3 lg:grid-cols-2">
                    {puedeSiembra && (
                      <details className="rounded-md bg-gray-50 p-2">
                        <summary className="cursor-pointer text-sm font-medium text-marca-700">+ Agregar cultivo a este lote</summary>
                        <div className="mt-2">
                          <FormRapido accion={agregarCultivoAccion.bind(null, campoId)} ocultos={{ loteId: String(l.id) }} boton="Agregar" campos={[
                            { nombre: "campaniaId", etiqueta: "Campaña", tipo: "opcion", requerido: true, opciones: campaniasCiclo.map((c) => ({ valor: String(c.id), etiqueta: c.nombre })), ancho: "w-44" },
                            { nombre: "cultivoId", etiqueta: "Cultivo", tipo: "opcion", opciones: cultivos.map((c) => ({ valor: String(c.id), etiqueta: c.nombre })), ancho: "w-36" },
                            { nombre: "superficieSembrada", etiqueta: "Hectáreas", tipo: "numero", requerido: true, valor: libres !== null && libres > 0 ? String(libres) : "", ancho: "w-24" },
                            { nombre: "fechaSiembra", etiqueta: "Fecha de siembra", tipo: "fecha", ancho: "w-40" },
                            { nombre: "fechaFin", etiqueta: "Libera el lote el (estimado)", tipo: "fecha", ancho: "w-44" },
                          ]} />
                          <p className="mt-1 text-xs text-gray-500">En una campaña por producto (ej. “Soja {ciclo}”) el cultivo se toma de la campaña.</p>
                        </div>
                      </details>
                    )}
                    {puedeCosecha && siembras.length > 0 && (
                      <details className="rounded-md bg-gray-50 p-2">
                        <summary className="cursor-pointer text-sm font-medium text-marca-700">+ Registrar lo cosechado</summary>
                        <div className="mt-2">
                          <FormRapido accion={registrarCosechaAccion.bind(null, campoId)} boton="Registrar" campos={[
                            { nombre: "siembraId", etiqueta: "Cultivo", tipo: "opcion", requerido: true, opciones: siembras.map((s) => ({ valor: String(s.id), etiqueta: `${s.cultivo.nombre} (${num(s.superficieSembrada)} ha)` })), valor: siembras.length === 1 ? String(siembras[0].id) : "", ancho: "w-44" },
                            { nombre: "fecha", etiqueta: "Fecha", tipo: "fecha", requerido: true, valor: hoy, ancho: "w-40" },
                            { nombre: "toneladas", etiqueta: "Toneladas", tipo: "numero", requerido: true, ancho: "w-24" },
                            { nombre: "precioTn", etiqueta: "Precio $/t", tipo: "numero", ancho: "w-28" },
                            { nombre: "destino", etiqueta: "Destino", tipo: "texto", ancho: "w-40" },
                            { nombre: "terminada", etiqueta: "¿Terminó la cosecha?", tipo: "opcion", opciones: [{ valor: "SI", etiqueta: "Sí: libera el lote" }], ancho: "w-44" },
                          ]} />
                        </div>
                      </details>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
