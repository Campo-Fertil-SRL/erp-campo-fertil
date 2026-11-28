import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado, Kpi, Vacio } from "@/components/ui";
import { fecha, num } from "@/lib/formato";
import { movidosSinDestino } from "@/lib/agro/stockHacienda";
import { CATEGORIAS_HACIENDA, CON_CATEGORIA, ayerAr, camposGanaderosEn, camposSinParte, diaUtc, historialPartes, hoyAr, textoDetalle, type Detalle } from "@/lib/agro/partesHacienda";

export const metadata = { title: "Ganadería · Partes diarios de hacienda" };
const dIso = (s: string | undefined) => (/^\d{4}-\d{2}-\d{2}$/.test(s ?? "") ? s! : null);

/** FB-239: los partes que mandan los encargados de campo (nacidos, muertos, enfermos, faltantes), y quién no mandó. */
export default async function PartesHacienda({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("partes_hacienda.ver");
  const cargaTraslado = tienePermiso(u, "ganaderia.editar"); // FB-298
  const sinDestino = await movidosSinDestino(); // FB-300
  const sp = await searchParams;
  const hoy = hoyAr(), ayer = ayerAr();
  const hasta = dIso(sp.hasta) ?? hoy;
  const desde = dIso(sp.desde) ?? new Date(diaUtc(hoy).getTime() - 13 * 86400000).toISOString().slice(0, 10);
  const campoId = sp.campo && /^\d+$/.test(sp.campo) ? Number(sp.campo) : undefined;
  const [todos, campos, faltanHoy, faltanAyer] = await Promise.all([
    prisma.parteHacienda.findMany({ where: { fecha: { gte: diaUtc(desde), lte: diaUtc(hasta) }, ...(campoId ? { campoId } : {}) }, include: { campo: { select: { nombre: true } } }, orderBy: [{ fecha: "desc" }, { campo: { nombre: "asc" } }] }),
    camposGanaderosEn(desde, hasta), // FB-242: solo los campos con ganado en el período
    camposSinParte(hoy), camposSinParte(ayer),
  ]);
  // FB-242: solo los partes de los campos con ganado en el período
  const ganaderos = new Set(campos.map((c) => c.id));
  const partes = todos.filter((p) => ganaderos.has(p.campoId));
  const historial = await historialPartes(partes.map((p) => p.id)); // FB-246: correcciones de cada parte
  const hora = (f: Date) => f.toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const usuarios = new Map((await prisma.usuario.findMany({ where: { id: { in: [...new Set(partes.map((p) => p.usuarioId).filter((x): x is number => !!x))] } }, select: { id: true, nombre: true } })).map((x) => [x.id, x.nombre]));
  // FB-242: informe por campo (solo los que tienen ganado), con el detalle por categoría sumado en el período
  const dias = Math.round((diaUtc(hasta).getTime() - diaUtc(desde).getTime()) / 86400000) + 1;
  const porCampo = campos.filter((c) => !campoId || c.id === campoId).map((c) => {
    const ps = partes.filter((p) => p.campoId === c.id);
    const det: Detalle = {};
    for (const p of ps) for (const k of CON_CATEGORIA) for (const cat of CATEGORIAS_HACIENDA) { const v = (p.detalle as Detalle | null)?.[k]?.[cat]; if (v) (det[k] ??= {})[cat] = ((det[k] ??= {})[cat] ?? 0) + v; }
    const s = (k: "nacidos" | "muertos" | "enfermos" | "faltantes" | "vacunados" | "movidos") => ps.reduce((a, p) => a + p[k], 0);
    return { c, partes: ps.length, ultimo: ps[0]?.fecha ?? null, nacidos: s("nacidos"), muertos: s("muertos"), enfermos: s("enfermos"), faltantes: s("faltantes"), vacunados: s("vacunados"), movidos: s("movidos"), det };
  });
  const suma = (k: "nacidos" | "muertos" | "enfermos" | "faltantes" | "vacunados" | "movidos") => partes.reduce((a, p) => a + p[k], 0);
  const conFaltan = suma("faltantes") > 0; // FB-248: «Faltan» ya no se pregunta; solo se ve si hay partes viejos con faltantes
  return (
    <>
      <Encabezado titulo="Ganadería · Partes diarios de hacienda" subtitulo="Lo que mandan los encargados de campo desde el celular: animales cuántos hay, nacidos, muertos, enfermos, vacunados y movidos entre campos de cada día (por categoría)" volver="/ganaderia" />
      {campos.length > 0 && !campos.some((c) => c.encargado) && <div className="tarjeta mb-4 p-4 text-sm">Todavía no hay campos con encargado. Creá el usuario con el rol <b>Encargado de campo</b> (Configuración → Usuarios) y elegilo en la ficha del campo, en «Encargado de campo».</div>}
      {(faltanAyer.length > 0 || faltanHoy.length > 0) && (
        <div className="tarjeta mb-4 border-amber-300 bg-amber-50 p-3 text-sm">
          {faltanAyer.length > 0 && <p>⚠️ <b>Ayer no mandaron:</b> {faltanAyer.map((c) => `${c.nombre} (${c.encargado?.nombre ?? "—"})`).join(" · ")}</p>}
          {faltanHoy.length > 0 && <p className="text-gray-700">Hoy todavía no mandaron: {faltanHoy.map((c) => c.nombre).join(" · ")}</p>}
        </div>
      )}
      <form className="tarjeta mb-4 flex flex-wrap items-end gap-2 p-3">
        <label className="flex flex-col"><span className="text-xs text-gray-500">Desde</span><input type="date" name="desde" defaultValue={desde} className="input w-auto" /></label>
        <label className="flex flex-col"><span className="text-xs text-gray-500">Hasta</span><input type="date" name="hasta" defaultValue={hasta} className="input w-auto" /></label>
        <label className="flex flex-col"><span className="text-xs text-gray-500">Campo</span><select name="campo" defaultValue={sp.campo ?? ""} className="input w-auto"><option value="">Todos</option>{campos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <button className="btn-secundario">Filtrar</button>
      </form>
      <h2 className="mb-2 font-semibold">Por campo</h2>
      <div className="tarjeta mb-6 overflow-x-auto p-0">
        {porCampo.length === 0 ? <div className="p-4"><Vacio>No hay campos con ganado en esas fechas (se cargan en Ganadería → Lotes con ganadería).</Vacio></div> : (
          <table className="tabla text-sm">
            <thead><tr><th>Campo</th><th>Encargado</th><th className="text-right">Partes</th><th>Último parte</th><th className="text-right">Nacidos</th><th className="text-right">Muertos</th><th className="text-right">Enfermos</th>{conFaltan && <th className="text-right">Faltan</th>}<th className="text-right">Vacunados</th><th className="text-right">Movidos</th></tr></thead>
            <tbody>{porCampo.map((x) => {
              const n = (v: number, k?: (typeof CON_CATEGORIA)[number], rojo = false) => <td className={`text-right tabular-nums ${v ? (rojo ? "font-semibold text-red-700" : "font-semibold") : "text-gray-400"}`}>{v}{k && v > 0 && <span className="block whitespace-nowrap text-xs font-normal text-gray-600">{textoDetalle(x.det, k)}</span>}</td>;
              return (
                <tr key={x.c.id}>
                  <td><Link className="font-medium text-marca-700 hover:underline" href={`/ganaderia/partes?campo=${x.c.id}&desde=${desde}&hasta=${hasta}`}>{x.c.nombre}</Link></td>
                  <td className="text-xs">{x.c.encargado?.nombre ?? <span className="text-amber-700">sin encargado</span>}</td>
                  <td className={`text-right ${x.partes < dias ? "text-amber-700" : ""}`}>{x.partes} de {dias} días</td>
                  <td className="whitespace-nowrap">{x.ultimo ? fecha(x.ultimo) : "—"}</td>
                  {n(x.nacidos, "nacidos")}{n(x.muertos, "muertos", true)}{n(x.enfermos, "enfermos", true)}{conFaltan && n(x.faltantes, "faltantes", true)}{n(x.vacunados, "vacunados")}{n(x.movidos, "movidos")}
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </div>
      <h2 className="mb-2 font-semibold">Día por día</h2>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-6">
        <Kpi titulo="Nacidos" valor={num(suma("nacidos"))} />
        <Kpi titulo="Muertos" valor={num(suma("muertos"))} />
        <Kpi titulo="Enfermos (suma de los partes)" valor={num(suma("enfermos"))} />
        {conFaltan && <Kpi titulo="Faltantes (suma de los partes)" valor={num(suma("faltantes"))} />}
        <Kpi titulo="Vacunados" valor={num(suma("vacunados"))} />
        <Kpi titulo="Movidos entre campos" valor={num(suma("movidos"))} />
      </div>
      <div className="tarjeta overflow-x-auto p-0">
        {partes.length === 0 ? <div className="p-4"><Vacio>No hay partes en esas fechas.</Vacio></div> : (
          <table className="tabla text-sm">
            <thead><tr><th>Fecha</th><th>Campo</th><th className="text-right">Nacidos</th><th className="text-right">Muertos</th><th className="text-right">Enfermos</th>{conFaltan && <th className="text-right">Faltan</th>}<th className="text-right">Vacunados</th><th className="text-right">Movidos</th><th>Otra cosa</th><th>Mandó</th><th>Cambios</th></tr></thead>
            <tbody>{partes.map((p) => {
              const bien = !p.nacidos && !p.muertos && !p.enfermos && !p.faltantes && !p.vacunados && !p.movidos;
              // FB-240: con el detalle por categoría debajo (ej. «2 vaca · 1 ternero»)
              const c = (v: number, rojo = false, k?: "nacidos" | "muertos" | "enfermos" | "faltantes" | "vacunados" | "movidos") => <td className={`text-right tabular-nums ${v ? (rojo ? "font-semibold text-red-700" : "font-semibold") : "text-gray-400"}`}>{v || "0"}{k && v > 0 && <span className="block whitespace-nowrap text-xs font-normal text-gray-600">{textoDetalle(p.detalle, k)}</span>}</td>;
              return (
                <tr key={p.id}>
                  <td className="whitespace-nowrap">{fecha(p.fecha)}</td>
                  <td><Link className="text-marca-700 hover:underline" href={`/ganaderia/partes?campo=${p.campoId}&desde=${desde}&hasta=${hasta}`}>{p.campo.nombre}</Link></td>
                  {c(p.nacidos, false, "nacidos")}{c(p.muertos, true, "muertos")}{c(p.enfermos, true, "enfermos")}{conFaltan && c(p.faltantes, true, "faltantes")}{c(p.vacunados, false, "vacunados")}{p.movidos > 0 ? <td className="text-right tabular-nums font-semibold">{p.movidos}<span className="block whitespace-nowrap text-xs font-normal text-gray-600">{textoDetalle(p.detalle, "movidos")}</span>{(() => { const pend = sinDestino.find((d) => d.campoId === p.campoId && d.fecha === p.fecha.toISOString().slice(0, 10)); return pend ? (cargaTraslado ? <Link className="block whitespace-nowrap text-xs font-normal text-orange-700 underline" href={`/ganaderia/stock?campo=${p.campoId}&tipo=TRASLADO&fecha=${pend.fecha}&deParte=1#cargar`}>Falta indicar a dónde fueron {pend.total}</Link> : <span className="block text-xs font-normal text-orange-700">Falta indicar a dónde fueron {pend.total}</span>) : <span className="block text-xs font-normal text-green-700">✓ destino indicado</span>; })()}</td> : c(0)}
                  {/* FB-298: el encargado solo dice cuántos movió; a qué campo(s) fueron lo carga la oficina como traslado */}
                  <td className="text-xs">{bien && !p.observaciones ? <span className="text-green-700">👍 Todo bien</span> : p.observaciones ?? ""}</td>
                  <td className="text-xs text-gray-600">{(p.usuarioId && usuarios.get(p.usuarioId)) ?? "—"}<span className="block text-gray-500">{hora(p.creadoEn)}</span></td>
                  <td className="text-xs">{(() => {
                    const h = historial.get(p.id);
                    if (!h?.length) return <span className="text-gray-400">—</span>;
                    return (
                      <details>
                        <summary className="cursor-pointer whitespace-nowrap font-medium text-amber-700">✏️ Corregido {h.length === 1 ? "1 vez" : `${h.length} veces`}</summary>
                        <ul className="mt-1 space-y-1">
                          {h.map((c, i) => (
                            <li key={i} className="rounded bg-amber-50 p-1.5">
                              <span className="font-medium">{hora(c.fecha)} · {c.usuario}</span>
                              <ul className="ml-3 list-disc">{c.cambios.map((x, j) => <li key={j}>{x}</li>)}</ul>
                            </li>
                          ))}
                        </ul>
                      </details>
                    );
                  })()}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </div>
    </>
  );
}
