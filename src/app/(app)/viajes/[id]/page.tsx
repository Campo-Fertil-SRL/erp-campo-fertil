import { nombreComprobante } from "@/lib/finanzas/calculos";
import Link from "next/link";
import { parametroNumero } from "@/lib/viajes/consultas";
import { conIva, alicuotaFletero } from "@/lib/viajes/iva";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ESTADOS_CERRADOS, ESTADOS_VIAJE, RETORNO, diferenciaToneladas, infoEstado, numeroViaje, puedeTransicionar, resultadoViaje, toneladasLiquidables, type EstadoViaje } from "@/lib/viajes/calculos";
import { includeViaje } from "@/lib/viajes/consultas";
import { tn, fecha, fechaHora, num, pesos } from "@/lib/formato";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { HistorialAuditoria } from "@/components/HistorialAuditoria";
import { AccionesEstado } from "../AccionesEstado";
import { FormGasto } from "../FormGasto";
import { agregarGastoAccion, anularGastoAccion, cambiarEstadoAccion, marcarRetornoAccion } from "../acciones";

const MOD: Record<string, string> = { POR_TONELADA: "por tonelada", POR_KM: "por km", POR_VIAJE: "por viaje", TONELADA: "por tonelada", FACTURACION: "% de la facturación", VIAJE: "por viaje", KM: "por km" };
const tarifa = (modalidad: string | null, valor: { toString(): string } | null) =>
  !modalidad || valor == null ? "sin tarifa" : modalidad === "FACTURACION" ? `${num(valor.toString())} % de la facturación` : `${pesos(valor.toString())} ${MOD[modalidad] ?? ""}`;
const TIPO_GASTO: Record<string, string> = { PEAJE: "Peaje", VIATICO: "Viático", OTRO: "Otro" };
const MSG: Record<string, string> = { creado: "Viaje creado.", editado: "Cambios guardados.", retorno: "Retorno actualizado." };

function Dato({ t, children }: { t: string; children: React.ReactNode }) {
  return <div><p className="text-xs text-gray-500">{t}</p><p className="font-medium">{children}</p></div>;
}

