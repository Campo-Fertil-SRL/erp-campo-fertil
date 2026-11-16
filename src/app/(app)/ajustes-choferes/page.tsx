import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { numeroComprobante } from "@/lib/talonarios";
import { IMPUTACIONES_AJUSTE } from "@/lib/choferes/cuentaCorriente";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { SelectAutoGuardar } from "@/components/SelectAutoGuardar";
import { clasificarAjustesAccion } from "../cuenta-corriente-choferes/acciones";

export const metadata = { title: "Ajustes de choferes" };

/**
 * Ajustes de todos los choferes (FB-119), desde el botón «Ajustes» de la cuenta corriente: ahí se aclara a qué va cada
 * uno en el estado de resultados («Va a»), de a uno —se guarda al elegir— o de a muchos (los tildados o todos los de
 * la lista). Filtros por chofer, por clasificación y por fechas.
 */
export default async function AjustesChoferes({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("cuenta_corriente_choferes.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const fl = await prepararFiltros(u.id, "ajustes-choferes", await searchParams, { chofer: ["chofer"], estado: ["estado"], ver: ["ver"], desde: ["desde", "hasta"] });
  const sp = fl.sp;
  const puede = tienePermiso(u, "cuenta_corriente_choferes.crear");
  const ver = sp.ver === "sin" || (sp.ver && IMPUTACIONES_AJUSTE[sp.ver]) ? sp.ver : "todos";
  const choferId = Number(sp.chofer) || null;
  const fechaDe = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
  const desde = fechaDe(sp.desde), hasta = fechaDe(sp.hasta);
  const estado = sp.estado === "PENDIENTE" || sp.estado === "PAGADO" ? sp.estado : null;
  const [ajustes, choferes, sinClasificar] = await Promise.all([
    prisma.ajusteChofer.findMany({
      where: {
        anulado: false, ...(choferId ? { choferId } : {}), ...(ver === "sin" ? { imputacion: null } : ver === "todos" ? {} : { imputacion: ver }),
        ...(estado ? { pagoId: estado === "PAGADO" ? { not: null } : null } : {}),
        ...(desde || hasta ? { fecha: { ...(desde ? { gte: desde } : {}), ...(hasta ? { lte: hasta } : {}) } } : {}),
      },
      include: { chofer: true, pago: true }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: 1000,
    }),
    prisma.chofer.findMany({ where: { ajustes: { some: {} } }, orderBy: [{ apellido: "asc" }, { nombre: "asc" }] }),
    prisma.ajusteChofer.count({ where: { anulado: false, imputacion: null } }),
  ]);
  const qs = new URLSearchParams(Object.entries({ ver: ver === "todos" ? undefined : ver, chofer: choferId ? String(choferId) : undefined, estado: estado ?? undefined, desde: sp.desde, hasta: sp.hasta }).filter((e): e is [string, string] => !!e[1])).toString();
  const volver = `/ajustes-choferes${qs ? `?${qs}` : ""}`;
  const opciones = Object.entries(IMPUTACIONES_AJUSTE).map(([v, t]) => <option key={v} value={v}>{t}</option>);
  return (
    <>
      <Encabezado titulo="Ajustes de choferes" volver="/cuenta-corriente-choferes" subtitulo={sinClasificar ? `${sinClasificar} ajuste(s) sin clasificar: no entran al estado de resultados de camiones hasta que se aclare a qué van` : "Todos los ajustes están clasificados"} />
      {sp.ok && <Aviso tipo={sp.ok.startsWith("Error") ? "error" : "ok"}>{sp.ok}</Aviso>}
      <BarraFiltros pantalla="ajustes-choferes" elegidos={fl.elegidos} porDefecto={fl.porDefecto} className="mb-3"
        extra={<>{qs && <Link href="/ajustes-choferes" className="btn-secundario">Ver todos</Link>}{qs && <span className="text-sm text-gray-600">{ajustes.length} ajuste(s) · neto <b>{pesos(ajustes.reduce((a, j) => a + (j.tipo === "A_FAVOR" ? 1 : -1) * Number(j.importe), 0))}</b></span>}</>}
        filtros={[
          { clave: "desde", etiqueta: "Fecha (desde / hasta)", nodo: <><span className="flex gap-1"><input type="date" name="desde" defaultValue={sp.desde} className="input w-auto"  title="Desde" /><input type="date" name="hasta" defaultValue={sp.hasta} className="input w-auto"  title="Hasta" /></span></> },
          { clave: "chofer", etiqueta: "Chofer", nodo: <><select name="chofer" defaultValue={choferId ? String(choferId) : ""} className="input w-auto"><option value="">Todos</option>{choferes.map((c) => <option key={c.id} value={c.id}>{c.apellido}, {c.nombre}</option>)}</select></> },
          { clave: "estado", etiqueta: "Estado", nodo: <><select name="estado" defaultValue={estado ?? ""} className="input w-auto"><option value="">Todos</option><option value="PENDIENTE">Pendiente de pago</option><option value="PAGADO">Pagado</option></select></> },
          { clave: "ver", etiqueta: "Va a", nodo: <><select name="ver" defaultValue={ver} className="input w-auto"><option value="todos">Todos</option><option value="sin">Sin clasificar</option>{opciones}</select></> },
        ]} />
      {puede && ajustes.length > 0 && (
        <form id="masivo" action={clasificarAjustesAccion} className="tarjeta mb-3 flex flex-wrap items-end gap-2 p-3">
          <input type="hidden" name="volver" value={volver} />
          <label><span className="etiqueta">Clasificar como</span><select name="imputacion" required defaultValue="" className="input w-auto"><option value="" disabled>Elegí…</option>{opciones}</select></label>
          <button className="btn-primario">Aplicar a los tildados</button>
          <button className="btn-secundario" name="todos" value={ajustes.map((a) => a.id).join(",")}>Aplicar a todos los de la lista ({ajustes.length})</button>
        </form>
      )}
      <section className="tarjeta overflow-x-auto">
        {ajustes.length === 0 ? <Vacio>No hay ajustes con ese filtro.</Vacio> : (
          <table className="tabla">
            <thead><tr>{puede && <th></th>}<th>N°</th><th>Fecha</th><th>Chofer</th><th>Tipo</th><th>Concepto</th><th className="text-right">Importe</th><th>Situación</th><th>Va a (resultado)</th></tr></thead>
            <tbody>
              {ajustes.map((j) => (
                <tr key={j.id}>
                  {puede && <td><input type="checkbox" name="id" value={j.id} form="masivo" className="h-4 w-4 accent-marca-600" aria-label={`Tildar ${numeroComprobante("AJUSTE_CHOFER", j.numero)}`} /></td>}
                  <td className="whitespace-nowrap"><Link className="text-marca-700 hover:underline" href={`/cuenta-corriente-choferes?chofer=${j.choferId}&ver=j${j.id}`}>{numeroComprobante("AJUSTE_CHOFER", j.numero)}</Link></td>
                  <td className="whitespace-nowrap">{fecha(j.fecha)}</td>
                  <td><Link className="text-marca-700 hover:underline" href={`/cuenta-corriente-choferes?chofer=${j.choferId}`}>{j.chofer.apellido}, {j.chofer.nombre}</Link></td>
                  <td>{j.tipo === "A_FAVOR" ? "A favor" : "En contra"}</td>
                  <td>{j.concepto}</td>
                  <td className="whitespace-nowrap text-right">{j.tipo === "A_FAVOR" ? "" : "− "}{pesos(j.importe)}</td>
                  <td>{j.pago ? <Link className="text-marca-700 hover:underline" href={`/pagos-choferes/${j.pago.id}`}>En {numeroComprobante("PAGO_CHOFER", j.pago.numero)}</Link> : <Insignia color="amber">Pendiente de pago</Insignia>}</td>
                  <td>{puede ? (
                    <form action={clasificarAjustesAccion}>
                      <input type="hidden" name="volver" value={volver} /><input type="hidden" name="id" value={j.id} />
                      <SelectAutoGuardar key={j.imputacion ?? ""} name="imputacion" defaultValue={j.imputacion ?? ""} className={`input !py-1 w-52 text-xs ${j.imputacion ? "" : "!border-amber-400 !bg-amber-50"}`} aria-label="Va a"><option value="" disabled>Sin clasificar</option>{opciones}</SelectAutoGuardar>
                    </form>
                  ) : j.imputacion ? IMPUTACIONES_AJUSTE[j.imputacion] : <Insignia color="amber">Sin clasificar</Insignia>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
