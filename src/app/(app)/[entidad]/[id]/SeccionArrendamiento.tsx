import Link from "next/link";
import { prisma } from "@/lib/db";
import { tienePermiso } from "@/lib/auth-core";
import { FormRapido } from "@/components/FormRapido";
import { Insignia } from "@/components/ui";
import { ciclosDisponibles, costoCampoEnCiclo, describirContrato, separarGanaderia, unidadContrato } from "@/lib/agro/arrendamiento";
import { cicloActual } from "@/lib/agro/importarCampos";
import { fecha, num, pesosEnteros, dolaresEnteros } from "@/lib/formato";
import { anularPagoArrendamientoAccion, registrarPagoArrendamientoAccion } from "../../costos-campos/acciones";

/** Arrendamiento del campo (FB-080): contrato, costo de la campaña, cómo se reparte entre los lotes y pagos. */
export async function SeccionArrendamiento({ campoId, ciclo: cicloPedido, permisos }: { campoId: number; ciclo?: string; permisos: string[] }) {
  const ciclos = await ciclosDisponibles();
  const actual = cicloActual();
  const ciclo = cicloPedido && /^\d{4}\/\d{4}$/.test(cicloPedido) ? cicloPedido : ciclos.includes(actual) ? actual : ciclos[0] ?? actual;
  const [{ campo, costo, reparto }, pagos] = await Promise.all([
    costoCampoEnCiclo(campoId, ciclo),
    prisma.pagoArrendamiento.findMany({ where: { campoId, ciclo }, orderBy: [{ fecha: "asc" }, { id: "asc" }] }),
  ]);
  const puede = tienePermiso({ permisos }, "campos.editar");
  const c = costo.contrato;
  const alquilado = campo.tenencia === "ALQUILADO";
  const sep = separarGanaderia(reparto);
  const mixto = !!costo.ganadero;
  const cg = costo.ganadero?.contrato ?? null;
  const etiquetaCantidad = (k: NonNullable<typeof c>) => (k.forma === "MONTO_HA" ? `Importe (${k.moneda === "USD" ? "USD" : "$"})` : k.forma === "GRANO_HA" ? "Quintales" : "Kilos de carne");
  const ambos = (ars: { toString(): string }, usd: { toString(): string } | null) => <>{pesosEnteros(ars.toString())} <span className="text-gray-500">· {usd === null ? "US$ —" : dolaresEnteros(usd.toString())}</span></>;

  return (
    <section className="tarjeta mb-5 p-4 md:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">{alquilado ? "Arrendamiento" : "Valor estimado del campo"} · campaña {ciclo}</h2>
        <Link href={`/costos-campos?ciclo=${encodeURIComponent(ciclo)}`} className="text-sm text-marca-700 hover:underline">Ver costos de todos los campos →</Link>
      </div>
      {costo.ganadero ? (
        // FB-178: campo mixto: cada parte con su contrato, sus ha y sus pagos
        <div className="mb-3 space-y-2 text-sm">
          {([["Agrícola", costo.agricola!], ["Ganadera", costo.ganadero]] as const).map(([titulo, k]) => (
            <div key={titulo} className="grid gap-3 rounded-md border border-gray-100 p-2 sm:grid-cols-3">
              <div><span className="etiqueta">Contrato · parte {titulo.toLowerCase()}</span>
                {k.contrato ? <><p className="font-medium">{describirContrato(k.contrato)}{!alquilado && <span className="ml-1"><Insignia color="green">estimado</Insignia></span>}</p><p className="text-xs text-gray-600">{num(k.haBase.toString())} ha → {num(k.cantidad.toString())} {unidadContrato(k.contrato)} por campaña</p></> : <p className="text-orange-700">⚠ {k.error}</p>}
              </div>
              <div><span className="etiqueta">Costo de la campaña</span><p className="font-semibold">{ambos(k.total.ars, k.total.usd)}</p>{k.contrato && k.error && <p className="text-xs text-red-700">{k.error}</p>}</div>
              {alquilado && k.contrato && <div><span className="etiqueta">Pagado / falta</span><p>{ambos(k.pagado.ars, k.pagado.usd)}</p><p className="text-xs text-gray-600">{k.pendiente.cantidad.gt(0) ? `Falta ${num(k.pendiente.cantidad.toString())} ${unidadContrato(k.contrato)}${k.pendiente.fecha ? ` (valuado al ${fecha(k.pendiente.fecha)})` : ""}` : "Pagado completo"}</p></div>}
            </div>
          ))}
          <p className="text-xs text-gray-600">Campo completo: <span className="font-semibold">{ambos(costo.total.ars, costo.total.usd)}</span>. La parte agrícola se reparte entre los cultivos; la ganadera va a la ganadería (se lleva aparte).</p>
        </div>
      ) : !c ? (
        <p className="text-sm text-orange-700">⚠ {costo.error} (sección «Arrendamiento»: forma, valor por ha y, según la forma, la moneda o el grano).</p>
      ) : (
        <div className="mb-3 grid gap-3 text-sm sm:grid-cols-3">
          <div><span className="etiqueta">Contrato</span><p className="font-medium">{describirContrato(c)}{!alquilado && <span className="ml-1"><Insignia color="green">estimado</Insignia></span>}</p><p className="text-xs text-gray-600">{num(costo.haBase.toString())} ha → {num(costo.cantidad.toString())} {unidadContrato(c)} por campaña</p></div>
          <div><span className="etiqueta">Costo de la campaña</span><p className="font-semibold">{ambos(costo.total.ars, costo.total.usd)}</p>{costo.error && <p className="text-xs text-red-700">{costo.error}</p>}</div>
          {alquilado && <div><span className="etiqueta">Pagado / falta</span><p>{ambos(costo.pagado.ars, costo.pagado.usd)}</p><p className="text-xs text-gray-600">{costo.pendiente.cantidad.gt(0) ? `Falta ${num(costo.pendiente.cantidad.toString())} ${unidadContrato(c)}${costo.pendiente.fecha ? ` (valuado al ${fecha(costo.pendiente.fecha)})` : ""}` : "Pagado completo"}</p></div>}
        </div>
      )}

      {reparto.lotes.length > 0 && (
        <div className="mb-3 overflow-x-auto">
          <table className="tabla">
            <thead><tr><th>Lote</th><th>Uso en {ciclo}</th><th className="text-right">Ha</th><th className="text-right">% del costo</th><th className="text-right">Costo asignado</th></tr></thead>
            <tbody>
              {reparto.lotes.flatMap((l) => l.usos.filter((u) => u.tipo === "CULTIVO").map((u) => (
                <tr key={u.clave}><td>{l.lote}</td><td>{u.tipo === "GANADO" ? "Ganadería" : u.etiqueta}</td><td className="text-right">{num(u.ha.toString())}</td><td className="text-right">{num(u.pct.toString())} %</td><td className="text-right">{ambos(u.costo.ars, u.costo.usd)}</td></tr>
              )))}
            </tbody>
          </table>
          {sep.ganaderia.ha.gt(0) && <p className="mt-1 text-xs text-amber-800">Ganadería: {num(sep.ganaderia.ha.toString())} ha · {pesosEnteros(sep.ganaderia.costo.ars.toString())} del costo del campo{reparto.mixto ? " (parte ganadera del contrato)" : ""}, se lleva aparte (no entra en el costo agrícola).</p>}
          <p className="mt-1 text-xs text-gray-600">Usadas {num(reparto.haUsadas.toString())} ha{reparto.haSinUsar.gt(0) ? ` · sin usar${reparto.mixto ? " (agrícolas)" : ""} ${num(reparto.haSinUsar.toString())} ha (${pesosEnteros(reparto.costoSinUso.ars.toString())}), repartido entre los usos según su %` : ""}.</p>
        </div>
      )}
      {!reparto.lotes.length && <p className="mb-3 text-sm text-gray-500">Sin lotes en uso en {ciclo}. Cargalos con <Link className="underline" href="/importar/lotes">Importar lotes por campaña</Link>.</p>}

      {alquilado && (
        <div>
          <h3 className="mb-1 text-sm font-semibold text-marca-800">Pagos del arrendamiento ({ciclo})</h3>
          {pagos.length === 0 ? <p className="mb-2 text-sm text-gray-500">Todavía no hay pagos en esta campaña.</p> : (
            <div className="mb-2 overflow-x-auto">
              <table className="tabla">
                <thead><tr><th>Fecha</th>{mixto && <th>Parte</th>}<th className="text-right">Cantidad</th><th className="text-right">Precio usado</th><th className="text-right">Dólar</th><th className="text-right">Pesos</th><th className="text-right">Dólares</th><th>Observaciones</th><th></th></tr></thead>
                <tbody>
                  {pagos.map((p) => (
                    <tr key={p.id} className={p.anulado ? "text-gray-400 line-through" : ""}>
                      <td>{fecha(p.fecha)}</td>
                      {mixto && <td>{p.parte === "GANADERO" ? "Ganadera" : "Agrícola"}</td>}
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
          {puede && (c || cg) && (
            <div className="rounded-md border border-dashed border-marca-300 p-3">
              <p className="mb-2 text-sm font-medium text-marca-800">+ Registrar pago{mixto ? "" : c ? ` (${unidadContrato(c)})` : ""}</p>
              <FormRapido accion={registrarPagoArrendamientoAccion.bind(null, campoId, ciclo)} boton="Registrar pago" campos={[
                ...(mixto ? [{ nombre: "parte", etiqueta: "Parte del contrato", tipo: "opcion" as const, requerido: true, ancho: "w-56", opciones: [
                  ...(c ? [{ valor: "AGRICOLA", etiqueta: `Agrícola (${unidadContrato(c)})` }] : []),
                  ...(cg ? [{ valor: "GANADERO", etiqueta: `Ganadera (${unidadContrato(cg)})` }] : []),
                ] }] : []),
                { nombre: "fecha", etiqueta: "Fecha del pago", tipo: "fecha", requerido: true, valor: new Date().toISOString().slice(0, 10), ancho: "w-40" },
                { nombre: "cantidad", etiqueta: mixto ? "Cantidad (en la unidad de esa parte)" : etiquetaCantidad(c!), tipo: "numero", requerido: true, ancho: mixto ? "w-56" : "w-36" },
                { nombre: "observaciones", etiqueta: "Observaciones", ancho: "w-64" },
              ]} />
              <p className="mt-1 text-xs text-gray-500">Se valúa con la cotización de ese día (o del último día hábil anterior){(c?.forma === "GRANO_HA" || cg?.forma === "GRANO_HA") ? ": quintales × pizarra de Rosario ÷ 10" : ""}.</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
