import { notFound } from "next/navigation";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { fecha, fechaInput } from "@/lib/formato";
import { numeroEgreso, opcionesEgreso } from "@/lib/planta/egresos";
import { parametroNumero } from "@/lib/viajes/consultas";
import { asignarEntregas, contratosPendientes } from "@/lib/planta/contratos";
import Link from "next/link";
import { FormEgreso } from "../FormEgreso";
import { anularEgresoAccion, guardarEgresoAccion } from "../acciones";
import { SeccionCartaPorte } from "../../carta-porte/SeccionCartaPorte";

const MSJ: Record<string, string> = { creado: "Egreso guardado.", editado: "Cambios guardados.", anulado: "Egreso anulado." };

export default async function FichaEgreso({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string; aviso?: string }> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const id = Number((await params).id);
  const sp = await searchParams;
  const x = Number.isInteger(id) ? await prisma.egresoPlanta.findUnique({ where: { id }, include: { producto: true, titular: true, silos: true, servicios: { orderBy: { id: "asc" } } } }) : null;
  if (!x) notFound();
  const [o, iva, asig, pendientes] = await Promise.all([opcionesEgreso(), parametroNumero("IVA_FLETES", 21), asignarEntregas(x.productoId), contratosPendientes(x.id)]);
  // FB-232: contrato(s) de venta a los que se aplicó este egreso (solo los propios)
  const partes = asig.porEgreso.get(x.id) ?? [];
  const nros = new Map((await prisma.contratoCereal.findMany({ where: { id: { in: partes.flatMap((p) => (p.contratoId ? [p.contratoId] : [])) } }, select: { id: true, numero: true } })).map((c) => [c.id, c.numero]));
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v).replace(".", ","));
  const valores: Record<string, string> = {
    fecha: fechaInput(x.fecha), romaneo: x.romaneo ?? "", ctg: x.ctg ?? "", cartaPorte: x.cartaPorte ?? "", contrato: x.contrato ?? "", compradorId: x.compradorId ? String(x.compradorId) : "", contratoExcedente: x.contratoExcedente ?? "",
    productoId: String(x.productoId), titularId: String(x.titularId), directo: x.directo ? "1" : "", campoId: x.campoId ? String(x.campoId) : "", loteId: x.loteId ? String(x.loteId) : "", campaniaId: x.campaniaId ? String(x.campaniaId) : "",
    chofer: x.chofer ?? "", transporte: x.transporte ?? "", patente: x.patente ?? "", destino: x.destino ?? "", localidad: x.localidad ?? "",
    remitenteComercial: x.remitenteComercial ?? "", cupo: x.cupo ?? "", entregador: x.entregador ?? "",
    kgNetos: String(x.kgNetos), kgDeclarados: s(x.kgDeclarados), humedad: s(x.humedad), ph: s(x.ph), observaciones: x.observaciones ?? "",
    kgDescargados: s(x.kgDescargados), kgAplicados: s(x.kgAplicados), humedadDescarga: s(x.humedadDescarga), phDescarga: s(x.phDescarga),
    proteina: s(x.proteina), factor: s(x.factor), obsDescarga: x.obsDescarga ?? "",
    km: s(x.km), tarifaFlete: s(x.tarifaFlete), otrosFlete: s(x.otrosFlete), facturaFlete: x.facturaFlete ?? "", vtoFacturaFlete: x.vtoFacturaFlete ? fechaInput(x.vtoFacturaFlete) : "",
    ...Object.fromEntries(x.silos.map((z) => [`silo_${z.siloId}`, String(z.kg)])),
  };
  // Al editar, lo que ya salió con este egreso vuelve a contar como disponible en su silo
  const propios = x.anulado || x.directo ? {} : Object.fromEntries(x.silos.map((z) => [String(z.siloId), z.kg]));
  const puedeEditar = !x.anulado && tienePermiso(u, "planta.editar");
  return (
    <>
      <Encabezado titulo={`Egreso ${numeroEgreso(x.numero)}`} subtitulo={`${fecha(x.fecha)} · ${x.producto.nombre} · ${x.titular.razonSocial}${x.anulado ? " · ANULADO" : ""}`} volver="/planta/egresos">
        {x.anulado && <Insignia color="red">Anulado</Insignia>}
        {/* FB-466: a la vista, para no tener que bajar hasta el final */}
        {!x.anulado && <a href="#carta-porte" className="btn-secundario">Carta de porte en ARCA</a>}
      </Encabezado>
      {sp.ok && MSJ[sp.ok] && <Aviso>{MSJ[sp.ok]}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      {sp.aviso && <Aviso tipo="info">{sp.aviso}</Aviso>}
      {x.anulado && <Aviso tipo="info">Anulado: {x.motivoAnulacion}. No descuenta stock.</Aviso>}
      {partes.length > 0 && (
        <Aviso tipo="info">Contrato de venta: {partes.map((p, i) => <span key={i} className="mr-2">{p.contratoId ? <Link href={`/planta/contratos/${p.contratoId}`} className="font-medium underline">{nros.get(p.contratoId)}</Link> : <b>pendiente de aplicar</b>} ({p.tn.toFixed(3).replace(".", ",")} t)</span>)} — {x.contrato ? "va al contrato cargado en el egreso; lo que no entra queda pendiente de aplicar" : <>sin contrato: queda pendiente; se aplica desde <Link href="/planta/contratos#pendientes" className="underline">Contratos → Egresos pendientes de aplicar</Link></>}.</Aviso>
      )}
      {puedeEditar ? <FormEgreso pendientes={pendientes} opciones={o} valores={valores} propios={propios} accion={guardarEgresoAccion.bind(null, x.id)} cancelar="/planta/egresos" iva={iva}
        servicios={x.servicios.map((q) => ({ concepto: q.concepto, calculo: q.calculo, precio: s(q.precio), moneda: q.moneda, cantidad: s(q.cantidad), puntos: s(q.puntos), factura: q.factura ?? "" }))} /> : <Aviso tipo="info">{x.anulado ? "Un egreso anulado no se edita." : "Sin permiso para editar."}</Aviso>}
      {!x.anulado && <SeccionCartaPorte egresoId={x.id} ctgEgreso={x.ctg} puedeEditar={tienePermiso(u, "planta.editar")} puedeAnular={tienePermiso(u, "planta.anular")} />}
      {!x.anulado && tienePermiso(u, "planta.anular") && (
        <form action={anularEgresoAccion.bind(null, x.id)} className="tarjeta mt-5 flex flex-wrap items-end gap-2 p-4">
          <label className="block flex-1"><span className="etiqueta">Anular el egreso (deja de descontar stock)</span><input name="motivo" className="input" placeholder="Motivo" required /></label>
          <button className="btn-peligro">Anular</button>
        </form>
      )}
    </>
  );
}
