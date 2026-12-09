import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { fecha, num } from "@/lib/formato";
import { CATEGORIAS_HACIENDA } from "@/lib/agro/haciendaCategorias";
import { camposGanaderosEn, hoyAr } from "@/lib/agro/partesHacienda";
import { diferenciasSinRevisar, evolucionStock, movidosSinDestino } from "@/lib/agro/stockHacienda";
import { FormMovimiento } from "./FormMovimiento";
import { anularMovimientoAccion, marcarRevisadoAccion } from "./acciones";

export const metadata = { title: "Ganadería · Stock de hacienda" };
const nombre = (c: string) => c.charAt(0) + c.slice(1).toLowerCase();

/**
 * FB-247: stock de hacienda de cada campo por categoría (calculado desde el stock inicial o el último conteo, con los
 * partes, compras, ventas y traslados), su evolución día por día y las diferencias de los conteos del encargado.
 */
export default async function StockHacienda({ searchParams }: { searchParams: Promise<{ campo?: string; error?: string; tipo?: string; fecha?: string; deParte?: string }> }) {
  const u = await requerirPermisoPagina("partes_hacienda.ver");
  const sp = await searchParams;
  const hoy = hoyAr();
  const puede = tienePermiso(u, "ganaderia.editar");
  const ganaderos = await camposGanaderosEn(hoy, hoy);
  // También los campos que ya tienen movimientos de hacienda aunque hoy no figuren como ganaderos
  const conMov = await prisma.campo.findMany({ where: { activo: true, id: { notIn: ganaderos.map((c) => c.id) }, OR: [{ movimientosHacienda: { some: {} } }, { trasladosRecibidos: { some: {} } }] }, select: { id: true, nombre: true, encargado: { select: { nombre: true } } } });
  const campos = [...ganaderos, ...conMov].sort((a, b) => a.nombre.localeCompare(b.nombre));
  const [stocks, difs, sinDestino] = await Promise.all([Promise.all(campos.map(async (c) => ({ c, ev: await evolucionStock(c.id) }))), diferenciasSinRevisar(), movidosSinDestino()]);
  const textoCant = (c: Record<string, number>) => Object.entries(c).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(" · ");
  const campoId = sp.campo && /^\d+$/.test(sp.campo) ? Number(sp.campo) : null;
  const sel = stocks.find((x) => x.c.id === campoId);
  // FB-354: en la carga solo los campos con ganado (los de la tabla: con encargado o lotes de uso ganadero, o que ya
  // tienen movimientos de hacienda)
  const todos = campos.map((c) => ({ id: c.id, nombre: c.nombre }));
  const cats = CATEGORIAS_HACIENDA.filter((c) => stocks.some((x) => (x.ev.stock[c] ?? 0) !== 0));
  const hayNac = stocks.some((x) => (x.ev.stock.NACIDOS ?? 0) !== 0);
  return (
    <>
      <Encabezado titulo="Ganadería · Stock de hacienda" subtitulo="Cuántos animales hay en cada campo por categoría: se calcula con el stock inicial, los partes del encargado, las compras, ventas y traslados; cuando el encargado cuenta, se controla que dé" volver="/ganaderia">
        <Link href="/ganaderia/partes" className="btn-secundario">Partes diarios</Link>
      </Encabezado>
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      {difs.length > 0 && (
        <div className="tarjeta mb-4 border-red-300 bg-red-50 p-3 text-sm">
          <p className="mb-1 font-semibold text-red-800">⚠️ Conteos que no dan (revisar qué pasó):</p>
          <ul className="space-y-1">
            {difs.map((d) => (
              <li key={d.parteId} className="flex flex-wrap items-center gap-2">
                <Link className="font-medium text-marca-700 hover:underline" href={`/ganaderia/stock?campo=${d.campoId}`}>{d.campo}</Link>
                <span>{fecha(new Date(`${d.fecha}T00:00:00Z`))}: contó {num(d.contado)} y tendría que haber {num(d.esperado)} → <b className="text-red-700">{d.diferencia > 0 ? "+" : ""}{num(d.diferencia)}</b></span>
                {puede && <form action={marcarRevisadoAccion.bind(null, d.parteId)}><button className="btn-secundario !py-0.5 text-xs">Ya lo revisé</button></form>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {sinDestino.length > 0 && (
        <div className="tarjeta mb-4 border-orange-300 bg-orange-50 p-3 text-sm">
          <p className="mb-1 font-semibold text-orange-900">🚚 Animales movidos por el encargado sin indicar a dónde fueron:</p>
          <ul className="space-y-1">{sinDestino.map((d) => (
            <li key={`${d.campoId}-${d.fecha}`} className="flex flex-wrap items-center gap-2">
              <span><b>{d.campo}</b> · {fecha(new Date(`${d.fecha}T00:00:00Z`))}: {textoCant(d.pendientes)}</span>
              {puede && <Link className="text-marca-700 underline" href={`/ganaderia/stock?campo=${d.campoId}&tipo=TRASLADO&fecha=${d.fecha}&deParte=1#cargar`}>Indicar a dónde fueron</Link>}
            </li>
          ))}</ul>
        </div>
      )}

      <h2 className="mb-2 font-semibold">Stock de hoy por campo</h2>
      <div className="tarjeta mb-6 overflow-x-auto p-0">
        {!stocks.length ? <div className="p-4"><Vacio>No hay campos con ganado. Para sumar uno, asignale un encargado o un lote de uso ganadero en Campos y lotes; después cargá su stock inicial más abajo.</Vacio></div> : (
          <table className="tabla text-sm">
            <thead><tr><th>Campo</th>{cats.map((c) => <th key={c} className="text-right">{nombre(c)}</th>)}{hayNac && <th className="text-right" title="Nacidos todavía sin clasificar (hasta el próximo conteo)">Nacidos s/clasif.</th>}<th className="text-right">Total</th><th>Último control</th></tr></thead>
            <tbody>{stocks.map(({ c, ev }) => {
              const ult = [...ev.pasos].reverse().find((p) => p.que === "Conteo del encargado" || p.que === "Stock inicial");
              return (
                <tr key={c.id} className={c.id === campoId ? "bg-marca-50" : ""}>
                  <td><Link className="font-medium text-marca-700 hover:underline" href={`/ganaderia/stock?campo=${c.id}`}>{c.nombre}</Link>{c.encargado && <span className="block text-xs text-gray-500">{c.encargado.nombre}</span>}</td>
                  {cats.map((k) => <td key={k} className={`text-right tabular-nums ${(ev.stock[k] ?? 0) < 0 ? "font-semibold text-red-700" : ""}`}>{ev.stock[k] ? num(ev.stock[k]) : <span className="text-gray-300">0</span>}</td>)}
                  {hayNac && <td className="text-right tabular-nums">{ev.stock.NACIDOS ? num(ev.stock.NACIDOS) : <span className="text-gray-300">0</span>}</td>}
                  <td className="text-right font-semibold tabular-nums">{ev.tieneBase ? num(ev.total) : <span className="text-xs font-normal text-amber-700">sin stock inicial</span>}</td>
                  <td className="whitespace-nowrap text-xs">{ult ? <>{fecha(new Date(`${ult.fecha}T00:00:00Z`))} · {ult.que === "Stock inicial" ? "stock inicial" : ult.diferencia ? <Insignia color={ult.revisado ? "gray" : "red"}>{ult.diferencia > 0 ? "+" : ""}{ult.diferencia}{ult.revisado ? " revisado" : ""}</Insignia> : <Insignia color="green">conteo OK</Insignia>}</> : "—"}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </div>

      {puede && (
        <section id="cargar" className="tarjeta mb-6 scroll-mt-20 p-4">
          <h2 className="mb-2 font-semibold">Cargar stock inicial, compra, venta o traslado</h2>
          {(() => {
            const pend = sp.deParte === "1" ? sinDestino.find((d) => d.campoId === campoId && d.fecha === sp.fecha) : undefined;
            return <FormMovimiento key={pend ? `p-${pend.campoId}-${pend.fecha}-${pend.total}` : "f"} campos={todos} campoId={campoId ?? undefined} hoy={hoy} tipoInicial={sp.tipo} fechaInicial={sp.fecha && /^\d{4}-\d{2}-\d{2}$/.test(sp.fecha) ? sp.fecha : undefined} deParte={pend ? { texto: textoCant(pend.pendientes) } : undefined} />;
          })()}
        </section>
      )}

      {sel && (
        <>
          <h2 className="mb-2 font-semibold">Cómo fue cambiando el stock · {sel.c.nombre}</h2>
          <div className="tarjeta mb-6 overflow-x-auto p-0">
            {!sel.ev.pasos.length ? <div className="p-4"><Vacio>Todavía no hay movimientos ni partes de este campo.</Vacio></div> : (
              <table className="tabla text-sm">
                <thead><tr><th>Fecha</th><th>Qué pasó</th><th>Detalle</th><th className="text-right">Cambio</th><th className="text-right">Stock calculado</th><th className="text-right">Contó</th><th>Control</th>{puede && <th />}</tr></thead>
                <tbody>{[...sel.ev.pasos].reverse().map((p, i) => (
                  <tr key={i} className={p.anulado ? "opacity-50 line-through" : p.diferencia ? "bg-red-50" : ""}>
                    <td className="whitespace-nowrap">{fecha(new Date(`${p.fecha}T00:00:00Z`))}</td>
                    <td className="whitespace-nowrap">{p.que}</td>
                    <td className="text-xs">{p.detalle}</td>
                    <td className={`text-right tabular-nums ${p.cambio && p.cambio < 0 ? "text-red-700" : ""}`}>{p.cambio === null ? "" : `${p.cambio > 0 ? "+" : ""}${num(p.cambio)}`}</td>
                    <td className="text-right font-medium tabular-nums">{p.sinBase ? <span className="text-xs font-normal text-gray-500" title="Todavía no hay stock inicial">—</span> : p.esperado !== undefined ? num(p.esperado) : num(p.total)}</td>
                    <td className="text-right tabular-nums">{p.contado !== undefined ? num(p.contado) : ""}</td>
                    <td className="whitespace-nowrap text-xs">{p.diferencia === undefined ? "" : p.diferencia === 0 ? <Insignia color="green">OK</Insignia> : <Insignia color={p.revisado ? "gray" : "red"}>{p.diferencia > 0 ? "+" : ""}{p.diferencia} {p.revisado ? "revisado" : "revisar"}</Insignia>}</td>
                    {puede && (
                      <td className="text-right">
                        {p.movimientoId && !p.anulado && (
                          <details className="text-xs"><summary className="cursor-pointer text-red-700">Anular</summary>
                            <form action={anularMovimientoAccion.bind(null, p.movimientoId, sel.c.id)} className="mt-1 flex gap-1"><input name="motivo" required placeholder="Motivo" className="input !py-1 text-xs" /><button className="btn-peligro !py-1 text-xs">Anular</button></form>
                          </details>
                        )}
                        {p.diferencia && !p.revisado ? <form action={marcarRevisadoAccion.bind(null, p.parteId!)}><button className="btn-secundario !py-0.5 text-xs">Ya lo revisé</button></form> : null}
                      </td>
                    )}
                  </tr>
                ))}</tbody>
              </table>
            )}
          </div>
          <p className="mb-6 text-xs text-gray-500">El conteo del encargado se compara por el total: que pasen animales de una categoría a otra está bien; si el total no da, queda marcado en rojo para revisar. Los nacidos quedan sin clasificar hasta el próximo conteo. Lo que falta resta del stock (si aparece, el conteo lo muestra).</p>
        </>
      )}
    </>
  );
}
