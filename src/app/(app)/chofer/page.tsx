import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ESTADOS_ACTIVOS, ESTADOS_VIAJE, infoEstado, numeroViaje, puedeTransicionar } from "@/lib/viajes/calculos";
import { tn, fecha, num, pesos } from "@/lib/formato";
import { Insignia } from "@/components/ui";
import { AccionesEstado } from "../viajes/AccionesEstado";
import { FormGasto } from "../viajes/FormGasto";
import { agregarGastoAccion, cambiarEstadoAccion } from "../viajes/acciones";
import { FormCarga } from "../flota/FormCarga";

export const metadata = { title: "Mis viajes" };

/** Vista simplificada para el celular del chofer: solo sus viajes, sin datos administrativos. */
export default async function AppChofer() {
  const u = await requerirPermisoPagina("chofer_app.ver");
  const chofer = await prisma.chofer.findUnique({ where: { usuarioId: u.id } });
  if (!chofer) {
    return <div className="tarjeta mx-auto max-w-md p-6 text-center text-sm">Tu usuario no está vinculado a ningún chofer. Pedile a administración que lo vincule desde la ficha del chofer.</div>;
  }
  const viajes = await prisma.viaje.findMany({
    where: { choferId: chofer.id, OR: [{ estado: { in: ESTADOS_ACTIVOS } }, { estado: "FINALIZADO", fecha: { gte: new Date(Date.now() - 7 * 86400000) } }] },
    include: { origen: true, destino: true, camion: true, acoplado: true, producto: true, cliente: true, gastos: { where: { anulado: false } }, cargasCombustible: { where: { activo: true } } },
    orderBy: [{ fecha: "asc" }, { numero: "asc" }],
  });
  const liquidaciones = await prisma.liquidacion.findMany({ where: { choferId: chofer.id, estado: { in: ["APROBADA", "PAGADA"] } }, orderBy: { numero: "desc" }, take: 6 });
  const activos = viajes.filter((v) => v.estado !== "FINALIZADO");
  const finalizados = viajes.filter((v) => v.estado === "FINALIZADO");
  const puedeEditar = u.permisos.includes("chofer_app.editar");
  return (
    <div className="mx-auto max-w-md space-y-4">
      <h1 className="text-lg font-semibold">Hola, {chofer.nombre}</h1>
      {activos.length === 0 && <div className="tarjeta p-6 text-center text-sm text-gray-500">No tenés viajes asignados en este momento.</div>}
      {activos.map((v) => {
        const e = infoEstado(v.estado);
        const siguientes = ESTADOS_VIAJE.filter((x) => x.codigo !== "CANCELADO" && puedeTransicionar(v.estado, x.codigo)).map((x) => ({ codigo: x.codigo, nombre: x.nombre }));
        return (
          <div key={v.id} className="tarjeta space-y-3 p-4">
            <div className="flex items-center justify-between">
              <span className="font-semibold">{numeroViaje(v.numero)}</span>
              <Insignia color={e.color}>{e.nombre}</Insignia>
            </div>
            <div className="text-lg font-medium leading-snug">{v.origen.nombre} → {v.destino.nombre}</div>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div><span className="text-gray-500">Fecha</span><br />{fecha(v.fecha)}</div>
              <div><span className="text-gray-500">Camión</span><br />{v.camion?.patente ?? v.camion?.interno ?? "—"} {v.acoplado ? `+ ${v.acoplado.patente ?? v.acoplado.interno}` : ""}</div>
              <div><span className="text-gray-500">Producto</span><br />{v.producto?.nombre ?? "—"}</div>
              <div><span className="text-gray-500">Toneladas</span><br />{tn(v.toneladas)}</div>
              <div className="col-span-2"><span className="text-gray-500">Destino</span><br />{v.destino.localidad ?? v.destino.nombre}</div>
            </div>
            {puedeEditar && <AccionesEstado grande accion={cambiarEstadoAccion.bind(null, v.id)} siguientes={siguientes} puedeCancelar={false} toneladas={v.toneladas?.toString() ?? ""} toneladasDestino={v.toneladasDestino?.toString() ?? ""} />}
            {puedeEditar && (
              <details className="text-sm">
                <summary className="cursor-pointer text-marca-700">Cargar peaje / viático ({v.gastos.length} cargados · {pesos(v.gastos.reduce((a, g) => a + Number(g.importe), 0))})</summary>
                <div className="mt-2"><FormGasto compacto accion={agregarGastoAccion.bind(null, v.id)} /></div>
              </details>
            )}
            {puedeEditar && v.camion && (
              <details className="text-sm">
                <summary className="cursor-pointer text-marca-700">Cargar combustible ({v.cargasCombustible.length} cargas · {num(v.cargasCombustible.reduce((a, c) => a + Number(c.litros), 0))} l)</summary>
                <div className="mt-2">
                  <FormCarga compacto fijo={{ equipoId: String(v.camion.id), viajeId: String(v.id) }} opciones={{ equipos: [{ valor: String(v.camion.id), etiqueta: v.camion.patente ?? v.camion.interno, categoria: "CAMION", km: v.camion.kilometros, horas: null }], choferes: [], proveedores: [], viajes: [], labores: [] }} />
                </div>
              </details>
            )}
            <p className="text-xs text-gray-500">¿Un inconveniente? Escribilo en “Observación” al cambiar de estado.</p>
          </div>
        );
      })}
      {finalizados.length > 0 && (
        <div className="tarjeta p-4 text-sm">
          <p className="mb-2 font-semibold">Finalizados (últimos 7 días)</p>
          <ul className="space-y-1">{finalizados.map((v) => <li key={v.id}>{numeroViaje(v.numero)} · {v.origen.nombre} → {v.destino.nombre} · {tn(v.toneladas)} t</li>)}</ul>
        </div>
      )}
      {liquidaciones.length > 0 && (
        <div className="tarjeta p-4 text-sm">
          <p className="mb-2 font-semibold">Mis liquidaciones</p>
          <ul className="space-y-2">{liquidaciones.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2">
              <span>L-{String(l.numero).padStart(5, "0")} · {fecha(l.desde)} al {fecha(l.hasta)}<br /><span className="font-medium">{pesos(l.total)}</span> {l.estado === "PAGADA" ? <span className="text-green-700">· pagada</span> : <span className="text-purple-700">· aprobada</span>}</span>
              <a className="btn-secundario !px-2 !py-1 text-xs" href={`/api/liquidaciones/${l.id}/pdf`} target="_blank">PDF</a>
            </li>
          ))}</ul>
        </div>
      )}
      <p className="text-center text-xs"><Link href="/" className="text-gray-500">Inicio</Link></p>
    </div>
  );
}
