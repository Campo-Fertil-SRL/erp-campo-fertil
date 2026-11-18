import Link from "next/link";
import { prisma } from "@/lib/db";
import { tienePermiso } from "@/lib/auth-core";
import { FormRapido } from "@/components/FormRapido";
import { ciclosDisponibles, contratoDe, costoCampoEnCiclo, describirContrato, unidadContrato, USOS_CONTRATO } from "@/lib/agro/arrendamiento";
import { cicloActual } from "@/lib/agro/importarCampos";
import { razonesSociales, rsEfectiva } from "@/lib/razonesSociales";
import { fecha, num, pesosEnteros, dolaresEnteros } from "@/lib/formato";
import { anularPagoArrendamientoAccion, guardarContratoAccion, quitarContratoAccion, registrarPagoArrendamientoAccion } from "../../costos-campos/acciones";
import { FormContrato, type ValoresContrato } from "./FormContrato";

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

/**
 * Arrendamiento del campo (FB-080, FB-178): sus contratos (uno o varios: arrendadores, usos y razones sociales), el
 * costo de la campaña y los pagos de cada contrato (el reparto por lote se ve en Costos por campaña).
 */
export async function SeccionArrendamiento({ campoId, ciclo: cicloPedido, contrato: contratoPedido, permisos }: { campoId: number; ciclo?: string; contrato?: string; permisos: string[] }) {
  const ciclos = await ciclosDisponibles();
  const actual = cicloActual();
  const ciclo = cicloPedido && /^\d{4}\/\d{4}$/.test(cicloPedido) ? cicloPedido : ciclos.includes(actual) ? actual : ciclos[0] ?? actual;
  const rss = await razonesSociales();
  const [{ campo, costo }, pagos] = await Promise.all([
    costoCampoEnCiclo(campoId, ciclo, undefined, new Date(), { predeterminada: rss.predeterminada }),
    prisma.pagoArrendamiento.findMany({ where: { campoId, ciclo }, orderBy: [{ fecha: "asc" }, { id: "asc" }], include: { contrato: { select: { arrendador: true, uso: true } } } }),
  ]);
  const puede = tienePermiso({ permisos }, "campos.editar");
  const alquilado = campo.tenencia === "ALQUILADO";
  const ambos = (ars: { toString(): string }, usd: { toString(): string } | null) => <>{pesosEnteros(ars.toString())} <span className="text-gray-500">· {usd === null ? "US$ —" : dolaresEnteros(usd.toString())}</span></>;
  const nombreRs = (id: number | null) => rss.lista.find((r) => r.id === rsEfectiva(id, rss.predeterminada))?.nombre ?? "—";
  const varias = rss.lista.length > 1;
  const editando = contratoPedido && /^\d+$/.test(contratoPedido) ? campo.contratos.find((k) => k.id === Number(contratoPedido)) ?? null : null;
  const base = `/campos/${campoId}?ciclo=${encodeURIComponent(ciclo)}`;
  const inicial: ValoresContrato = editando
    ? { razonSocialId: editando.razonSocialId ? String(editando.razonSocialId) : "", arrendador: editando.arrendador ?? "", uso: editando.uso, hectareas: editando.hectareas?.toString() ?? "", forma: editando.forma, moneda: editando.moneda ?? "", grano: editando.grano ?? "", valorHa: editando.valorHa.toString(), referencia: editando.referencia ?? "", inicio: iso(editando.inicio), vencimiento: iso(editando.vencimiento), observaciones: editando.observaciones ?? "" }
    : { razonSocialId: "", arrendador: campo.contratos.length ? "" : (alquilado ? campo.propietario ?? "" : ""), uso: "TODOS", hectareas: "", forma: "", moneda: "", grano: "", valorHa: "", referencia: "", inicio: "", vencimiento: "", observaciones: "" };
  const etiquetaContrato = (k: { arrendador: string | null; uso: string }) => `${k.arrendador || "Sin arrendador"} · ${USOS_CONTRATO[k.uso as keyof typeof USOS_CONTRATO] ?? k.uso}`;
  const conValor = campo.contratos.filter((k) => contratoDe(k));

  return (
    <section className="tarjeta mb-5 p-4 md:p-5" id="contratos">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">{alquilado ? "Contratos de arrendamiento" : "Valor estimado del campo"} · campaña {ciclo}</h2>
        <Link href={`/costos-campos?ciclo=${encodeURIComponent(ciclo)}`} className="text-sm text-marca-700 hover:underline">Ver costos de todos los campos →</Link>
      </div>

      {!campo.contratos.length ? (
        <p className="mb-3 text-sm text-orange-700">⚠ Falta cargar el {alquilado ? "contrato de arrendamiento" : "valor estimado (como si se alquilara)"}. Agregalo abajo.</p>
      ) : (
        <div className="mb-3 overflow-x-auto">
          <table className="tabla">
            <thead><tr>{alquilado && <th>Arrendador</th>}<th>Uso</th>{alquilado && varias && <th>Imputa a</th>}<th className="text-right">Ha</th><th>{alquilado ? "Contrato" : "Valor estimado"}</th><th className="text-right">Costo de la campaña</th>{alquilado && <th>Pagado / falta</th>}{alquilado && <th>Vigencia</th>}{puede && <th></th>}</tr></thead>
            <tbody>
              {campo.contratos.map((k) => {
                const c = costo.contratos.find((x) => x.id === k.id)?.costo ?? null;
                const ct = contratoDe(k);
                return (
                  <tr key={k.id} className={editando?.id === k.id ? "bg-marca-50" : ""}>
                    {alquilado && <td>{k.arrendador || <span className="text-gray-400">—</span>}{k.referencia && <div className="text-xs text-gray-500">{k.referencia}</div>}</td>}
                    <td>{USOS_CONTRATO[k.uso as keyof typeof USOS_CONTRATO] ?? k.uso}</td>
                    {alquilado && varias && <td>{nombreRs(k.razonSocialId)}</td>}
                    <td className="text-right">{k.hectareas ? num(k.hectareas.toString()) : <span className="text-gray-500">todo el campo{c ? ` (${num(c.haBase.toString())})` : ""}</span>}</td>
                    <td>{ct ? describirContrato(ct) : <span className="text-orange-700">incompleto</span>}{c && ct && <div className="text-xs text-gray-500">{ct.forma === "PCT_COSECHA" ? `$ ${num(c.cantidad.toString())} por la cosecha de la campaña` : `${num(c.cantidad.toString())} ${unidadContrato(ct)} por campaña`}</div>}{c?.nota && <div className="text-xs text-amber-700">{c.nota}</div>}{c?.error && <div className="text-xs text-red-700">{c.error}</div>}</td>
                    <td className="text-right">{c ? ambos(c.total.ars, c.total.usd) : <span className="text-xs text-gray-500">no rige en {ciclo}</span>}{c?.error && <div className="text-xs text-red-700">{c.error}</div>}</td>
                    {alquilado && <td className="text-xs">{c && ct ? <>{ambos(c.pagado.ars, c.pagado.usd)}<div className="text-gray-600">{c.pendiente.cantidad.gt(0) ? `Falta ${num(c.pendiente.cantidad.toString())} ${unidadContrato(ct)}${c.pendiente.fecha ? ` (valuado al ${fecha(c.pendiente.fecha)})` : ""}` : "Pagado completo"}</div></> : "—"}</td>}
                    {alquilado && <td className="whitespace-nowrap text-xs">{k.inicio || k.vencimiento ? `${k.inicio ? fecha(k.inicio) : "…"} → ${k.vencimiento ? fecha(k.vencimiento) : "…"}` : "—"}</td>}
                    {puede && <td className="whitespace-nowrap text-xs">
                      <Link href={`${base}&contrato=${k.id}#contratos`} className="text-marca-700 hover:underline">Editar</Link>
                      <form action={quitarContratoAccion.bind(null, k.id, campoId)} className="ml-2 inline"><button className="text-red-700 hover:underline">Quitar</button></form>
                    </td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-1 text-sm">Costo del campo en {ciclo}: <span className="font-semibold">{ambos(costo.total.ars, costo.total.usd)}</span>{costo.error && <span className="ml-2 text-xs text-red-700">{costo.error}</span>}</p>
        </div>
      )}

      {puede && (
        <details className="mb-4 rounded-md border border-dashed border-marca-300 p-3" open={!!editando || !campo.contratos.length}>
          <summary className="cursor-pointer text-sm font-medium text-marca-800">{editando ? `Editar ${alquilado ? `contrato: ${etiquetaContrato(editando)}` : "valor estimado"}` : alquilado ? "+ Agregar contrato" : "+ Agregar valor estimado"}</summary>
          <div className="mt-3">
            <FormContrato key={editando?.id ?? "nuevo"} accion={guardarContratoAccion.bind(null, campoId, editando?.id ?? null)} inicial={inicial} editando={!!editando} cancelarHref={`${base}#contratos`}
              razones={rss.lista.map((r) => ({ valor: String(r.id), etiqueta: r.nombre }))} propio={!alquilado} />
            {!alquilado ? <p className="mt-2 text-xs text-gray-500">Campo propio: el valor estimado (como si se alquilara) se reparte entre los lotes según el uso. «Campo entero» se reparte entre todos los usos; «Agricultura», solo entre los cultivos; «Ganadería» va a la ganadería. Se puede cargar uno por uso.</p> : <p className="mt-2 text-xs text-gray-500">Un campo puede tener varios contratos: por arrendador (cada uno con sus hectáreas), por uso (agricultura / ganadería) y a nombre de distintas razones sociales. «Campo entero» se reparte entre todos los usos; «Agricultura», solo entre los cultivos; «Ganadería» va a la ganadería, que se lleva aparte.</p>}
          </div>
        </details>
      )}

      {alquilado && (
        <div>
          <h3 className="mb-1 text-sm font-semibold text-marca-800">Pagos del arrendamiento ({ciclo})</h3>
          {pagos.length === 0 ? <p className="mb-2 text-sm text-gray-500">Todavía no hay pagos en esta campaña.</p> : (
            <div className="mb-2 overflow-x-auto">
              <table className="tabla">
                <thead><tr><th>Fecha</th>{campo.contratos.length > 1 && <th>Contrato</th>}<th className="text-right">Cantidad</th><th className="text-right">Precio usado</th><th className="text-right">Dólar</th><th className="text-right">Pesos</th><th className="text-right">Dólares</th><th>Observaciones</th><th></th></tr></thead>
                <tbody>
                  {pagos.map((p) => (
                    <tr key={p.id} className={p.anulado ? "text-gray-400 line-through" : ""}>
                      <td>{fecha(p.fecha)}</td>
                      {campo.contratos.length > 1 && <td className="text-xs">{p.contrato ? etiquetaContrato(p.contrato) : "—"}</td>}
                      <td className="text-right">{num(p.cantidad.toString())} {unidadContrato({ forma: p.forma as "MONTO_HA", moneda: p.moneda as "ARS" | "USD" | null, grano: p.grano as "SOJA" | null })}</td>
                      <td className="text-right">{p.precioUnitario ? `${pesosEnteros(p.precioUnitario.toString())}${p.forma === "GRANO_HA" ? "/t" : "/kg"}` : "—"}</td>
                      <td className="text-right">{num(p.cotizacionDolar.toString())}</td>
                      <td className="text-right">{pesosEnteros(p.importeArs.toString())}</td>
                      <td className="text-right">{dolaresEnteros(p.importeUsd.toString())}</td>
                      <td className="text-xs">{p.observaciones ?? ""}{p.anulado ? " (anulado)" : ""}</td>
                      <td>{puede && !p.anulado && <form action={anularPagoArrendamientoAccion.bind(null, p.id, campoId)}><button className="text-xs text-red-700 hover:underline">Anular</button></form>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {puede && conValor.length > 0 && (
            <div className="rounded-md border border-dashed border-marca-300 p-3">
              <p className="mb-2 text-sm font-medium text-marca-800">+ Registrar pago</p>
              <FormRapido accion={registrarPagoArrendamientoAccion.bind(null, campoId, ciclo)} boton="Registrar pago" campos={[
                ...(campo.contratos.length > 1 ? [{ nombre: "contratoId", etiqueta: "Contrato", tipo: "opcion" as const, requerido: true, ancho: "w-72", opciones: conValor.map((k) => ({ valor: String(k.id), etiqueta: `${etiquetaContrato(k)} (${unidadContrato(contratoDe(k)!)})` })) }] : []),
                { nombre: "fecha", etiqueta: "Fecha del pago", tipo: "fecha", requerido: true, valor: new Date().toISOString().slice(0, 10), ancho: "w-40" },
                { nombre: "cantidad", etiqueta: campo.contratos.length > 1 ? "Cantidad (en la unidad del contrato)" : `Cantidad (${unidadContrato(contratoDe(conValor[0])!)})`, tipo: "numero", requerido: true, ancho: "w-60" },
                { nombre: "observaciones", etiqueta: "Observaciones", ancho: "w-64" },
              ]} />
              <p className="mt-1 text-xs text-gray-500">Se valúa con la cotización de ese día (o del último día hábil anterior); los quintales, con la pizarra de Rosario ÷ 10.</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
