import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado } from "@/components/ui";
import { num } from "@/lib/formato";
import { SERVICIOS } from "@/lib/planta/calculos";
import { guardarPrecioAccion } from "../acciones";

export const metadata = { title: "Planta · Precios de servicios" };

/** Precios de servicios de planta (FB-160): generales, en U$D por tonelada (secado: por punto). El precio de cada
 *  cliente se ajusta al facturar, en Servicios a productores (FB-163). */
export default async function PreciosPlanta({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const sp = await searchParams;
  const puede = tienePermiso(u, "planta.configurar");
  const precios = await prisma.precioServicioPlanta.findMany({ where: { clienteId: null } });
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
      <Encabezado titulo="Planta · Precios de servicios" subtitulo="En U$D por tonelada (kg sin merma ÷ 1000); el secado, por tonelada y por punto de humedad. Se proponen en cada ingreso; el precio de cada cliente se ajusta al facturar, en Servicios a productores." volver="/planta" />
      {sp.ok && <Aviso>Precio guardado. Rige para los ingresos nuevos (los ya cargados conservan el suyo).</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <div className="tarjeta overflow-x-auto p-4">
        <table className="tabla text-sm">
          <thead><tr><th>Para</th>{SERVICIOS.map(([k, t]) => <th key={k} className="text-right">{t}</th>)}</tr></thead>
          <tbody>
            <tr className="font-semibold"><td>General (todos los clientes)</td>{SERVICIOS.map(([k]) => <td key={k}><Celda s={k} c={null} /></td>)}</tr>
          </tbody>
        </table>
        <p className="mt-3 text-xs text-gray-500">El precio para un cliente en particular se ajusta al facturar: en <a className="text-marca-700 underline" href="/planta/servicios">Servicios a productores</a> se tildan sus ingresos y se indica el precio.</p>
      </div>
    </>
  );
}
