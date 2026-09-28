import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { calcularAgronomosAccion } from "./acciones";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Comisiones agrícolas" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "fecha", titulo: "Fecha" }, { clave: "siembra", titulo: "Siembra", fija: true }, { clave: "beneficiario", titulo: "Beneficiario" },
  { clave: "kgHa", titulo: "kg/ha", numerica: true }, { clave: "base", titulo: "Base", numerica: true }, { clave: "porcentaje", titulo: "%", numerica: true },
  { clave: "importe", titulo: "Importe", numerica: true }, { clave: "estado", titulo: "Estado" },
];

export default async function Comisiones({ searchParams }: { searchParams: Promise<{ msg?: string; agronomo?: string; vista?: string }> }) {
  const u = await requerirPermisoPagina("comisiones_agricolas.ver");
  const sp = await searchParams;
  const vistas = await vistasPantalla(u, "comisiones-agricolas", sp, "/comisiones-agricolas");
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
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>Todavía no hay comisiones calculadas.</Vacio>}
        filas={comisiones.map((c) => ({
          id: c.id, clase: c.estado === "ANULADA" ? "opacity-50" : undefined,
          celdas: {
            fecha: cel(fecha(c.fecha), c.fecha),
            siembra: cel(<Link className="text-marca-700 hover:underline" href={`/siembras/${c.siembraId}#comisiones`}>{c.siembra.nombre}</Link>, c.siembra.nombre),
            beneficiario: cel(c.agronomo?.nombre ?? c.beneficiario ?? "—", c.agronomo?.nombre ?? c.beneficiario),
            kgHa: cel(num(c.rendimientoKgHa), c.rendimientoKgHa), base: cel(pesos(c.baseImporte), c.baseImporte), porcentaje: cel(num(c.porcentaje), c.porcentaje),
            importe: cel(<span className="font-medium">{pesos(c.importe)}</span>, c.importe),
            estado: cel(<Insignia color={c.estado === "APROBADA" ? "green" : c.estado === "ANULADA" ? "red" : "blue"}>{c.estado}</Insignia>, c.estado),
          },
        }))}
      />
    </>
  );
}
