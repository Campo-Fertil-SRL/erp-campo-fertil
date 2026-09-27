import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { calcularAgronomosAccion } from "./acciones";

export const metadata = { title: "Comisiones agrícolas" };

export default async function Comisiones({ searchParams }: { searchParams: Promise<{ msg?: string; agronomo?: string }> }) {
  const u = await requerirPermisoPagina("comisiones_agricolas.ver");
  const sp = await searchParams;
  const agronomoId = Number(sp.agronomo) || undefined;
  const [comisiones, agronomos, camposSinAgronomo] = await Promise.all([
    prisma.comisionAgricola.findMany({ where: agronomoId ? { agronomoId } : {}, include: { siembra: true, agronomo: true }, orderBy: { fecha: "desc" }, take: 300 }),
    prisma.agronomo.findMany({ where: { activo: true }, include: { campos: { where: { activo: true }, select: { nombre: true } }, comisiones: { where: { estado: { in: ["CALCULADA", "APROBADA"] } }, select: { estado: true, importe: true } } }, orderBy: { nombre: "asc" } }),
    prisma.campo.count({ where: { activo: true, agronomoId: null } }),
  ]);
  const suma = (xs: { importe: unknown }[]) => xs.reduce((a, c) => a + Number(c.importe), 0);
  const pendientes = suma(comisiones.filter((c) => c.estado === "CALCULADA"));
  const aprobadas = suma(comisiones.filter((c) => c.estado === "APROBADA"));
  return (
    <>
      <Encabezado titulo="Comisiones agrícolas" subtitulo={`Calculadas sin aprobar: ${pesos(pendientes)} · Aprobadas: ${pesos(aprobadas)}`}>
        {tienePermiso(u, "comisiones_agricolas.crear") && <form action={calcularAgronomosAccion}><button className="btn-primario">Calcular comisiones de agrónomos</button></form>}
        <Link href="/reglas-comision-agricola" className="btn-secundario">Reglas y escalas</Link>
      </Encabezado>
      {sp.msg && <Aviso tipo="info">{sp.msg}</Aviso>}
      <p className="mb-3 text-sm text-gray-600">
        Cada campo tiene su ingeniero agrónomo. Después de la cosecha, “Calcular comisiones de agrónomos” aplica a cada siembra cosechada la regla de su agrónomo (por escalas de rendimiento) — también se puede calcular una por una desde la ficha de la siembra.
        Cada comisión guarda rendimiento, regla, base, porcentaje e importe: si la regla cambia después, esta comisión no cambia.
      </p>

      <section className="tarjeta mb-5 overflow-x-auto">
        {agronomos.length === 0 ? <Vacio>No hay ingenieros agrónomos cargados (Agricultura → Ingenieros agrónomos).</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Ingeniero agrónomo</th><th>Campos a su cargo</th><th className="text-right">Calculado sin aprobar</th><th className="text-right">Aprobado</th><th /></tr></thead>
            <tbody>{agronomos.map((a) => (
              <tr key={a.id}>
                <td className="font-medium"><Link className="text-marca-700 hover:underline" href={`/agronomos/${a.id}`}>{a.nombre}</Link></td>
                <td>{a.campos.map((c) => c.nombre).join(", ") || <span className="text-orange-700">sin campos asignados</span>}</td>
                <td className="text-right">{pesos(suma(a.comisiones.filter((c) => c.estado === "CALCULADA")))}</td>
                <td className="text-right">{pesos(suma(a.comisiones.filter((c) => c.estado === "APROBADA")))}</td>
                <td><Link className="text-xs text-marca-700 hover:underline" href={`/comisiones-agricolas?agronomo=${a.id}`}>ver comisiones</Link></td>
              </tr>
            ))}</tbody>
          </table>
        )}
        {camposSinAgronomo > 0 && <p className="p-3 text-xs text-orange-700">{camposSinAgronomo} campo(s) sin ingeniero agrónomo asignado: asignalo en la ficha de cada campo.</p>}
      </section>

      {agronomoId && <p className="mb-2 text-sm">Mostrando solo las comisiones de {agronomos.find((a) => a.id === agronomoId)?.nombre ?? "este agrónomo"} · <Link className="text-marca-700 hover:underline" href="/comisiones-agricolas">ver todas</Link></p>}
      <div className="tarjeta overflow-x-auto">
        {comisiones.length === 0 ? <Vacio>Todavía no hay comisiones calculadas.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Siembra</th><th>Beneficiario</th><th className="text-right">kg/ha</th><th className="text-right">Base</th><th className="text-right">%</th><th className="text-right">Importe</th><th>Estado</th></tr></thead>
            <tbody>
              {comisiones.map((c) => (
                <tr key={c.id} className={c.estado === "ANULADA" ? "opacity-50" : ""}>
                  <td>{fecha(c.fecha)}</td><td><Link className="text-marca-700 hover:underline" href={`/siembras/${c.siembraId}#comisiones`}>{c.siembra.nombre}</Link></td><td>{c.agronomo?.nombre ?? c.beneficiario}</td>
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
