import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado } from "@/components/ui";
import { num } from "@/lib/formato";
import { SERVICIOS } from "@/lib/planta/calculos";
import { guardarPrecioAccion } from "../acciones";

export const metadata = { title: "Planta · Precios de servicios" };

/** Lista de precios de servicios de planta (FB-160): general y por cliente, en U$D por tonelada (secado: por punto). */
export default async function PreciosPlanta({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const sp = await searchParams;
  const puede = tienePermiso(u, "planta.configurar");
  const [precios, clientes] = await Promise.all([
    prisma.precioServicioPlanta.findMany({ include: { cliente: true } }),
    prisma.cliente.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
  ]);
  const conPropio = [...new Map(precios.filter((p) => p.cliente).map((p) => [p.clienteId!, p.cliente!.razonSocial])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const precio = (s: string, c: number | null) => precios.find((p) => p.servicio === s && p.clienteId === c)?.precioUsd;
  const Celda = ({ s, c }: { s: string; c: number | null }) => {
    const v = precio(s, c);
    return puede ? (
      <form action={guardarPrecioAccion} className="flex items-center justify-end gap-1">
        <input type="hidden" name="servicio" value={s} />{c && <input type="hidden" name="clienteId" value={c} />}
        <input name="precio" defaultValue={v ? v.toString().replace(".", ",") : ""} placeholder={c ? "general" : "—"} className="input w-24 text-right" inputMode="decimal" />
        <button className="btn-secundario !px-2 !py-1 text-xs">OK</button>
      </form>
    ) : <span>{v ? num(v.toString()) : "—"}</span>;
  };
  return (
    <>
      <Encabezado titulo="Planta · Precios de servicios" subtitulo="En U$D por tonelada (kg sin merma ÷ 1000); el secado, por tonelada y por punto de humedad. Se proponen en cada ingreso y ahí se pueden cambiar." volver="/planta" />
      {sp.ok && <Aviso>Precio guardado. Rige para los ingresos nuevos (los ya cargados conservan el suyo).</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <div className="tarjeta overflow-x-auto p-4">
        <table className="tabla text-sm">
          <thead><tr><th>Para</th>{SERVICIOS.map(([k, t]) => <th key={k} className="text-right">{t}</th>)}</tr></thead>
          <tbody>
            <tr className="font-semibold"><td>General (todos los clientes)</td>{SERVICIOS.map(([k]) => <td key={k}><Celda s={k} c={null} /></td>)}</tr>
            {conPropio.map(([id, nombre]) => <tr key={id}><td>{nombre}</td>{SERVICIOS.map(([k]) => <td key={k}><Celda s={k} c={id} /></td>)}</tr>)}
          </tbody>
        </table>
        {puede && (
          <form action={guardarPrecioAccion} className="mt-4 flex flex-wrap items-end gap-2 rounded-md border border-dashed border-marca-300 p-3">
            <span className="w-full text-sm font-medium">Precio propio de un cliente (ej. Campo Fértil U$D 3)</span>
            <label><span className="etiqueta">Cliente</span><select name="clienteId" required className="input w-64"><option value="">Seleccionar…</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}</select></label>
            <label><span className="etiqueta">Servicio</span><select name="servicio" className="input w-auto">{SERVICIOS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
            <label><span className="etiqueta">U$D por tonelada</span><input name="precio" required className="input w-28" inputMode="decimal" /></label>
            <button className="btn-primario">Agregar</button>
            <span className="w-full text-xs text-gray-500">Para quitar el precio propio de un cliente, borrá el valor en la tabla y tocá OK: vuelve a usar el general.</span>
          </form>
        )}
      </div>
    </>
  );
}
