import { formatearCuit } from "@/lib/validaciones";
import { motivoNoEditable, viajesRepetidos } from "@/lib/viajes/servicio";
import { nombreComprobante } from "@/lib/finanzas/calculos";
import { TarifasViaje } from "./TarifasViaje";
import Link from "next/link";
import { parametroNumero } from "@/lib/viajes/consultas";
import { conIva, alicuotaFletero } from "@/lib/viajes/iva";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ESTADOS_CERRADOS, RETORNO, diferenciaToneladas, infoEstado, numeroViaje, type EstadoViaje } from "@/lib/viajes/calculos";
import { includeViaje } from "@/lib/viajes/consultas";
import { tn, fecha, fechaHora, num, pesos } from "@/lib/formato";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { HistorialAuditoria } from "@/components/HistorialAuditoria";
import { AccionesEstado } from "../AccionesEstado";
import { FormGasto } from "../FormGasto";
import { agregarGastoAccion, anularGastoAccion, anularViajesAccion, cambiarEstadoAccion, ingresoPlantaAccion, marcarRetornoAccion } from "../acciones";

const MOD: Record<string, string> = { POR_TONELADA: "por tonelada", POR_KM: "por km", POR_VIAJE: "por viaje", TONELADA: "por tonelada", FACTURACION: "% de la facturación", VIAJE: "por viaje", KM: "por km" };
const tarifa = (modalidad: string | null, valor: { toString(): string } | null) =>
  !modalidad || valor == null ? "sin tarifa" : modalidad === "FACTURACION" ? `${num(valor.toString())} % de la facturación` : `${pesos(valor.toString())} ${MOD[modalidad] ?? ""}`;