export default async function DetalleViaje({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const u = await requerirPermisoPagina("viajes.ver");
  const id = Number((await params).id);
  const v = Number.isInteger(id)
    ? await prisma.viaje.findUnique({
        where: { id },
        include: {
          ...includeViaje, tarifa: true, factura: { select: { id: true, tipo: true, letra: true, puntoVenta: true, numero: true } },
          gastos: { orderBy: { fecha: "asc" } },
          cargasCombustible: { where: { activo: true }, orderBy: { fecha: "asc" } },
          historial: { include: { usuario: { select: { nombre: true } } }, orderBy: { fecha: "asc" } },
          viajeIda: { include: { destino: true } },
          cosecha: { include: { siembra: true } },
          comisionRegla: true,
          liquidacion: true,
          transportista: true,
          viajeRetorno: { include: { gastos: true, destino: true } },
        },
      })
    : null;
  if (!v) notFound();
  const ok = (await searchParams).ok;
  const ivaFletes = await parametroNumero("IVA_FLETES", 21);
  const ivaCliente = conIva(v.importe, ivaFletes);
  const ivaFletero = conIva(v.fleteroImporte, alicuotaFletero(v.transportista?.condicionFiscal, ivaFletes));
  const e = infoEstado(v.estado);
  const cerrado = ESTADOS_CERRADOS.includes(v.estado as EstadoViaje);
  const puedeEditar = tienePermiso(u, "viajes.editar");
  const siguientes = ESTADOS_VIAJE.filter((x) => x.codigo !== "CANCELADO" && puedeTransicionar(v.estado, x.codigo)).map((x) => ({ codigo: x.codigo, nombre: x.nombre }));
  const combustible = v.cargasCombustible.reduce((a, c) => a + Number(c.importe), 0);
  const res = resultadoViaje(v, v.gastos, combustible);

  const dif = diferenciaToneladas(v.toneladas, v.toneladasDestino);
  const tnBase = toneladasLiquidables(v.toneladas, v.toneladasDestino);
  const retorno = RETORNO[v.retornoEstado as keyof typeof RETORNO];

  return (
    <>
      <Encabezado titulo={`Viaje ${numeroViaje(v.numero)}`} subtitulo={`${fecha(v.fecha)} · ${v.cliente.razonSocial}`} volver="/viajes">
        <Insignia color={e.color}>{e.nombre}</Insignia>
        {puedeEditar && !cerrado && <Link href={`/viajes/${id}/editar`} className="btn-secundario">Editar</Link>}
      </Encabezado>
      {ok && MSG[ok] && <Aviso>{MSG[ok]}</Aviso>}
      {cerrado && <Aviso tipo="info">Viaje {e.nombre.toLowerCase()}: sus datos y tarifas ya no se editan (solo se pueden agregar gastos si no está cancelado). Si después cargás o cambiás el % de comisión del chofer, se recalcula desde su liquidación en Borrador con «Actualizar montos».</Aviso>}

      {puedeEditar && !cerrado && (
        <section className="tarjeta mb-5 p-4">
          <h2 className="mb-2 text-sm font-semibold">Avanzar el viaje</h2>
          <AccionesEstado accion={cambiarEstadoAccion.bind(null, id)} siguientes={siguientes} puedeCancelar={tienePermiso(u, "viajes.anular")} toneladas={v.toneladas?.toString() ?? ""} toneladasDestino={v.toneladasDestino?.toString() ?? ""} />
          <p className="mt-2 text-xs text-gray-500">Cada cambio queda en el historial y actualiza automáticamente el estado del camión y del acoplado.</p>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <section className="tarjeta p-4 lg:col-span-2">
          <h2 className="mb-3 text-sm font-semibold">Datos del viaje</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Dato t="Origen">{v.origen.nombre}</Dato>
            <Dato t="Destino">{v.destino.nombre}</Dato>
            <Dato t="Producto">{v.producto?.nombre ?? "—"}</Dato>
            <Dato t="CTG / N° de remito">{v.cartaPorte ?? "—"}</Dato>
            <Dato t="Toneladas en origen">{tn(v.toneladas)}</Dato>
            <Dato t="Toneladas en destino">{tn(v.toneladasDestino)}</Dato>
            <Dato t="Diferencia destino − origen">{dif ? <span className={dif.diferencia.isNegative() ? "text-red-700" : ""}>{tn(dif.diferencia.toString())} t</span> : "—"}</Dato>
            {v.tipoTransporte === "CONTRATADO" ? (
              <Dato t="Equipo de tercero · fletero">{v.transportista?.razonSocial ?? "—"}</Dato>
            ) : (
              <>
                <Dato t="Equipo">{v.unidad ? <Link className="text-marca-700 hover:underline" href={`/unidades/${v.unidad.id}`}>{v.unidad.nombre}</Link> : "—"}</Dato>
                <Dato t="Tractor + acoplado">{v.camion ? <Link className="text-marca-700 hover:underline" href={`/camiones/${v.camion.id}`}>{v.camion.patente ?? v.camion.interno}</Link> : "—"}{v.acoplado && <> + <Link className="text-marca-700 hover:underline" href={`/acoplados/${v.acoplado.id}`}>{v.acoplado.patente ?? v.acoplado.interno}</Link></>}</Dato>
                <Dato t="Chofer">{v.chofer ? <Link className="text-marca-700 hover:underline" href={`/choferes/${v.chofer.id}`}>{v.chofer.apellido}, {v.chofer.nombre}</Link> : "—"}</Dato>
              </>
            )}
            <Dato t="Facturación">{v.factura ? <Link className="text-marca-700 hover:underline" href={`/facturas/${v.factura.id}`}>{nombreComprobante(v.factura)}</Link> : v.estado === "FINALIZADO" && Number(v.importe) > 0 ? <Link className="text-marca-700 hover:underline" href={`/facturas/nueva?cliente=${v.clienteId}`}>Sin facturar · facturar</Link> : "—"}</Dato>
            <Dato t="Mercadería">{v.mercaderiaPropia ? <>Propia · campo {v.campo ? <Link className="text-marca-700 hover:underline" href={`/campos/${v.campo.id}`}>{v.campo.nombre}</Link> : "—"}</> : "De terceros"}</Dato>
            {v.cosecha && <Dato t="Cosecha transportada"><Link className="text-marca-700 hover:underline" href={`/siembras/${v.cosecha.siembraId}`}>{v.cosecha.siembra.nombre}</Link></Dato>}
          </div>
          {v.observaciones && <p className="mt-3 text-sm text-gray-600">{v.observaciones}</p>}
        </section>

        <section className="tarjeta p-4">
          <h2 className="mb-3 text-sm font-semibold">Resultado económico</h2>
          <table className="w-full text-sm">
            <tbody>
              <tr><td>Facturación al cliente <span className="text-xs text-gray-500">(neta, sin IVA)</span></td><td className="text-right font-medium">{pesos(res.ingreso)}</td></tr>
              <tr><td colSpan={2} className="pb-2 text-xs text-gray-500">Tarifa cliente: {v.importeManual ? "importe manual" : tarifa(v.tarifaModalidad, v.tarifaValor)} · <b>Total al cliente con IVA {num(ivaCliente.alicuota)} %: {pesos(ivaCliente.total)}</b> (IVA {pesos(ivaCliente.iva)})</td></tr>
              {v.tipoTransporte === "CONTRATADO" ? (
                <>
                  <tr><td>− Fletero <span className="text-xs text-gray-500">(neto, sin IVA)</span></td><td className="text-right">{pesos(res.fletero)}</td></tr>
                  <tr><td colSpan={2} className="pb-1 text-xs text-gray-500">Tarifa fletero: {tarifa(v.fleteroModalidad, v.fleteroValor)} · <b>{ivaFletero.alicuota ? `Total a pagar al fletero con IVA ${num(ivaFletero.alicuota)} %: ${pesos(ivaFletero.total)}` : `Total a pagar al fletero: ${pesos(ivaFletero.total)} (no factura IVA)`}</b></td></tr>
                </>
              ) : (
                <>
                  <tr><td>− Chofer</td><td className="text-right">{pesos(res.comision)}</td></tr>
                  <tr><td colSpan={2} className="pb-1 text-xs text-gray-500">Calculada sobre la facturación neta (sin IVA). Tarifa chofer: {tarifa(v.comisionBase ?? (v.comisionPorcentaje ? "FACTURACION" : null), v.comisionValor ?? v.comisionPorcentaje)}{v.liquidacion ? <> · <Link className="text-marca-700 hover:underline" href={`/liquidaciones/${v.liquidacion.id}`}>liquidado en L-{String(v.liquidacion.numero).padStart(5, "0")}</Link></> : ""}</td></tr>
                </>
              )}
              <tr><td>− Peajes</td><td className="text-right">{pesos(res.peajes)}</td></tr>
              <tr><td>− Viáticos</td><td className="text-right">{pesos(res.viaticos)}</td></tr>
              <tr><td>− Otros gastos</td><td className="text-right">{pesos(res.otros)}</td></tr>
              <tr><td>− Combustible{v.cargasCombustible.length ? ` (${v.cargasCombustible.length} carga${v.cargasCombustible.length > 1 ? "s" : ""}, ${num(v.cargasCombustible.reduce((a, c) => a + Number(c.litros), 0))} l)` : ""}</td><td className="text-right">{pesos(res.combustible)}</td></tr>
              <tr className="border-t font-semibold"><td className="pt-1">Margen</td><td className={`pt-1 text-right ${res.margen.isNegative() ? "text-red-700" : "text-green-700"}`}>{pesos(res.margen)}{res.margenPorc ? ` (${num(res.margenPorc)} %)` : ""}</td></tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs text-gray-500">Las tarifas quedan guardadas en el viaje y se aplican sobre {tnBase ? `${tn(tnBase)} t` : "las toneladas"} ({v.toneladasDestino ? "descargadas en destino" : "de origen, hasta que se carguen las de destino"}).</p>
        </section>
      </div>

      <section className="tarjeta mt-5 p-4">
        <h2 className="mb-3 text-sm font-semibold">Gastos del viaje</h2>
        {v.gastos.length > 0 && (
          <table className="tabla mb-3">
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Detalle</th><th className="text-right">Importe</th><th></th></tr></thead>
            <tbody>
              {v.gastos.map((g) => (
                <tr key={g.id} className={g.anulado ? "line-through opacity-50" : ""}>
                  <td>{fecha(g.fecha)}</td><td>{TIPO_GASTO[g.tipo] ?? g.tipo}</td><td>{g.descripcion ?? "—"}</td><td className="text-right">{pesos(g.importe)}</td>
                  <td className="text-right">{!g.anulado && tienePermiso(u, "viajes.anular") && (
                    <form action={anularGastoAccion.bind(null, id, g.id)}><button className="text-xs text-red-700 hover:underline">Anular</button></form>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {puedeEditar && v.estado !== "CANCELADO" ? <FormGasto accion={agregarGastoAccion.bind(null, id)} /> : v.gastos.length === 0 && <p className="text-sm text-gray-500">Sin gastos.</p>}
      </section>

      <section className="tarjeta mt-5 p-4">
        <h2 className="mb-3 text-sm font-semibold">Retorno</h2>
        {v.viajeIda ? (
          <p className="text-sm">Este viaje es la <b>vuelta</b> de <Link className="text-marca-700 hover:underline" href={`/viajes/${v.viajeIda.id}`}>{numeroViaje(v.viajeIda.numero)}</Link> ({v.viajeIda.destino.nombre}).</p>
        ) : (
          <>
            <p className="mb-2 text-sm">
              {v.viajeRetorno ? <>Vuelta cargada: <Link className="text-marca-700 hover:underline" href={`/viajes/${v.viajeRetorno.id}`}>{numeroViaje(v.viajeRetorno.numero)}</Link> hacia {v.viajeRetorno.destino.nombre}</>
                : v.retornoEstado === "NO_APLICA" ? "Sin viaje de retorno cargado." : <Insignia color={retorno.color}>{retorno.nombre}</Insignia>}
            </p>
            {puedeEditar && !v.viajeRetorno && v.estado !== "CANCELADO" && (
              <div className="flex flex-wrap items-end gap-2">
                {tienePermiso(u, "viajes.crear") && <Link href={`/viajes/nuevo?retornoDe=${id}`} className="btn-primario">+ Cargar viaje de retorno</Link>}
                {v.retornoEstado === "PENDIENTE" && (
                  <form action={marcarRetornoAccion.bind(null, id)}><input type="hidden" name="retorno" value="SIN_RETORNO" /><button className="btn-secundario">Vuelve sin carga</button></form>
                )}
                {["VACIO", "SIN_RETORNO"].includes(v.retornoEstado) && (
                  <form action={marcarRetornoAccion.bind(null, id)}><input type="hidden" name="retorno" value="PENDIENTE" /><button className="btn-secundario">Volver a pendiente</button></form>
                )}
              </div>
            )}
            <p className="mt-2 text-xs text-gray-500">El retorno es un viaje más (con su cliente, carga y tarifas) que queda vinculado a este.</p>
          </>
        )}
      </section>

      <section className="tarjeta mt-5 p-4">
        <h2 className="mb-3 text-sm font-semibold">Historial de estados</h2>
        <ol className="space-y-1 text-sm">
          {v.historial.map((h) => (
            <li key={h.id} className="flex flex-wrap gap-2">
              <span className="w-40 text-gray-500">{fechaHora(h.fecha)}</span>
              <Insignia color={infoEstado(h.estado).color}>{infoEstado(h.estado).nombre}</Insignia>
              <span className="text-gray-600">{h.usuario?.nombre ?? ""}{h.observacion ? ` — ${h.observacion}` : ""}</span>
            </li>
          ))}
        </ol>
      </section>
      {tienePermiso(u, "auditoria.ver") && <HistorialAuditoria modulos={["viajes"]} registroId={id} />}
    </>
  );
}
