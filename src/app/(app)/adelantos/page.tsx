import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { numeroLiquidacion } from "@/lib/liquidaciones";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { FormAdelanto } from "./FormAdelanto";
import { anularAdelantoAccion } from "../liquidaciones/acciones";

export const metadata = { title: "Adelantos a choferes" };

export default async function Adelantos() {
  const u = await requerirPermisoPagina("adelantos.ver");
  const [adelantos, choferes] = await Promise.all([
    prisma.adelantoChofer.findMany({ include: { chofer: true, liquidacion: true }, orderBy: { fecha: "desc" }, take: 300 }),
    prisma.chofer.findMany({ where: { activo: true }, orderBy: { apellido: "asc" } }),
  ]);
  const pendiente = adelantos.filter((a) => !a.anulado && !a.liquidacionId).reduce((s, a) => s + Number(a.importe), 0);
  return (
    <>
      <Encabezado titulo="Adelantos a choferes" subtitulo={`Pendientes de descontar: ${pesos(pendiente)}`} />
      {tienePermiso(u, "adelantos.crear") && <section className="tarjeta mb-5 p-4"><FormAdelanto choferes={choferes.map((c) => ({ valor: String(c.id), etiqueta: `${c.apellido}, ${c.nombre}` }))} /></section>}
      <div className="tarjeta overflow-x-auto">
        {adelantos.length === 0 ? <Vacio>No hay adelantos.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Chofer</th><th>Concepto</th><th>Medio</th><th className="text-right">Importe</th><th>Situación</th><th></th></tr></thead>
            <tbody>
              {adelantos.map((a) => (
                <tr key={a.id} className={a.anulado ? "opacity-50" : ""}>
                  <td>{fecha(a.fecha)}</td><td>{a.chofer.apellido}, {a.chofer.nombre}</td><td>{a.concepto}</td><td>{a.medio ?? "—"}</td><td className="text-right">{pesos(a.importe)}</td>
                  <td>{a.anulado ? <Insignia color="red">Anulado</Insignia> : a.liquidacion ? <Link className="text-marca-700 hover:underline" href={`/liquidaciones/${a.liquidacionId}`}>Descontado en {numeroLiquidacion(a.liquidacion.numero)}</Link> : <Insignia color="amber">Pendiente</Insignia>}</td>
                  <td className="text-right">{!a.anulado && !a.liquidacionId && tienePermiso(u, "adelantos.anular") && <form action={anularAdelantoAccion.bind(null, a.id)}><button className="text-xs text-red-700 hover:underline">Anular</button></form>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