const TIPO_GASTO: Record<string, string> = { PEAJE: "Peaje", VIATICO: "Viático", CARGA_DESCARGA: "Carga y descarga", REPARACION: "Reparación en viaje", OTRO: "Otro" };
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
          lote: true,
          ...includeViaje, tarifa: true, factura: { select: { id: true, tipo: true, letra: true, puntoVenta: true, numero: true } },
          gastos: { orderBy: { fecha: "asc" } },
          cargasCombustible: { where: { activo: true }, orderBy: { fecha: "asc" } },
          historial: { include: { usuario: { select: { nombre: true } } }, orderBy: { fecha: "asc" } },
          ordenCarga: true, // FB-309
          viajeIda: { include: { destino: true } },
          cosecha: { include: { siembra: true } },
          comisionRegla: true,
          ingresoPlanta: { select: { id: true, numero: true, anulado: true } }, // FB-160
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
  const noEditable = await motivoNoEditable(prisma, v);
  const repe = v.cartaPorte && v.estado !== "CANCELADO" ? (await viajesRepetidos([v.id])).get(v.id) : undefined; // FB-323: se edita (también finalizado) hasta que se liquida
  const puedeEditar = tienePermiso(u, "viajes.editar");

  const dif = diferenciaToneladas(v.toneladas, v.toneladasDestino);
  const retorno = RETORNO[v.retornoEstado as keyof typeof RETORNO];

  return (
    <>
      <Encabezado titulo={`Viaje ${numeroViaje(v.numero)}`} subtitulo={`${fecha(v.fecha)} · ${v.aCompletar ? "cliente a completar" : v.cliente.razonSocial}`} volver="/viajes">
        <Insignia color={e.color}>{e.nombre}</Insignia>
        {/* FB-160: el ingreso a planta que trajo este viaje */}
        {v.ingresoPlanta && !v.ingresoPlanta.anulado ? <Link href={`/planta/${v.ingresoPlanta.id}`} className="btn-secundario">Ingreso a planta I-{String(v.ingresoPlanta.numero).padStart(5, "0")}</Link>
          : v.vaAPlanta && v.estado !== "CANCELADO" && tienePermiso(u, "planta.crear") && <Link href={`/planta/nuevo?viaje=${v.id}`} className="btn-secundario">Registrar ingreso en planta</Link>}
        {/* FB-167: «Ingreso en planta» se marca o se quita también con el viaje finalizado (no cambia importes) */}
        {v.estado !== "CANCELADO" && tienePermiso(u, "viajes.editar") && !(v.ingresoPlanta && !v.ingresoPlanta.anulado) && (
          <form action={ingresoPlantaAccion.bind(null, v.id)}><input type="hidden" name="marcar" value={v.vaAPlanta ? "" : "1"} /><button className="btn-secundario">{v.vaAPlanta ? "Quitar «Ingreso en planta»" : "Marcar «Ingreso en planta»"}</button></form>
        )}
        {puedeEditar && !noEditable && <Link href={`/viajes/${id}/editar`} className="btn-secundario">Editar</Link>}
      </Encabezado>
      {ok && MSG[ok] && <Aviso>{MSG[ok]}</Aviso>}
      {ok && !MSG[ok] && <Aviso tipo={ok.startsWith("Error") ? "error" : "ok"}>{ok}</Aviso>}
      {/* FB-309 */}
      {/* FB-329: CTG / remito repetido en otro viaje */}
      {repe && <Aviso tipo="error"><b>{repe.tipo === "CTG" ? "CTG repetida" : "Remito repetido"}:</b> el número {repe.numero} también está en {repe.otros.map((o, i) => <span key={o.id}>{i > 0 && ", "}<Link className="font-medium underline" href={`/viajes/${o.id}`}>{numeroViaje(o.numero)}</Link></span>)}. Corregí el número en el viaje que corresponda o anulá el que sobra.</Aviso>}
      {v.aCompletar && <Aviso tipo="info">Viaje creado desde la <b>orden de carga OC-{String(v.ordenCarga?.numero ?? 0).padStart(5, "0")}</b>{v.ordenCarga?.contratista ? ` (contratista: ${v.ordenCarga.contratista})` : ""}: está <b>a completar</b>. Tocá «Editar» y cargá el cliente, los kilos de origen, las tarifas y lo que falte; al guardarlo con el cliente real deja de estar a completar.</Aviso>}
      {v.cliente.interno && <Aviso tipo="info">Movimiento interno de la propia empresa: este viaje <b>no se factura</b> y su costo queda como gasto de movimiento interno.</Aviso>}
      {v.estado === "FINALIZADO" && !noEditable && <Aviso tipo="info">Viaje finalizado: se puede corregir con «Editar» hasta que entre en una liquidación{v.facturaId ? " (está facturado: no se puede cambiar el cliente ni el importe del flete)" : ""}.</Aviso>}
      {noEditable && <Aviso tipo="info">{noEditable}. Las tarifas se pueden corregir con «Modificar tarifas» hasta que se facture (cliente) o se liquide (chofer), y se pueden agregar gastos si no está cancelado. Si después cargás o cambiás el % de comisión del chofer, se recalcula desde su liquidación en Borrador con «Actualizar montos».</Aviso>}

      {!cerrado && v.viajeIdaId && v.estado === "PENDIENTE" && <Aviso tipo="info">Viaje de retorno <b>pendiente</b>: pasa a <b>En viaje</b> cuando se cargan las toneladas de origen (Editar), y se finaliza con las toneladas de descarga.</Aviso>}
      {!cerrado && <Aviso tipo="info">El estado es automático: con el equipo y el chofer (o el fletero) completos el viaje queda <b>En viaje</b>; al cargar las toneladas de descarga en destino (Editar) queda <b>Finalizado</b> y el camión y el acoplado vuelven a <b>Disponible</b>.</Aviso>}

      <div className="grid gap-5">
        <section className="tarjeta p-4">
          <h2 className="mb-3 text-sm font-semibold">Datos del viaje</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Dato t="Origen">{v.origen.nombre}</Dato>
            <Dato t="Destino">{v.destino.nombre}</Dato>
            <Dato t="Producto">{v.producto?.nombre ?? "—"}</Dato>
            <Dato t={v.movimientoInterno ? "RTO interno" : "CTG / N° de remito"}>{v.cartaPorte ?? "—"}</Dato>
            <Dato t="Tipo de viaje">{v.movimientoInterno ? "Movimiento interno (no se factura)" : "Viaje comercial"}{v.vaAPlanta && <span className="block text-xs text-gray-600">Ingreso en planta</span>}{v.aforo && <span className="block text-xs text-gray-600">Se afora{v.toneladasAforo ? ` a ${tn(v.toneladasAforo)} t (las tarifas por tonelada se calculan sobre ellas)` : ""}</span>}</Dato>
            <Dato t="Tarifa al chofer/fletero">{v.tarifaLlena === true ? "Tarifa llena" : v.tarifaLlena === false ? `${num(v.porcentajeTarifa)} % de la tarifa` : "Tarifa aparte"}</Dato>
            <Dato t="Km CTG/RTO">{v.kmCargados ?? "—"}</Dato>
            <Dato t="Km reales">{v.kmReales ?? "—"}</Dato>
            <Dato t="Toneladas en origen">{tn(v.toneladas)}</Dato>
            <Dato t="Toneladas en destino">{tn(v.toneladasDestino)}</Dato>
            <Dato t="Diferencia destino − origen">{dif ? <span className={dif.diferencia.isNegative() ? "text-red-700" : ""}>{tn(dif.diferencia.toString())} t</span> : "—"}</Dato>
            {v.tipoTransporte === "CONTRATADO" ? (
              <>
                <Dato t="Equipo de tercero · fletero">{v.transportista?.razonSocial ?? "—"}</Dato>
                {/* FB-303 */}
                <Dato t="Dominio (camión / acoplado)">{[v.fleteroDominio, v.fleteroAcoplado].filter(Boolean).join(" / ") || "—"}</Dato>
                <Dato t="Chofer del fletero">{v.fleteroChofer ?? "—"}{v.fleteroChoferCuil ? ` · CUIL ${formatearCuit(v.fleteroChoferCuil)}` : ""}</Dato>
              </>
            ) : (
              <>
                <Dato t="Equipo">{v.unidad ? <Link className="text-marca-700 hover:underline" href={`/unidades/${v.unidad.id}`}>{v.unidad.nombre}</Link> : "—"}</Dato>
                <Dato t="Tractor + acoplado">{v.camion ? <Link className="text-marca-700 hover:underline" href={`/camiones/${v.camion.id}`}>{v.camion.patente ?? v.camion.interno}</Link> : "—"}{v.acoplado && <> + <Link className="text-marca-700 hover:underline" href={`/acoplados/${v.acoplado.id}`}>{v.acoplado.patente ?? v.acoplado.interno}</Link></>}</Dato>
                <Dato t="Chofer">{v.chofer ? <Link className="text-marca-700 hover:underline" href={`/choferes/${v.chofer.id}`}>{v.chofer.apellido}, {v.chofer.nombre}</Link> : "—"}</Dato>
              </>
            )}
            {tienePermiso(u, "facturacion.ver") && <Dato t="Facturación">{v.factura ? <Link className="text-marca-700 hover:underline" href={`/facturas/${v.factura.id}`}>{nombreComprobante(v.factura)}</Link> : v.estado === "FINALIZADO" && Number(v.importe) > 0 ? <Link className="text-marca-700 hover:underline" href={`/facturas/nueva?cliente=${v.clienteId}`}>Sin facturar · facturar</Link> : "—"}</Dato>}
            <Dato t="Facturación al cliente">{pesos(v.importe)} <span className="text-xs text-gray-500">neto sin IVA</span><span className="block text-xs text-gray-600">Con IVA {num(ivaCliente.alicuota)} %: <b>{pesos(ivaCliente.total)}</b></span></Dato>
            {v.tipoTransporte === "CONTRATADO" ? (
              <Dato t="A pagar al fletero">{pesos(v.fleteroImporte)} <span className="text-xs text-gray-500">neto sin IVA</span><span className="block text-xs text-gray-600">{ivaFletero.alicuota ? <>Con IVA {num(ivaFletero.alicuota)} %: <b>{pesos(ivaFletero.total)}</b></> : "No factura IVA"}</span></Dato>
            ) : (
              <Dato t="Chofer">{v.tarifaChoferModalidad ? <>Tarifa {tarifa(v.tarifaChoferModalidad, v.tarifaChoferValor)}: <b>{pesos(v.importeChofer)}</b> neto<span className="block text-xs text-gray-600">Comisión {v.comisionValor ? `${num(v.comisionValor.toString())} %` : "(sin % en la ficha)"}: {pesos(v.comisionImporte)}{v.liquidacion ? "" : " · estimada, se aplica en la liquidación"}</span></> : pesos(v.comisionImporte)}<span className="block text-xs text-gray-600">{v.tarifaChoferModalidad ? "" : `${tarifa(v.comisionBase ?? (v.comisionPorcentaje ? "FACTURACION" : null), v.comisionValor ?? v.comisionPorcentaje)} · sobre el neto`}{v.liquidacion ? <> · <Link className="text-marca-700 hover:underline" href={`/liquidaciones/${v.liquidacion.id}`}>liquidado en L-{String(v.liquidacion.numero).padStart(5, "0")}</Link></> : ""}</span></Dato>
            )}
            {v.cosecha && <Dato t="Cosecha transportada"><Link className="text-marca-700 hover:underline" href={`/siembras/${v.cosecha.siembraId}`}>{v.cosecha.siembra.nombre}</Link></Dato>}
          </div>
          {/* FB-330: mientras el viaje se puede editar, las tarifas se cambian con «Editar»; «Modificar tarifas» queda solo para
              los liquidados (la del cliente se puede corregir hasta que se facture) */}
          {puedeEditar && noEditable && v.estado !== "CANCELADO" && v.tarifaModalidad !== "POR_KM" && (
            <div className="mt-3">
              <TarifasViaje viajeId={v.id} contratado={v.tipoTransporte === "CONTRATADO"}
                cliente={{ modalidad: v.tarifaModalidad, valor: v.tarifaValor?.toString() ?? null }}
                chofer={{ modalidad: v.tarifaChoferModalidad, valor: v.tarifaChoferValor?.toString() ?? null }}
                fletero={{ modalidad: v.fleteroModalidad, valor: v.fleteroValor?.toString() ?? null }}
                bloqueoCliente={v.factura ? "Ya está facturado: la tarifa del cliente no se puede cambiar." : null}
                bloqueoChofer={v.liquidacion ? `Ya está en la liquidación L-${String(v.liquidacion.numero).padStart(5, "0")}: para cambiarla, anulala primero.` : null} />
            </div>
          )}
          {v.observaciones && <p className="mt-3 text-sm text-gray-600">{v.observaciones}</p>}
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
                {["VACIO", "SIN_RETORNO", "ANULADO"].includes(v.retornoEstado) && (
                  <form action={marcarRetornoAccion.bind(null, id)}><input type="hidden" name="retorno" value="PENDIENTE" /><button className="btn-secundario">Volver a pendiente</button></form>
                )}
              </div>
            )}
            <p className="mt-2 text-xs text-gray-500">El retorno es un viaje más (con su cliente, carga y tarifas) que queda vinculado a este.</p>
          </>
        )}
      </section>

      {tienePermiso(u, "viajes.anular") && v.estado !== "CANCELADO" && !v.liquidacionId && !v.facturaId && (
        <section className="tarjeta mt-5 p-4">
          <h2 className="mb-2 text-sm font-semibold">Anular el viaje</h2>
          <form action={anularViajesAccion} className="flex flex-wrap gap-2">
            <input type="hidden" name="viaje" value={id} /><input type="hidden" name="volver" value={`/viajes/${id}`} />
            {v.viajeRetorno && v.viajeRetorno.estado !== "CANCELADO" && <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="viaje" value={v.viajeRetorno.id} className="h-4 w-4 accent-marca-600" /> anular también el retorno {numeroViaje(v.viajeRetorno.numero)}</label>}
            <input name="motivo" placeholder="Motivo (ej. cargado dos veces)" className="input w-72" required />
            <button className="btn-peligro">Anular el viaje</button>
          </form>
          <p className="mt-2 text-xs text-gray-500">Queda visible como «Anulado», con el motivo en su historial, y deja de contar en facturación, liquidaciones y resultados. Un viaje liquidado o facturado no se puede anular: primero se anula esa liquidación o factura.</p>
        </section>
      )}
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
