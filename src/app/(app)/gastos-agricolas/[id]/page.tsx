import Link from "next/link";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { METODOS_PRORRATEO } from "@/lib/agro/calculos";
import { Aviso, Encabezado, Insignia } from "@/components/ui";
import { HistorialAuditoria } from "@/components/HistorialAuditoria";
import { anularGastoAccion } from "../acciones";

export default async function DetalleGasto({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const u = await requerirPermisoPagina("gastos_agricolas.ver");
  const id = Number((await params).id);
  const g = Number.isInteger(id) ? await prisma.gastoAgricola.findUnique({ where: { id }, include: { categoria: true, proveedor: true, campania: true, campo: true, distribucion: { include: { siembra: true }, orderBy: { importe: "desc" } } } }) : null;
  if (!g) notFound();
  const ok = (await searchParams).ok;
  return (
    <>
      <Encabezado titulo={g.descripcion} subtitulo={`${fecha(g.fecha)} · ${g.categoria.nombre} · campaña ${g.campania?.nombre ?? g.ciclo ?? "—"}`} volver="/gastos-agricolas">
        {g.anulado && <Insignia color="red">Anulado</Insignia>}
      </Encabezado>
      {ok === "1" && <Aviso>Gasto registrado y distribuido.</Aviso>}
      {ok === "anulado" && <Aviso>Gasto anulado: ya no suma en los costos de las siembras.</Aviso>}
      <section className="tarjeta mb-5 grid grid-cols-2 gap-4 p-4 text-sm sm:grid-cols-4">
        <div><p className="text-xs text-gray-500">Importe</p><p className="text-lg font-semibold">{pesos(g.importe)}</p>{g.moneda === "USD" && <p className="text-xs text-gray-500">US$ {num(Number(g.importeOriginal))} × dólar divisa $ {num(Number(g.cotizacion))}</p>}{g.moneda === "USD" && g.cotizacionHasta && <p className="text-xs text-amber-700">{g.cotizacionHasta > new Date() ? `Dólar provisorio: se actualiza solo hasta el pago (${fecha(g.cotizacionHasta)})` : `Dólar del día de pago (${fecha(g.cotizacionHasta)})`}</p>}</div>
        <div><p className="text-xs text-gray-500">Clase</p><p>{g.clase}</p></div>
        <div><p className="text-xs text-gray-500">Método</p><p>{METODOS_PRORRATEO.find((m) => m.valor === g.metodo)?.etiqueta}{g.campo ? ` (solo ${g.campo.nombre})` : ""}</p></div>
        <div><p className="text-xs text-gray-500">Proveedor</p><p>{g.proveedor?.razonSocial ?? "—"}</p></div>
      </section>
      <section className="tarjeta overflow-x-auto p-4">
        <h2 className="mb-2 text-sm font-semibold">Distribución entre siembras (guardada al registrar el gasto)</h2>
        <table className="tabla">
          <thead><tr><th>Siembra</th><th className="text-right">%</th><th className="text-right">Importe</th></tr></thead>
          <tbody>
            {g.distribucion.map((dd) => <tr key={dd.id}><td><Link className="text-marca-700 hover:underline" href={`/siembras/${dd.siembraId}`}>{dd.siembra.nombre}</Link></td><td className="text-right">{num(dd.porcentaje)} %</td><td className="text-right">{pesos(dd.importe)}</td></tr>)}
          </tbody>
        </table>
      </section>
      {!g.anulado && tienePermiso(u, "gastos_agricolas.anular") && (
        <form action={anularGastoAccion.bind(null, id)} className="mt-5"><button className="btn-peligro">Anular gasto</button></form>
      )}
      {tienePermiso(u, "auditoria.ver") && <HistorialAuditoria modulos={["gastos_agricolas"]} registroId={id} />}
    </>
  );
}
