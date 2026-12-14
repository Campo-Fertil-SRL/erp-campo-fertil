import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado } from "@/components/ui";
import { fecha, num } from "@/lib/formato";
import { SERVICIOS } from "@/lib/planta/calculos";
import { completarServiciosCompradorAccion, guardarPrecioAccion, guardarPrecioCompradorAccion } from "../acciones";
import { CALCULOS_SERVICIO, CONCEPTOS_GASTO_COMPRADOR, nombreConceptoGasto } from "@/lib/planta/serviciosCalculo";

export const metadata = { title: "Planta · Precios de servicios" };

/** Precios de servicios de planta (FB-160/FB-173): generales y de Campo Fértil, en U$D por tonelada (secado: por
 *  punto), cada uno desde una fecha. Cada ingreso toma el vigente a su fecha. El de cada tercero se ajusta al facturar. */
export default async function PreciosPlanta({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; comprador?: string }> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const sp = await searchParams;
  const puede = tienePermiso(u, "planta.configurar");
  const cf = await prisma.cliente.findFirst({ where: { interno: true, activo: true }, orderBy: { id: "asc" }, select: { id: true, razonSocial: true } });
  const [precios, usuarios] = await Promise.all([
    prisma.precioServicioPlanta.findMany({ where: { OR: [{ clienteId: null }, ...(cf ? [{ clienteId: cf.id }] : [])] }, orderBy: [{ servicio: "asc" }, { desde: "desc" }] }),
    prisma.usuario.findMany({ select: { id: true, nombre: true } }),
  ]);
  const hoy = new Date();
  const hoyIso = hoy.toISOString().slice(0, 10);
  const vigente = (s: string, c: number | null) => precios.filter((p) => p.servicio === s && p.clienteId === c && p.desde <= hoy).sort((a, b) => b.desde.getTime() - a.desde.getTime())[0];
  const filas: [string, number | null][] = [["General (terceros)", null], ...(cf ? [[`${cf.razonSocial} (propio)`, cf.id] as [string, number]] : [])];
  const nombreServicio = (k: string) => SERVICIOS.find(([x]) => x === k)?.[1] ?? k;
  const desdeTxt = (d: Date) => (d.getUTCFullYear() <= 2000 ? "siempre" : fecha(d));
  // FB-424: servicios que cobran los compradores por cada CTG (lista por comprador)
  const [compradores, cereales, conLista] = await Promise.all([
    prisma.cliente.findMany({ where: { activo: true, interno: false }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.productoCarga.findMany({ where: { activo: true, esCereal: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true, humedadBase: true } }),
    prisma.precioServicioComprador.groupBy({ by: ["compradorId"], where: { activo: true }, _count: true }),
  ]);
  const compId = Number(sp.comprador) || conLista[0]?.compradorId || null;
  const lista = compId ? await prisma.precioServicioComprador.findMany({ where: { compradorId: compId, activo: true }, orderBy: [{ productoId: "asc" }, { id: "asc" }] }) : [];
  const orden = (k: string) => CONCEPTOS_GASTO_COMPRADOR.findIndex(([c]) => c === k);
  lista.sort((a, b) => orden(a.concepto) - orden(b.concepto) || (a.productoId ?? 0) - (b.productoId ?? 0));
  const sinServicios = compId ? await prisma.egresoPlanta.count({ where: { compradorId: compId, anulado: false, servicios: { none: {} } } }) : 0;
  return (
    <>
      <Encabezado titulo="Planta · Precios de servicios" subtitulo="U$D por tonelada (kg sin merma ÷ 1000); el secado, por tonelada y por punto de humedad. Cada precio rige desde una fecha: cada ingreso toma el vigente a su fecha. Para un tercero se propone el general y su precio se ajusta al facturar, en Servicios a productores." volver="/planta" />
      {sp.ok && <Aviso>{sp.ok === "1" ? "Precio guardado. Rige para los ingresos desde esa fecha; los ya guardados conservan el suyo." : sp.ok}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <div className="tarjeta mb-5 overflow-x-auto p-4">
        <h2 className="mb-2 text-lg font-semibold">Vigentes hoy</h2>
        <table className="tabla">
          <thead><tr><th>Para</th>{SERVICIOS.map(([k, t]) => <th key={k} className="text-right">{t}</th>)}</tr></thead>
          <tbody>
            {filas.map(([n, c]) => (
              <tr key={n}><td className="font-medium">{n}</td>{SERVICIOS.map(([k]) => { const v = vigente(k, c); return <td key={k} className="text-right">{v ? <>U$D {num(v.precioUsd.toString())}<span className="block text-xs text-gray-600">desde {desdeTxt(v.desde)}</span></> : <span className="text-gray-500">{c ? "usa el general" : "—"}</span>}</td>; })}</tr>
            ))}
          </tbody>
        </table>
        {!cf && <p className="mt-2 text-xs text-gray-600">Para cargar el precio de Campo Fértil, marcá su cliente como «de la propia empresa» (interno).</p>}
        {puede && (
          <form action={guardarPrecioAccion} className="mt-4 flex flex-wrap items-end gap-2 rounded-md border border-dashed border-marca-300 p-3">
            <span className="w-full text-sm font-medium">Nuevo precio (o corrección de uno del historial con la misma fecha)</span>
            <label><span className="etiqueta">Servicio</span><select name="servicio" className="input w-auto">{SERVICIOS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
            <label><span className="etiqueta">Para</span><select name="clienteId" className="input w-auto"><option value="">General (terceros)</option>{cf && <option value={cf.id}>{cf.razonSocial} (propio)</option>}</select></label>
            <label><span className="etiqueta">Rige desde</span><input type="date" name="desde" defaultValue={hoyIso} required className="input w-auto" /></label>
            <label><span className="etiqueta">U$D por tonelada</span><input name="precio" className="input w-32 text-right" inputMode="decimal" placeholder="vacío = borrar" /></label>
            <button className="btn-primario">Guardar</button>
          </form>
        )}
      </div>
      {/* FB-424: lista de precios de los servicios que cobra cada comprador por CTG */}
      <div id="comprador" className="tarjeta mb-5 scroll-mt-20 overflow-x-auto p-4">
        <h2 className="mb-1 text-lg font-semibold">Servicios que cobran los compradores (por CTG)</h2>
        <p className="mb-2 text-sm text-gray-600">Lo que cobra la planta de destino por cada CTG (comisión, flete largo, laboratorio, paritaria, secada, punto excedente…). Al cargar un egreso con ese comprador, se calculan solos con los kg y la humedad de descarga y la humedad base del cereal ({cereales.filter((c) => c.humedadBase !== null).map((c) => `${c.nombre} ${num(c.humedadBase!.toString())} %`).join(", ") || "sin cargar"}).</p>
        <form className="mb-3 flex flex-wrap items-end gap-2"><label className="block"><span className="etiqueta">Comprador</span><select name="comprador" defaultValue={compId ?? ""} className="input w-auto"><option value="">Elegí…</option>{compradores.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}{conLista.some((x) => x.compradorId === c.id) ? " ✓" : ""}</option>)}</select></label><button className="btn-secundario">Ver</button></form>
        {compId && (<>
          <table className="tabla text-sm">
            <thead><tr><th>Servicio</th><th>Cereal</th><th>Cómo se calcula</th><th className="text-right">Precio</th><th>Moneda</th><th className="text-right">Desde humedad %</th><th>Fracción = punto</th>{puede && <th />}</tr></thead>
            <tbody>
              {lista.map((p) => (
                <tr key={p.id}>
                  <td>{nombreConceptoGasto(p.concepto)}</td>
                  {puede ? (<>
                    <td><select form={`pc-${p.id}`} name="productoId" defaultValue={p.productoId ?? ""} className="input w-auto !py-1 text-sm"><option value="">Todos</option>{cereales.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></td>
                    <td><select form={`pc-${p.id}`} name="calculo" defaultValue={p.calculo} className="input w-auto !py-1 text-sm">{CALCULOS_SERVICIO.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></td>
                    <td className="text-right"><input form={`pc-${p.id}`} name="precio" defaultValue={num(p.precio.toString())} className="input w-24 !py-1 text-right text-sm" inputMode="decimal" /></td>
                    <td><select form={`pc-${p.id}`} name="moneda" defaultValue={p.moneda} className="input w-auto !py-1 text-sm"><option value="USD">US$</option><option value="ARS">$</option></select></td>
                    <td className="text-right"><input form={`pc-${p.id}`} name="humedadDesde" defaultValue={p.humedadDesde === null ? "" : num(p.humedadDesde.toString())} placeholder="base" className="input w-20 !py-1 text-right text-sm" inputMode="decimal" /></td>
                    <td><input form={`pc-${p.id}`} type="checkbox" name="porFraccion" value="1" defaultChecked={p.porFraccion} /></td>
                    <td className="whitespace-nowrap">
                      <form id={`pc-${p.id}`} action={guardarPrecioCompradorAccion} className="inline"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="compradorId" value={compId} /><input type="hidden" name="concepto" value={p.concepto} /><button className="text-xs text-marca-700 hover:underline">Guardar</button></form>
                      <form action={guardarPrecioCompradorAccion} className="ml-2 inline"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="compradorId" value={compId} /><input type="hidden" name="concepto" value={p.concepto} /><input type="hidden" name="calculo" value={p.calculo} /><input type="hidden" name="precio" value={p.precio.toString()} /><input type="hidden" name="quitar" value="1" /><button className="text-xs text-red-700 hover:underline">Quitar</button></form>
                    </td>
                  </>) : (<>
                    <td>{cereales.find((c) => c.id === p.productoId)?.nombre ?? "Todos"}</td><td>{CALCULOS_SERVICIO.find(([k]) => k === p.calculo)?.[1]}</td>
                    <td className="text-right">{num(p.precio.toString())}</td><td>{p.moneda === "ARS" ? "$" : "US$"}</td><td className="text-right">{p.humedadDesde === null ? "base" : num(p.humedadDesde.toString())}</td><td>{p.porFraccion ? "Sí" : "No"}</td>
                  </>)}
                </tr>
              ))}
              {!lista.length && <tr><td colSpan={8} className="text-gray-500">Este comprador todavía no tiene precios de servicios.</td></tr>}
            </tbody>
          </table>
          {puede && (
            <form action={guardarPrecioCompradorAccion} className="mt-3 flex flex-wrap items-end gap-2 rounded-md border border-dashed border-marca-300 p-3 text-sm">
              <input type="hidden" name="compradorId" value={compId} />
              <span className="w-full font-medium">Agregar un servicio</span>
              <label><span className="etiqueta">Servicio</span><select name="concepto" className="input w-auto">{CONCEPTOS_GASTO_COMPRADOR.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
              <label><span className="etiqueta">Cereal</span><select name="productoId" className="input w-auto"><option value="">Todos</option>{cereales.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
              <label><span className="etiqueta">Cómo se calcula</span><select name="calculo" className="input w-auto">{CALCULOS_SERVICIO.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
              <label><span className="etiqueta">Precio</span><input name="precio" required className="input w-28 text-right" inputMode="decimal" /></label>
              <label><span className="etiqueta">Moneda</span><select name="moneda" className="input w-auto"><option value="USD">US$</option><option value="ARS">$</option></select></label>
              <label><span className="etiqueta">Desde humedad % (secada / punto)</span><input name="humedadDesde" placeholder="vacío = la base del cereal" className="input w-44 text-right" inputMode="decimal" /></label>
              <label className="flex items-center gap-1 pb-2"><input type="checkbox" name="porFraccion" value="1" defaultChecked /> la fracción de punto cuenta como punto</label>
              <button className="btn-primario">Agregar</button>
            </form>
          )}
          {tienePermiso(u, "planta.editar") && sinServicios > 0 && lista.length > 0 && (
            <form action={completarServiciosCompradorAccion.bind(null, compId)} className="mt-3 text-sm">
              <button className="btn-secundario">Calcular los servicios de los {sinServicios} egreso(s) de este comprador que no tienen</button>
              <span className="ml-2 text-xs text-gray-500">No toca los egresos que ya tienen servicios cargados.</span>
            </form>
          )}
        </>)}
      </div>
      <div className="tarjeta overflow-x-auto p-4">
        <h2 className="mb-2 text-lg font-semibold">Historial de precios</h2>
        <table className="tabla">
          <thead><tr><th>Servicio</th><th>Para</th><th>Rige desde</th><th className="text-right">U$D por tonelada</th><th>Cargado por</th><th>Última modificación</th></tr></thead>
          <tbody>
            {precios.map((p) => (
              <tr key={p.id}><td>{nombreServicio(p.servicio)}</td><td>{p.clienteId ? `${cf?.razonSocial ?? "Campo Fértil"} (propio)` : "General"}</td><td>{desdeTxt(p.desde)}{p.desde > hoy && <span className="ml-1 text-xs text-amber-700">(futuro)</span>}</td><td className="text-right">{num(p.precioUsd.toString())}</td><td>{usuarios.find((x) => x.id === p.usuarioId)?.nombre ?? "—"}</td><td>{fecha(p.actualizadoEn)}</td></tr>
            ))}
            {!precios.length && <tr><td colSpan={6} className="text-gray-500">Sin precios cargados.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
