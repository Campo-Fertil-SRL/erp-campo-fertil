import Link from "next/link";
import { prisma } from "@/lib/db";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { Aviso, Encabezado, Kpi, Vacio } from "@/components/ui";
import { FormRapido } from "@/components/FormRapido";
import { ciclosDisponibles, type Importe } from "@/lib/agro/arrendamiento";
import { cicloActual } from "@/lib/agro/importarCampos";
import { estadoAgricola, LINEAS_AGRO, RUBROS_CICLO } from "@/lib/agro/estadoResultados";
import { enMonedaTxt, fecha, num, pesos } from "@/lib/formato";
import { anularGastoCicloAccion, guardarGastoCicloAccion, guardarTarifaAccion } from "./acciones";
import { leerFiltroRs, razonesSociales, rsEfectiva } from "@/lib/razonesSociales";
import { FiltroRazonSocial } from "@/components/FiltroRazonSocial";

export const metadata = { title: "Estado de resultados agrícola" };
type Moneda = "ARS" | "USD";
const val = (i: Importe, m: Moneda) => (m === "USD" ? i.usd : i.ars);
const txt = (i: Importe, m: Moneda) => { const v = val(i, m); return v === null ? "—" : v.isZero() ? "—" : enMonedaTxt(v.toString(), m); };

