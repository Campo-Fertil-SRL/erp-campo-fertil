import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { numeroComprobante } from "@/lib/talonarios";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { HistorialAuditoria } from "@/components/HistorialAuditoria";
import { anularPagoAccion } from "../../cuenta-corriente-choferes/acciones";
import { renglonesDePago } from "@/lib/choferes/cuentaCorriente";

export default async function PagoChofer({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const u = await requerirPermisoPagina("pagos_choferes.ver");
  const id = Number((await params).id);
  const p = Number.isInteger(id) ? await prisma.pagoChofer.findUnique({ where: { id }, include: { chofer: true, items: { orderBy: { id: "asc" } }, medios: { include: { cuenta: true }, orderBy: { id: "asc" } } } }) : null;
  if (!p) notFound();
  const ok = (await searchParams).ok;
  const cuenta = p.cuentaId ? await prisma.cuentaTesoreria.findUnique({ where: { id: p.cuentaId } }) : null;
  const renglones = await renglonesDePago(p.items);
  const href = (i: (typeof p.items)[number]) => (i.liquidacionId ? `/liquidaciones/${i.liquidacionId}` : i.tipo === "PENDIENTE" && i.ajusteId ? `/api/ajustes-chofer/${i.ajusteId}/pdf` : null);
  return (
    <>
      <Encabezado titulo={`Orden de pago ${numeroComprobante("PAGO_CHOFER", p.numero)}`} subtitulo={`${p.chofer.apellido}, ${p.chofer.nombre} · ${fecha(p.fecha)} · ${p.medio}${cuenta ? ` · desde ${cuenta.nombre}` : ""}`} volver="/pagos-choferes">
        {p.anulado && <Insignia color="red">Anulada</Insignia>}
        <a className="btn-secundario" href={`/api/pagos-choferes/${id}/pdf`} target="_blank">Descargar PDF</a>
      </Encabezado>
      {ok && <Aviso tipo={ok.startsWith("Error") ? "error" : "ok"}>{ok}</Aviso>}
      {p.anulado && <Aviso tipo="error">Anulada{p.motivoAnulacion ? `: ${p.motivoAnulacion}` : ""}. Lo que incluía volvió a quedar pendiente en la cuenta corriente.</Aviso>}
      <section className="tarjeta mb-5 overflow-x-auto p-4">
        <table className="tabla">
          <thead><tr><th>Fecha</th><th>Detalle</th><th className="text-right">Importe</th></tr></thead>
          <tbody>
            {renglones.map((i) => <tr key={i.id}><td className="whitespace-nowrap">{i.fecha ? fecha(i.fecha) : ""}</td><td>{href(i) ? <Link className="text-marca-700 hover:underline" href={href(i)!}>{i.detalle}</Link> : i.detalle}</td><td className={`text-right ${Number(i.importe) < 0 ? "text-red-700" : ""}`}>{pesos(i.importe)}</td></tr>)}
            <tr className="font-semibold"><td colSpan={2}>Total pagado</td><td className="text-right">{pesos(p.total)}</td></tr>
          </tbody>
        </table>
        {p.observaciones && <p className="mt-2 text-sm text-gray-700"><b>Descripción:</b> {p.observaciones}</p>}
        {p.medios.length > 0 && (
          <div className="mt-2 text-sm text-gray-700"><b>Medios de pago:</b>
            <ul className="ml-4 list-disc">{p.medios.map((m) => <li key={m.id}>{m.medio}{m.referencia ? ` N° ${m.referencia}` : ""}: <b>{pesos(m.importe)}</b>{m.cuenta ? ` · desde ${m.cuenta.nombre}` : ""}</li>)}</ul>
          </div>
        )}
        <p className="mt-3 text-sm"><Link className="text-marca-700 hover:underline" href={`/cuenta-corriente-choferes?chofer=${p.choferId}`}>Ver la cuenta corriente del chofer</Link></p>
      </section>
      {!p.anulado && tienePermiso(u, "pagos_choferes.anular") && (
        <section className="tarjeta mb-5 p-4">
          <h2 className="mb-2 text-sm font-semibold">Anular la orden de pago</h2>
          <form action={anularPagoAccion.bind(null, id)} className="flex flex-wrap gap-2">
            <input name="motivo" placeholder="Motivo de la anulación" className="input w-72" required />
            <button className="btn-peligro">Anular</button>
          </form>
          <p className="mt-2 text-xs text-gray-500">Las liquidaciones vuelven a Aprobada, los ajustes y adelantos a pendientes, y el movimiento de caja/banco se anula. El número no se reutiliza.</p>
        </section>
      )}
      {tienePermiso(u, "auditoria.ver") && <HistorialAuditoria modulos={["pagos_choferes"]} registroId={id} />}
    </>
  );
}
