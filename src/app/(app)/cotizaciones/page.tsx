import { after } from "next/server";
import { prisma } from "@/lib/db";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { Encabezado, Vacio } from "@/components/ui";
import { FormRapido } from "@/components/FormRapido";
import { TIPOS_COTIZACION, actualizarCotizaciones, tiposPrecioManual, ultimaActualizacion, type TipoCotizacion } from "@/lib/cotizaciones";
import { fecha, fechaHora, num } from "@/lib/formato";
import { cargarCotizacionAccion, traerCotizacionesAccion, traerDivisaAccion } from "../costos-campos/acciones";

export const metadata = { title: "Cotizaciones" };

const FIJOS = (Object.keys(TIPOS_COTIZACION) as TipoCotizacion[]).map((t) => ({ tipo: t as string, etiqueta: TIPOS_COTIZACION[t].etiqueta, unidad: TIPOS_COTIZACION[t].unidad }));

export default async function Cotizaciones({ searchParams }: { searchParams: Promise<{ traidas?: string; desde?: string; hasta?: string }> }) {
  const u = await requerirPermisoPagina("campos.ver");
  const sp = await searchParams;
  after(() => actualizarCotizaciones().catch(() => null));
  const puede = tienePermiso(u, "campos.editar");
  // FB-231: además de las fijas, el precio manual de cada cereal sin pizarra (colza, arroz…)
  const TIPOS = [...FIJOS, ...(await tiposPrecioManual())];
  // FB-442: filtro por día (solo «Desde») o por rango (Desde y Hasta); sin filtro, los últimos 45 días con cotizaciones
  const iso = (t?: string) => (t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : "");
  const desde = iso(sp.desde), hasta = iso(sp.hasta) || desde;
  const [d1, d2] = desde && hasta < desde ? [hasta, desde] : [desde, hasta];
  const filtro = d1 ? { fecha: { gte: new Date(`${d1}T00:00:00Z`), lte: new Date(`${d2}T00:00:00Z`) } } : {};
  const [ultima, filas] = await Promise.all([
    ultimaActualizacion(),
    prisma.cotizacion.findMany({ where: filtro, orderBy: { fecha: "desc" }, take: (d1 ? 400 : 60) * TIPOS.length }),
  ]);
  const porFecha = new Map<number, Map<string, (typeof filas)[number]>>();
  for (const f of filas) { const k = f.fecha.getTime(); if (!porFecha.has(k)) porFecha.set(k, new Map()); porFecha.get(k)!.set(f.tipo, f); }
  const fechas = [...porFecha.keys()].sort((a, b) => b - a).slice(0, d1 ? 400 : 45);
  // Un día sin cotizaciones (fin de semana o feriado): el último día anterior que tiene, que es el que se usa
  const anterior = d1 && !fechas.length ? await prisma.cotizacion.findFirst({ where: { fecha: { lt: new Date(`${d1}T00:00:00Z`) } }, orderBy: { fecha: "desc" }, select: { fecha: true } }) : null;
  const hoy = new Date().toISOString().slice(0, 10);

  return (
    <>
      <Encabezado titulo="Cotizaciones" subtitulo="Dólar (Banco Nación), dólar divisa, pizarra de Rosario e índice novillo: se usan para pasar a pesos o dólares los pagos y costos" volver="/configuracion">
        {puede && <form action={traerCotizacionesAccion}><button className="btn-secundario">Traer de internet ahora</button></form>}
      </Encabezado>
      <div className="tarjeta mb-5 space-y-1 p-4 text-sm text-gray-700">
        <p>Se traen solas de internet cada algunas horas mientras se usa el sistema (o con «Traer de internet ahora»): el dólar oficial venta del Banco Nación (de <i>argentinadatos.com</i>), el <b>dólar divisa venta</b> de la página del Banco Nación (y su histórico para los días que falten), la pizarra de la Cámara Arbitral de Rosario y el <b>índice novillo del mes</b> del Mercado Agroganadero. Para un día sin cotización (fin de semana o feriado) se usa la del último día hábil anterior.</p>
        <p>Si un día no se pudo traer, o querés corregir un valor, cargalo a mano abajo: lo cargado a mano no se pisa.</p>
        {sp.traidas && <p className="font-medium text-marca-800">Listo: abajo, en «Último intento», está lo que se pudo traer de cada página.</p>}
        {!ultima && <p className="text-xs text-gray-500">Todavía no hay ningún intento registrado.</p>}
        {ultima && <p className="text-xs">Último intento: {fechaHora(ultima.fecha)} · Dólar: <span className={ultima.dolar.startsWith("OK") ? "text-green-700" : "text-red-700"}>{ultima.dolar}</span> · Pizarra: <span className={ultima.pizarra.startsWith("OK") ? "text-green-700" : "text-red-700"}>{ultima.pizarra}</span>{ultima.carne ? <> · Índice novillo: <span className={ultima.carne.startsWith("OK") ? "text-green-700" : "text-red-700"}>{ultima.carne}</span></> : null}{ultima.divisa ? <> · Dólar divisa BNA: <span className={ultima.divisa.startsWith("OK") ? "text-green-700" : "text-red-700"}>{ultima.divisa}</span></> : null}</p>}
      </div>
      {puede && (
        <div className="tarjeta mb-5 p-4">
          <p className="mb-2 text-sm font-medium text-marca-800">Traer cotizaciones de días anteriores</p>
          <FormRapido accion={traerDivisaAccion} boton="Traer" campos={[
            { nombre: "desde", etiqueta: "Desde", tipo: "fecha", requerido: true, ancho: "w-44" },
            { nombre: "hasta", etiqueta: "Hasta", tipo: "fecha", valor: hoy, ancho: "w-44" },
          ]} />
          <p className="mt-1 text-xs text-gray-500">Trae el <b>dólar divisa</b> de cada día hábil del rango que falte (histórico del Banco Nación; los ya cargados no se tocan) la <b>pizarra</b> de soja, maíz, trigo, girasol y sorgo de cada día del rango (consulta de la Bolsa de Rosario; si ese día no hubo pizarra, el estimativo), el <b>índice novillo</b> de cada mes del rango (Mercado Agroganadero) y el <b>dólar oficial</b> (con todo su historial). Lo cargado a mano no se pisa.</p>
        </div>
      )}
      {puede && (
        <div className="tarjeta mb-5 p-4">
          <p className="mb-2 text-sm font-medium text-marca-800">Cargar o corregir una cotización</p>
          <FormRapido accion={cargarCotizacionAccion} boton="Guardar" campos={[
            { nombre: "tipo", etiqueta: "Cotización", tipo: "opcion", requerido: true, opciones: TIPOS.map((t) => ({ valor: t.tipo, etiqueta: `${t.etiqueta} (${t.unidad})` })), ancho: "w-72" },
            { nombre: "fecha", etiqueta: "Fecha", tipo: "fecha", requerido: true, valor: hoy, ancho: "w-40" },
            { nombre: "valor", etiqueta: "Valor ($)", tipo: "numero", requerido: true, ancho: "w-36" },
          ]} />
        </div>
      )}
      {/* FB-442: filtrar por día o por rango */}
      <form className="tarjeta mb-3 flex flex-wrap items-end gap-2 p-3 text-sm">
        <label className="block"><span className="etiqueta">Día / desde</span><input type="date" name="desde" defaultValue={d1} className="input w-44" /></label>
        <label className="block"><span className="etiqueta">Hasta (opcional)</span><input type="date" name="hasta" defaultValue={d1 && d2 !== d1 ? d2 : ""} className="input w-44" /></label>
        <button className="btn-secundario">Filtrar</button>
        {d1 && <a href="/cotizaciones" className="text-marca-700 underline">Ver los últimos días</a>}
        <span className="text-xs text-gray-500">Con solo el día, muestra ese día; con «Hasta», el rango.</span>
      </form>
      {!fechas.length ? <Vacio>{d1 ? <>No hay cotizaciones {d1 === d2 ? `el ${fecha(new Date(`${d1}T00:00:00Z`))} (fin de semana o feriado)` : "en ese rango"}.{anterior && <> Se usa la del último día anterior: <a className="text-marca-700 underline" href={`/cotizaciones?desde=${anterior.fecha.toISOString().slice(0, 10)}`}>{fecha(anterior.fecha)}</a>.</>}</> : <>Todavía no hay cotizaciones. {puede ? "Tocá «Traer de internet ahora» o cargalas a mano." : ""}</>}</Vacio> : (
        // FB-442: el encabezado queda fijo al bajar (y la fecha, al correr a los costados)
        <div className="tarjeta max-h-[75vh] overflow-auto p-0">
          <table className="tabla">
            <thead className="sticky top-0 z-10"><tr><th className="sticky left-0 z-20 !bg-marca-50">Fecha</th>{TIPOS.map((t) => <th key={t.tipo} className="!bg-marca-50 text-right">{t.etiqueta.replace(" (pizarra Rosario)", "").replace(" (Banco Nación)", "")}<span className="block text-xs font-normal normal-case text-gray-500">{t.unidad}</span></th>)}</tr></thead>
            <tbody>
              {fechas.map((k) => (
                <tr key={k}>
                  <td className="sticky left-0 whitespace-nowrap bg-white">{fecha(new Date(k))}</td>
                  {TIPOS.map(({ tipo: t }) => { const c = porFecha.get(k)!.get(t); return <td key={t} className="text-right tabular-nums">{c ? <>{num(c.valor.toString())}{c.fuente === "MANUAL" && <span title="Cargada a mano" className="ml-1 text-xs text-acento-700">✎</span>}</> : <span className="text-gray-300">—</span>}</td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
