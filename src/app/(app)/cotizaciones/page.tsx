import { after } from "next/server";
import { prisma } from "@/lib/db";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { Encabezado, Vacio } from "@/components/ui";
import { FormRapido } from "@/components/FormRapido";
import { TIPOS_COTIZACION, actualizarCotizaciones, ultimaActualizacion, type TipoCotizacion } from "@/lib/cotizaciones";
import { fecha, fechaHora, num } from "@/lib/formato";
import { cargarCotizacionAccion, traerCotizacionesAccion } from "../costos-campos/acciones";

export const metadata = { title: "Cotizaciones" };

const TIPOS = Object.keys(TIPOS_COTIZACION) as TipoCotizacion[];

export default async function Cotizaciones() {
  const u = await requerirPermisoPagina("campos.ver");
  after(() => actualizarCotizaciones().catch(() => null));
  const puede = tienePermiso(u, "campos.editar");
  const [ultima, filas] = await Promise.all([
    ultimaActualizacion(),
    prisma.cotizacion.findMany({ orderBy: { fecha: "desc" }, take: 60 * TIPOS.length }),
  ]);
  const porFecha = new Map<number, Map<string, (typeof filas)[number]>>();
  for (const f of filas) { const k = f.fecha.getTime(); if (!porFecha.has(k)) porFecha.set(k, new Map()); porFecha.get(k)!.set(f.tipo, f); }
  const fechas = [...porFecha.keys()].sort((a, b) => b - a).slice(0, 45);
  const hoy = new Date().toISOString().slice(0, 10);

  return (
    <>
      <Encabezado titulo="Cotizaciones" subtitulo="Dólar venta (Banco Nación) y precios pizarra de Rosario por día: se usan para pasar a pesos o dólares los pagos y costos" volver="/costos-campos">
        {puede && <form action={traerCotizacionesAccion}><button className="btn-secundario">Traer de internet ahora</button></form>}
      </Encabezado>
      <div className="tarjeta mb-5 space-y-1 p-4 text-sm text-gray-700">
        <p>Se traen solas de internet una vez cada varias horas (cuando alguien entra a Costos de campos o a esta pantalla): el dólar desde <i>argentinadatos.com</i> (dólar oficial Banco Nación, venta) y la pizarra desde la Cámara Arbitral de la Bolsa de Comercio de Rosario. Para un día sin cotización (fin de semana o feriado) se usa la del último día hábil anterior.</p>
        <p>Si un día no se pudo traer, o querés corregir un valor, cargalo a mano abajo: lo cargado a mano no se pisa. La <b>carne</b> por ahora se carga a mano.</p>
        {ultima && <p className="text-xs">Último intento: {fechaHora(ultima.fecha)} · Dólar: <span className={ultima.dolar.startsWith("OK") ? "text-green-700" : "text-red-700"}>{ultima.dolar}</span> · Pizarra: <span className={ultima.pizarra.startsWith("OK") ? "text-green-700" : "text-red-700"}>{ultima.pizarra}</span>{ultima.bcra ? <> · Dólar BCRA (A 3500): <span className={ultima.bcra.startsWith("OK") ? "text-green-700" : "text-red-700"}>{ultima.bcra}</span></> : null}{ultima.carne ? <> · Índice novillo: <span className={ultima.carne.startsWith("OK") ? "text-green-700" : "text-red-700"}>{ultima.carne}</span></> : null}{ultima.divisa ? <> · Dólar divisa BNA: <span className={ultima.divisa.startsWith("OK") ? "text-green-700" : "text-red-700"}>{ultima.divisa}</span></> : null}</p>}
      </div>
      {puede && (
        <div className="tarjeta mb-5 p-4">
          <p className="mb-2 text-sm font-medium text-marca-800">Cargar o corregir una cotización</p>
          <FormRapido accion={cargarCotizacionAccion} boton="Guardar" campos={[
            { nombre: "tipo", etiqueta: "Cotización", tipo: "opcion", requerido: true, opciones: TIPOS.map((t) => ({ valor: t, etiqueta: `${TIPOS_COTIZACION[t].etiqueta} (${TIPOS_COTIZACION[t].unidad})` })), ancho: "w-72" },
            { nombre: "fecha", etiqueta: "Fecha", tipo: "fecha", requerido: true, valor: hoy, ancho: "w-40" },
            { nombre: "valor", etiqueta: "Valor ($)", tipo: "numero", requerido: true, ancho: "w-36" },
          ]} />
        </div>
      )}
      {!fechas.length ? <Vacio>Todavía no hay cotizaciones. {puede ? "Tocá «Traer de internet ahora» o cargalas a mano." : ""}</Vacio> : (
        <div className="tarjeta overflow-x-auto p-0">
          <table className="tabla">
            <thead><tr><th>Fecha</th>{TIPOS.map((t) => <th key={t} className="text-right">{TIPOS_COTIZACION[t].etiqueta.replace(" (pizarra Rosario)", "").replace(" (Banco Nación)", "")}<span className="block text-xs font-normal normal-case text-gray-500">{TIPOS_COTIZACION[t].unidad}</span></th>)}</tr></thead>
            <tbody>
              {fechas.map((k) => (
                <tr key={k}>
                  <td className="whitespace-nowrap">{fecha(new Date(k))}</td>
                  {TIPOS.map((t) => { const c = porFecha.get(k)!.get(t); return <td key={t} className="text-right tabular-nums">{c ? <>{num(c.valor.toString())}{c.fuente === "MANUAL" && <span title="Cargada a mano" className="ml-1 text-xs text-acento-700">✎</span>}</> : <span className="text-gray-300">—</span>}</td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
