import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ESTADOS_CERRADOS, ESTADOS_VIAJE, RETORNO, circuito, infoEstado, numeroViaje, puedeTransicionar, resultadoViaje, type EstadoViaje } from "@/lib/viajes/calculos";
import { includeViaje } from "@/lib/viajes/consultas";
import { fecha, fechaHora, num, pesos } from "@/lib/formato";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { HistorialAuditoria } from "@/components/HistorialAuditoria";
import { AccionesEstado } from "../AccionesEstado";
import { FormGasto } from "../FormGasto";
import { agregarGastoAccion, anularGastoAccion, cambiarEstadoAccion, marcarRetornoAccion } from "../acciones";

const MOD: Record<string, string> = { POR_TONELADA: "por tonelada", POR_KM: "por km", POR_VIAJE: "por viaje" };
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
          ...includeViaje, tarifa: true,
          gastos: { orderBy: { fecha: "asc" } },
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
  const e = infoEstado(v.estado);
  const cerrado = ESTADOS_CERRADOS.includes(v.estado as EstadoViaje);
  const puedeEditar = tienePermiso(u, "viajes.editar");
  const siguientes = ESTADOS_VIAJE.filter((x) => x.codigo !== "CANCELADO" && puedeTransicionar(v.estado, x.codigo)).map((x) => ({ codigo: x.codigo, nombre: x.nombre }));
  const res = resultadoViaje(v, v.gastos);

  // Circuito ida + vuelta (si este viaje es una ida con retorno cargado o regreso vacío)
  let circ = null as ReturnType<typeof circuito> | null;
  if (!v.viajeIdaId && (v.viajeRetorno || v.retornoEstado === "VACIO")) {
    const vuelta = v.viajeRetorno ? { ...v.viajeRetorno, ingreso: resultadoViaje(v.viajeRetorno, v.viajeRetorno.gastos).ingreso, costo: resultadoViaje(v.viajeRetorno, v.viajeRetorno.gastos).costoTotal } : null;
    circ = circuito({ ...v, ingreso: res.ingreso, costo: res.costoTotal }, vuelta, v.kmVaciosRegreso ?? 0);
  }
  const retorno = RETORNO[v.retornoEstado as keyof typeof RETORNO];

  return (
    <>
      <Encabezado titulo={`Viaje ${numeroViaje(v.numero)}`} subtitulo={`${fecha(v.fecha)} · ${v.cliente.razonSocial}`} volver="/viajes">
        <Insignia color={e.color}>{e.nombre}</Insignia>
        {puedeEditar && !cerrado && <Link href={`/viajes/${id}/editar`} className="btn-secundario">Editar</Link>}
      </Encabezado>
      {ok && MSG[ok] && <Aviso>{MSG[ok]}</Aviso>}
      {cerrado && <Aviso tipo="info">Viaje {e.nombre.toLowerCase()}: sus datos, tarifa y comisión quedan congelados (solo se pueden agregar gastos si no está cancelado).</Aviso>}

      {puedeEditar && !cerrado && (
        <section className="tarjeta mb-5 p-4">
          <h2 className="mb-2 text-sm font-semibold">Avanzar el viaje</h2>
          <AccionesEstado accion={cambiarEstadoAccion.bind(null, id)} siguientes={siguientes} puedeCancelar={tienePermiso(u, "viajes.anular")} toneladas={v.toneladas?.toString() ?? ""} kmReales={v.kmReales?.toString() ?? ""} />
          <p className="mt-2 text-xs text-gray-500">Cada cambio queda en el historial y actualiza automáticamente el estado del camión y del acoplado.</p>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <section className="tarjeta p-4 lg:col-span-2">
          <h2 className="mb-3 text-sm font-semibold">Datos del viaje</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Dato t="Origen">{v.origen.nombre}</Dato>
            <Dato t="Destino">{v.destino.nombre} <span className="text-xs text-gray-500">({v.destino.zona.nombre})</span></Dato>
            <Dato t="Producto">{v.producto?.nombre ?? "—"}</Dato>
            <Dato t="Toneladas">{num(v.toneladas)}</Dato>
            <Dato t="Camión">{v.camion ? <Link className="text-marca-700 hover:underline" href={`/camiones/${v.camion.id}`}>{v.camion.interno} · {v.camion.patente}</Link> : "—"}</Dato>
            <Dato t="Acoplado">{v.acoplado ? <Link className="text-marca-700 hover:underline" href={`/acoplados/${v.acoplado.id}`}>{v.acoplado.interno}</Link> : "—"}</Dato>
            <Dato t="Chofer">{v.chofer ? <Link className="text-marca-700 hover:underline" href={`/choferes/${v.chofer.id}`}>{v.chofer.apellido}, {v.chofer.nombre}</Link> : "—"}</Dato>
            <Dato t="Km estimados / reales">{num(v.kmEstimados)} / {num(v.kmReales)}</Dato>
            <Dato t="Km cargados / vacíos">{num(v.kmCargados)} / {num(v.kmVacios)}</Dato>
            {v.tipoTransporte === "CONTRATADO" && <Dato t="Flete contratado a">{v.transportista?.razonSocial ?? "—"}</Dato>}
            {v.cosecha && <Dato t="Cosecha transportada"><Link className="text-marca-700 hover:underline" href={`/siembras/${v.cosecha.siembraId}`}>{v.cosecha.siembra.nombre}</Link></Dato>}
          </div>
          {v.observaciones && <p className="mt-3 text-sm text-gray-600">{v.observaciones}</p>}
        </section>

        <section className="tarjeta p-4">
          <h2 className="mb-3 text-sm font-semibold">Resultado económico</h2>
          <table className="w-full text-sm">
            <tbody>
              <tr><td>{v.tipoTransporte === "CONTRATADO" ? "Facturación (flete contratado: no es ingreso)" : "Facturación"}</td><td className="text-right font-medium">{pesos(res.ingreso)}</td></tr>
              <tr><td colSpan={2} className="pb-2 text-xs text-gray-500">
                {v.importeManual ? "Importe manual" : v.tarifaModalidad ? `Tarifa ${v.tarifa?.nombre ?? ""}: ${pesos(v.tarifaValor)} ${MOD[v.tarifaModalidad]} (copia guardada en el viaje)` : "Sin tarifa aplicada"}
              </td></tr>
              <tr><td>− Comisión chofer {v.comisionBase ? `(${num(v.comisionValor ?? v.comisionPorcentaje)} ${{ FACTURACION: "%", TONELADA: "$/t", KM: "$/km", VIAJE: "$/viaje" }[v.comisionBase] ?? ""})` : v.comisionPorcentaje ? `(${num(v.comisionPorcentaje)} %)` : ""}</td><td className="text-right">{pesos(res.comision)}</td></tr>
              <tr><td colSpan={2} className="pb-1 text-xs text-gray-500">{v.comisionRegla ? `Regla: ${v.comisionRegla.nombre}` : v.comisionBase ? "Según % de la ficha del chofer" : ""}{v.liquidacion ? <> · <Link className="text-marca-700 hover:underline" href={`/liquidaciones/${v.liquidacion.id}`}>liquidado en L-{String(v.liquidacion.numero).padStart(5, "0")}</Link></> : ""}</td></tr>
              <tr><td>− Peajes</td><td className="text-right">{pesos(res.peajes)}</td></tr>
              <tr><td>− Viáticos</td><td className="text-right">{pesos(res.viaticos)}</td></tr>
              <tr><td>− Otros gastos{v.tipoTransporte === "CONTRATADO" ? " (incluye el flete pagado)" : ""}</td><td className="text-right">{pesos(res.otros)}</td></tr>
              <tr><td className="text-gray-400">− Combustible</td><td className="text-right text-xs text-gray-400">desde Etapa 5</td></tr>
              <tr className="border-t font-semibold"><td className="pt-1">Margen</td><td className={`pt-1 text-right ${res.margen.isNegative() ? "text-red-700" : "text-green-700"}`}>{pesos(res.margen)}{res.margenPorc ? ` (${num(res.margenPorc)} %)` : ""}</td></tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs text-gray-500">La comisión quedó fijada al asignar el chofer (regla vigente más específica); se paga en la liquidación del período.</p>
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
            <p className="mb-2 text-sm">Estado: {v.retornoEstado === "NO_APLICA" ? "no requiere retorno (destino dentro de zona)" : <Insignia color={retorno.color}>{retorno.nombre}</Insignia>}
              {v.viajeRetorno && <> — vuelta: <Link className="text-marca-700 hover:underline" href={`/viajes/${v.viajeRetorno.id}`}>{numeroViaje(v.viajeRetorno.numero)}</Link> hacia {v.viajeRetorno.destino.nombre}</>}
              {v.retornoEstado === "VACIO" && v.kmVaciosRegreso ? ` (${num(v.kmVaciosRegreso)} km vacíos)` : ""}
            </p>
            {puedeEditar && !v.viajeRetorno && v.estado !== "CANCELADO" && (
              <div className="flex flex-wrap items-end gap-2">
                {tienePermiso(u, "viajes.crear") && <Link href={`/viajes/nuevo?retornoDe=${id}`} className="btn-primario">+ Cargar viaje de retorno</Link>}
                <form action={marcarRetornoAccion.bind(null, id)} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="retorno" value="VACIO" />
                  <input name="kmVacios" inputMode="numeric" placeholder="Km del regreso" defaultValue={v.kmReales ?? v.kmEstimados ?? ""} className="input w-36" />
                  <button className="btn-secundario">Regresó vacío</button>
                </form>
                {v.retornoEstado !== "SIN_RETORNO" && (
                  <form action={marcarRetornoAccion.bind(null, id)}><input type="hidden" name="retorno" value="SIN_RETORNO" /><button className="btn-secundario">Sin retorno</button></form>
                )}
                {["VACIO", "SIN_RETORNO"].includes(v.retornoEstado) && (
                  <form action={marcarRetornoAccion.bind(null, id)}><input type="hidden" name="retorno" value="PENDIENTE" /><button className="btn-secundario">Volver a pendiente</button></form>
                )}
              </div>
            )}
            {circ && (
              <div className="mt-4 grid grid-cols-2 gap-3 rounded-md bg-gray-50 p-3 text-sm sm:grid-cols-4">
                <Dato t="Km totales circuito">{num(circ.kmTotales)}</Dato>
                <Dato t="Km cargados / vacíos">{num(circ.kmCargados)} / {num(circ.kmVacios)}</Dato>
                <Dato t="% km productivos">{circ.porcentajeProductivo === null ? "—" : `${num(circ.porcentajeProductivo)} %`}</Dato>
                <Dato t="Ingreso ida / vuelta">{pesos(circ.ingresoIda)} / {pesos(circ.ingresoVuelta)}</Dato>
                <Dato t="Costos circuito">{pesos(circ.costos)}</Dato>
                <Dato t="Margen circuito">{pesos(circ.margen)}</Dato>
              </div>
            )}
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
