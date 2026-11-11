import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado } from "@/components/ui";
import { fecha, num } from "@/lib/formato";
import { SERVICIOS } from "@/lib/planta/calculos";
import { guardarPrecioAccion } from "../acciones";

export const metadata = { title: "Planta · Precios de servicios" };

/** Precios de servicios de planta (FB-160/FB-173): generales y de Campo Fértil, en U$D por tonelada (secado: por
 *  punto), cada uno desde una fecha. Cada ingreso toma el vigente a su fecha. El de cada tercero se ajusta al facturar. */
export default async function PreciosPlanta({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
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
  return (
    <>
      <Encabezado titulo="Planta · Precios de servicios" subtitulo="U$D por tonelada (kg sin merma ÷ 1000); el secado, por tonelada y por punto de humedad. Cada precio rige desde una fecha: cada ingreso toma el vigente a su fecha. Para un tercero se propone el general y su precio se ajusta al facturar, en Servicios a productores." volver="/planta" />
      {sp.ok && <Aviso>Precio guardado. Rige para los ingresos desde esa fecha; los ya guardados conservan el suyo.</Aviso>}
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
