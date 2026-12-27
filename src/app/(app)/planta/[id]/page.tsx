import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { fecha, fechaInput } from "@/lib/formato";
import { opcionesIngreso } from "@/lib/planta/consultas";
import { numeroIngreso } from "@/lib/planta/servicio";
import { numeroViaje } from "@/lib/viajes/calculos";
import { FormIngreso } from "../FormIngreso";
import { anularIngresoAccion, cerrarIngresoAccion, guardarIngresoAccion } from "../acciones";
import { SeccionCartaPorte } from "../carta-porte/SeccionCartaPorte";

const MSJ: Record<string, string> = { creado: "Ingreso guardado.", editado: "Cambios guardados.", anulado: "Ingreso anulado.", cerrado: "Ingreso cerrado: ya no se modifica ni se recalcula su merma.", reabierto: "Ingreso reabierto: se puede modificar." };

export default async function FichaIngreso({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string; aviso?: string }> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const id = Number((await params).id);
  const sp = await searchParams;
  const i = Number.isInteger(id) ? await prisma.ingresoPlanta.findUnique({ where: { id }, include: { viaje: true, producto: true, productor: true, cosecha: { include: { siembra: { select: { nombre: true } } } } } }) : null;
  if (!i) notFound();
  const o = await opcionesIngreso(i.viajeId);
  const s = (x: unknown) => (x === null || x === undefined ? "" : String(x).replace(".", ","));
  const valores: Record<string, string> = {
    fecha: fechaInput(i.fecha), fechaCartaPorte: i.fechaCartaPorte ? fechaInput(i.fechaCartaPorte) : "", localidad: i.localidad ?? "", romaneo: i.romaneo ?? "", cartaPorte: i.cartaPorte ?? "", ctg: i.ctg ?? "",
    productoId: String(i.productoId), productorId: String(i.productorId), operacion: i.operacion, campoId: s(i.campoId), campoTexto: i.campoTexto ?? "", loteId: s(i.loteId), campaniaId: s(i.campaniaId),
    viajeId: s(i.viajeId), transporte: i.transporte ?? "", chofer: i.chofer ?? "", patente: i.patente ?? "", directo: i.directo ? "1" : "",
    kgDeclarado: s(i.kgDeclarado), kgConMermaDeclarado: s(i.kgConMermaDeclarado), mermaDeclarada: s(i.mermaDeclarada),
    kgSinMerma: String(i.kgSinMerma), mermaKg: String(i.mermaKg), humedad: s(i.humedad), humedadFinal: s(i.humedadFinal), ph: s(i.ph), factor: s(i.factor), siloId: s(i.siloId), observaciones: i.observaciones ?? "",
    precioParitaria: s(i.precioParitaria), precioSecado: s(i.precioSecado), precioFumigacion: s(i.precioFumigacion), precioInhibidor: s(i.precioInhibidor), tipoCambio: s(i.tipoCambio),
    obsServicios: i.obsServicios ?? "",
  };
  const puedeEditar = !i.anulado && tienePermiso(u, "planta.editar");
  return (
    <>
      <Encabezado titulo={`Ingreso ${numeroIngreso(i.numero)}`} subtitulo={`${fecha(i.fecha)} · ${i.producto.nombre} · ${i.productor.razonSocial}${i.anulado ? " · ANULADO" : ""}`} volver="/planta">
        {i.anulado && <Insignia color="red">Anulado</Insignia>}
        {/* FB-230: cerrar / reabrir */}
        {i.cerrado && <Insignia color="gray">🔒 Cerrado</Insignia>}
        {/* FB-466: a la vista, para no tener que bajar hasta el final */}
        {!i.anulado && <a href="#carta-porte" className="btn-secundario">Carta de porte en ARCA</a>}
        {!i.anulado && tienePermiso(u, "planta.editar") && (
          <form action={cerrarIngresoAccion.bind(null, i.id, !i.cerrado)}><button className={i.cerrado ? "btn-secundario" : "btn-primario"}>{i.cerrado ? "Reabrir ingreso" : "🔒 Cerrar ingreso"}</button></form>
        )}
      </Encabezado>
      {sp.ok && MSJ[sp.ok] && <Aviso>{MSJ[sp.ok]}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      {sp.aviso && <Aviso>{sp.aviso}</Aviso>}
      {i.anulado && <Aviso tipo="info">Anulado: {i.motivoAnulacion}. No suma stock ni servicios.</Aviso>}
      {/* FB-201: la cosecha que generó este ingreso propio */}
      {i.cosecha?.activo ? <p className="mb-3 text-sm">Cosecha: <Link className="text-marca-700 hover:underline" href={`/cosechas/${i.cosecha.id}`}>{i.cosecha.siembra.nombre}</Link> (el precio se completa en la cosecha)</p>
        : !i.anulado && i.operacion === "PROPIO" && <Aviso tipo="info">{i.loteId ? `No hay una siembra de ${i.producto.nombre.toLowerCase()} en ese lote: la cosecha no se registró. Cargá la siembra (o vinculá el cultivo con el cereal en Cultivos) y volvé a guardar el ingreso.` : i.campoId ? `Elegí el lote: en ese campo no hay una sola siembra de ${i.producto.nombre.toLowerCase()} para registrar la cosecha.` : "Elegí el campo y el lote para que el ingreso registre la cosecha."}</Aviso>}
      {i.viaje && <p className="mb-3 text-sm">Viaje: <Link className="text-marca-700 hover:underline" href={`/viajes/${i.viaje.id}`}>{numeroViaje(i.viaje.numero)}</Link> (flete, tarifa y facturación del flete)</p>}
      {i.cerrado && <Aviso tipo="info">Ingreso cerrado{i.cerradoEn ? ` el ${fecha(i.cerradoEn)}` : ""}: no se puede modificar ni anular y su merma no se recalcula. Para corregirlo, «Reabrir ingreso».</Aviso>}
      {puedeEditar && i.cerrado ? <fieldset disabled className="contents"><FormIngreso opciones={o} valores={valores} accion={guardarIngresoAccion.bind(null, i.id)} cancelar="/planta" /></fieldset>
        : puedeEditar ? <FormIngreso opciones={o} valores={valores} accion={guardarIngresoAccion.bind(null, i.id)} cancelar="/planta" /> : <Aviso tipo="info">{i.anulado ? "Un ingreso anulado no se edita." : "Sin permiso para editar."}</Aviso>}
      {!i.anulado && <SeccionCartaPorte ingreso={{ ...i, humedad: i.humedad === null ? null : i.humedad.toString().replace(".", ",") }} puedeEditar={tienePermiso(u, "planta.editar")} puedeAnular={tienePermiso(u, "planta.anular")} />}
      {!i.anulado && !i.cerrado && tienePermiso(u, "planta.anular") && (
        <form action={anularIngresoAccion.bind(null, i.id)} className="tarjeta mt-5 flex flex-wrap items-end gap-2 p-4">
          <label className="block flex-1"><span className="etiqueta">Anular el ingreso (deja de sumar stock y servicios)</span><input name="motivo" className="input" placeholder="Motivo" required /></label>
          <button className="btn-peligro">Anular</button>
        </form>
      )}
    </>
  );
}
