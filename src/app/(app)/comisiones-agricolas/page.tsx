import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { Encabezado, Insignia, Vacio } from "@/components/ui";

export const metadata = { title: "Comisiones agrícolas" };

export default async function Comisiones() {
  const u = await requerirPermisoPagina("comisiones_agricolas.ver");
  const comisiones = await prisma.comisionAgricola.findMany({ include: { siembra: true }, orderBy: { fecha: "desc" }, take: 300 });
  const pendientes = comisiones.filter((c) => c.estado === "CALCULADA").reduce((a, c) => a + Number(c.importe), 0);
  const aprobadas = comisiones.filter((c) => c.estado === "APROBADA").reduce((a, c) => a + Number(c.importe), 0);
  return (
    <>
      <Encabezado titulo="Comisiones agrícolas" subtitulo={`Calculadas sin aprobar: ${pesos(pendientes)} · Aprobadas: ${pesos(aprobadas)}`}>
        {tienePermiso(u, "comisiones_agricolas.ver") && <Link href="/reglas-comision-agricola" className="btn-secundario">Reglas y escalas</Link>}
      </Encabezado>
      <p className="mb-3 text-sm text-gray-600">Se calculan desde la ficha de cada siembra (con cosecha registrada). Cada comisión guarda rendimiento, regla, base, porcentaje e importe: si la regla cambia después, esta comisión no cambia.</p>
      <div className="tarjeta overflow-x-auto">
        {comisiones.length === 0 ? <Vacio>Todavía no hay comisiones calculadas.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Siembra</th><th>Beneficiario</th><th className="text-right">kg/ha</th><th className="text-right">Base</th><th className="text-right">%</th><th className="text-right">Importe</th><th>Estado</th></tr></thead>
            <tbody>
              {comisiones.map((c) => (
                <tr key={c.id} className={c.estado === "ANULADA" ? "opacity-50" : ""}>
                  <td>{fecha(c.fecha)}</td><td><Link className="text-marca-700 hover:underline" href={`/siembras/${c.siembraId}#comisiones`}>{c.siembra.nombre}</Link></td><td>{c.beneficiario}</td>
                  <td className="text-right">{num(c.rendimientoKgHa)}</td><td className="text-right">{pesos(c.baseImporte)}</td><td className="text-right">{num(c.porcentaje)}</td><td className="text-right font-medium">{pesos(c.importe)}</td>
                  <td><Insignia color={c.estado === "APROBADA" ? "green" : c.estado === "ANULADA" ? "red" : "blue"}>{c.estado}</Insignia></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