/** Estado de resultados agrícola por campo (FB-084): una columna por campo, con el detalle al hacer clic en el campo. */
export default async function ResultadoAgricola({ searchParams }: { searchParams: Promise<{ ciclo?: string; moneda?: string; rs?: string }> }) {
  const u = await requerirPermisoPagina("campos.ver");
  const sp = await searchParams;
  const ciclos = await ciclosDisponibles();
  const actual = cicloActual();
  const ciclo = sp.ciclo && /^\d{4}\/\d{4}$/.test(sp.ciclo) ? sp.ciclo : ciclos.includes(actual) ? actual : ciclos[0] ?? actual;
  const moneda: Moneda = sp.moneda === "USD" ? "USD" : "ARS";
  // FB-179: filtro por razón social
  const rss = await razonesSociales();
  const rs = leerFiltroRs(sp.rs, rss.lista);
  const varias = rss.lista.length > 1;
  const [r, campos, tipos, tarifas] = await Promise.all([
    estadoAgricola(ciclo, { rs }),
    prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    prisma.tipoLabor.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.tarifaLaborHa.findMany({ include: { tipoLabor: true }, orderBy: [{ tipoLabor: { nombre: "asc" } }, { desde: "desc" }] }),
  ]);
  const puede = tienePermiso(u, "gastos_agricolas.crear");
  const conRs: Record<string, string> = rs ? { rs: String(rs) } : {};
  const link = (p: Record<string, string>) => `/resultado-agricola?${new URLSearchParams({ ciclo, moneda, ...conRs, ...p })}`;
  const linkRs = (v: string | null) => `/resultado-agricola?${new URLSearchParams({ ciclo, moneda, ...(v ? { rs: v } : {}) })}`;
  const detalle = (id: number) => `/resultado-agricola/${id}?${new URLSearchParams({ ciclo, moneda, ...conRs })}`;
  const nombreRs = (id: number | null) => rss.lista.find((x) => x.id === rsEfectiva(id, rss.predeterminada))?.nombre ?? "";
  const faltaDolar = moneda === "USD" && (r.total.resultado.usd === null);
  const neg = (i: Importe) => (val(i, moneda)?.isNegative() ? "text-red-700" : "");

  return (
    <>
      <Encabezado titulo="Estado de resultados agrícola" subtitulo="Por campo y campaña · hacé clic en un campo para ver de dónde sale cada número">
        <Link href={`/costos-campos?${new URLSearchParams({ ciclo, moneda })}`} className="btn-secundario">Costos por campaña</Link>
      </Encabezado>
      <div className="mb-4 flex flex-wrap items-center gap-4 text-sm">
        <div className="flex flex-wrap items-center gap-1"><span className="text-gray-600">Campaña:</span>
          {(ciclos.includes(ciclo) ? ciclos : [ciclo, ...ciclos]).map((c) => <Link key={c} href={link({ ciclo: c })} className={`rounded-full px-2.5 py-0.5 ${c === ciclo ? "bg-marca-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-marca-50"}`}>{c}</Link>)}
        </div>
        <FiltroRazonSocial lista={rss.lista} actual={rs} link={linkRs} />
        <div className="flex items-center gap-1"><span className="text-gray-600">Ver en:</span>
          {(["ARS", "USD"] as const).map((m) => <Link key={m} href={link({ moneda: m })} className={`rounded-full px-2.5 py-0.5 ${m === moneda ? "bg-acento-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-acento-50"}`}>{m === "ARS" ? "$ Pesos" : "US$ Dólares"}</Link>)}
        </div>
      </div>
      {faltaDolar && <div className="mb-3"><Aviso tipo="info">Faltan cotizaciones del dólar para algunos movimientos: esos importes se muestran como «—». Cargalas en <Link className="underline" href="/cotizaciones">Cotizaciones</Link>.</Aviso></div>}

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Kpi titulo={`Ingreso ${ciclo}`} valor={txt(r.total.lineas.ingreso, moneda)} detalle={`${num(r.total.ha.toString())} ha sembradas · ${r.campos.length} campo(s)`} />
        <Kpi titulo="Costos" valor={txt(r.total.costos, moneda)} />
        <Kpi titulo="Resultado" valor={<span className={neg(r.total.resultado)}>{txt(r.total.resultado, moneda)}</span>} />
      </div>

      {!r.campos.length ? <Vacio>No hay campos con siembras o arrendamiento en la campaña {ciclo}.</Vacio> : (
        <div className="tarjeta mb-6 overflow-x-auto p-0">
          <table className="tabla">
            <thead><tr><th className="sticky left-0 z-10 bg-white">Concepto</th>{r.campos.map((c) => <th key={c.campoId} className="text-right"><Link className="text-marca-700 hover:underline" href={detalle(c.campoId)}>{c.campo}</Link><span className="block text-xs font-normal normal-case text-gray-500">{num(c.ha.toString())} ha</span></th>)}<th className="text-right">Total</th></tr></thead>
            <tbody>
              {LINEAS_AGRO.map(([k, nombre], i) => (
                <tr key={k} className={i === 0 ? "font-semibold text-marca-900" : ""}>
                  <td className="sticky left-0 z-10 whitespace-nowrap bg-white">{i === 0 ? nombre : <span className="text-gray-700">− {nombre}</span>}</td>
                  {r.campos.map((c) => <td key={c.campoId} className="text-right tabular-nums">{txt(c.lineas[k], moneda)}</td>)}
                  <td className="text-right font-medium tabular-nums">{txt(r.total.lineas[k], moneda)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-marca-700 font-semibold">
                <td className="sticky left-0 z-10 bg-white">Resultado</td>
                {r.campos.map((c) => <td key={c.campoId} className={`text-right tabular-nums ${neg(c.resultado)}`}>{txt(c.resultado, moneda)}</td>)}
                <td className={`text-right tabular-nums ${neg(r.total.resultado)}`}>{txt(r.total.resultado, moneda)}</td>
              </tr>
              <tr className="text-xs text-gray-600">
                <td className="sticky left-0 z-10 bg-white">Resultado por ha</td>
                {r.campos.map((c) => { const v = val(c.resultado, moneda); return <td key={c.campoId} className="text-right">{v === null || c.ha.isZero() ? "—" : enMonedaTxt(v.div(c.ha).toDecimalPlaces(0).toString(), moneda)}</td>; })}
                <td className="text-right">{(() => { const v = val(r.total.resultado, moneda); return v === null || r.total.ha.isZero() ? "—" : enMonedaTxt(v.div(r.total.ha).toDecimalPlaces(0).toString(), moneda); })()}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <p className="mb-6 text-xs text-gray-500">
        Ingreso: toneladas netas de cada viaje de mercadería propia × pizarra de Rosario del día del viaje (sin viajes, lo cargado en Cosechas).
        Insumos según la categoría del artículo usado en las labores. Fumigación, fertilización y drones: lo cargado en la labor o, si no tiene importe, ha × precio por ha vigente.
        Mano de obra sin campo: se reparte entre todos los campos según las ha sembradas. No incluye el flete con camiones propios (está en el resultado de camiones).
      </p>

      <section className="tarjeta mb-5 p-4">
        <h2 className="mb-1 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Gastos de la campaña {ciclo}</h2>
        <p className="mb-3 text-sm text-gray-600">Mano de obra, luz, internet y otros gastos que no son de un cultivo. <b>Sin campo</b>: se reparte entre todos los campos según las ha sembradas. <b>Con campo</b>: es de ese campo.</p>
        {puede && (
          <div className="mb-3 rounded-md border border-dashed border-marca-300 p-3">
            <FormRapido accion={guardarGastoCicloAccion} boton="Agregar" campos={[
              { nombre: "ciclo", etiqueta: "Campaña", tipo: "opcion", requerido: true, valor: ciclo, opciones: (ciclos.includes(ciclo) ? ciclos : [ciclo, ...ciclos]).map((c) => ({ valor: c, etiqueta: c })), ancho: "w-32" },
              { nombre: "fecha", etiqueta: "Fecha", tipo: "fecha", requerido: true, valor: new Date().toISOString().slice(0, 10), ancho: "w-40" },
              { nombre: "rubro", etiqueta: "Rubro", tipo: "opcion", requerido: true, opciones: Object.entries(RUBROS_CICLO).map(([v, e]) => ({ valor: v, etiqueta: e })), ancho: "w-44" },
              { nombre: "campoId", etiqueta: "Campo (vacío = todos)", tipo: "opcion", opciones: campos.map((c) => ({ valor: String(c.id), etiqueta: c.nombre })), ancho: "w-48" },
              ...(varias ? [{ nombre: "razonSocialId", etiqueta: "Imputa a (razón social)", tipo: "opcion" as const, valor: String(rs ?? rss.predeterminada ?? ""), opciones: rss.lista.map((x) => ({ valor: String(x.id), etiqueta: x.nombre })), ancho: "w-52" }] : []),
              { nombre: "importe", etiqueta: "Importe ($)", tipo: "numero", requerido: true, ancho: "w-36" },
              { nombre: "descripcion", etiqueta: "Descripción", ancho: "w-56" },
            ]} />
          </div>
        )}
        {!r.gastosCiclo.length ? <p className="text-sm text-gray-500">Sin gastos de la campaña cargados.</p> : (
          <div className="overflow-x-auto"><table className="tabla">
            <thead><tr><th>Fecha</th><th>Rubro</th><th>Campo</th>{varias && <th>Imputa a</th>}<th>Descripción</th><th className="text-right">Importe</th><th></th></tr></thead>
            <tbody>{r.gastosCiclo.map((g) => (
              <tr key={g.id}><td>{fecha(g.fecha)}</td><td>{RUBROS_CICLO[g.rubro] ?? g.rubro}</td><td>{g.campo?.nombre ?? <span className="text-gray-500">Todos (por ha)</span>}</td>{varias && <td>{nombreRs(g.razonSocialId)}</td>}<td>{g.descripcion}</td><td className="text-right">{pesos(g.importe)}</td>
                <td className="text-right">{tienePermiso(u, "gastos_agricolas.anular") && <form action={anularGastoCicloAccion.bind(null, g.id)}><button className="text-xs text-red-700 hover:underline">Anular</button></form>}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <section className="tarjeta p-4">
        <h2 className="mb-1 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Precio por ha de labores</h2>
        <p className="mb-3 text-sm text-gray-600">Fumigadores, fertilizadores, drones, etc.: el precio rige desde la fecha que cargues hasta que cargues uno nuevo. Se usa en las labores de ese tipo que no tengan importe cargado.</p>
        {puede && (
          <div className="mb-3 rounded-md border border-dashed border-marca-300 p-3">
            <FormRapido accion={guardarTarifaAccion} boton="Guardar" campos={[
              { nombre: "tipoLaborId", etiqueta: "Tipo de labor", tipo: "opcion", requerido: true, opciones: tipos.map((t) => ({ valor: String(t.id), etiqueta: t.nombre })), ancho: "w-56" },
              { nombre: "desde", etiqueta: "Desde", tipo: "fecha", requerido: true, valor: new Date().toISOString().slice(0, 10), ancho: "w-40" },
              { nombre: "precioHa", etiqueta: "Precio por ha ($)", tipo: "numero", requerido: true, ancho: "w-40" },
            ]} />
          </div>
        )}
        {!tarifas.length ? <p className="text-sm text-gray-500">Sin precios cargados.</p> : (
          <div className="overflow-x-auto"><table className="tabla">
            <thead><tr><th>Tipo de labor</th><th>Desde</th><th className="text-right">Precio por ha</th></tr></thead>
            <tbody>{tarifas.map((t) => <tr key={t.id}><td>{t.tipoLabor.nombre}</td><td>{fecha(t.desde)}</td><td className="text-right">{pesos(t.precioHa)}</td></tr>)}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}
