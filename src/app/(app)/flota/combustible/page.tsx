import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { consumosPorEquipo, opcionesCarga } from "@/lib/flota/consultas";
import { numeroViaje } from "@/lib/viajes/calculos";
import { fecha, num, pesos } from "@/lib/formato";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { SolapasFlota } from "@/components/SolapasFlota";
import { FormCarga } from "../FormCarga";
import { anularCargaAccion } from "../acciones";

export const metadata = { title: "Combustible" };

export default async function Combustible({ searchParams }: { searchParams: Promise<{ equipo?: string; desde?: string; hasta?: string }> }) {
  const u = await requerirPermisoPagina("combustible.ver");
  const sp = await searchParams;
  const where: Record<string, unknown> = { activo: true };
  if (sp.equipo) where.equipoId = Number(sp.equipo);
  if (sp.desde || sp.hasta) where.fecha = { ...(sp.desde ? { gte: new Date(`${sp.desde}T00:00:00Z`) } : {}), ...(sp.hasta ? { lte: new Date(`${sp.hasta}T00:00:00Z`) } : {}) };
  const [cargas, consumos, opciones] = await Promise.all([
    prisma.cargaCombustible.findMany({ where, include: { equipo: true, chofer: true, proveedor: true, viaje: true, labor: { include: { tipoLabor: true } } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: 200 }),
    consumosPorEquipo(),
    opcionesCarga(),
  ]);
  const total = cargas.reduce((a, c) => ({ litros: a.litros + Number(c.litros), importe: a.importe + Number(c.importe) }), { litros: 0, importe: 0 });
  const puedeAnular = tienePermiso(u, "combustible.anular");
  return (
    <>
      <SolapasFlota permisos={u.permisos} actual="/flota/combustible" />
      <Encabezado titulo="Flota · Combustible" subtitulo={`${cargas.length} cargas · ${num(total.litros)} l · ${pesos(total.importe)}`} />
      {tienePermiso(u, "combustible.crear") && <div className="mb-5"><FormCarga opciones={opciones} /></div>}

      <section className="tarjeta mb-5 overflow-x-auto p-4">
        <h2 className="mb-2 font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">Consumo por equipo</h2>
        {consumos.length === 0 ? <Vacio>Todavía no hay cargas.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Equipo</th><th className="text-right">Cargas</th><th className="text-right">Litros</th><th className="text-right">Gasto</th><th className="text-right">Km medidos</th><th className="text-right">Km/l</th><th className="text-right">l/100 km</th><th className="text-right">$ por km</th><th>Alertas</th></tr></thead>
            <tbody>
              {consumos.map((c) => (
                <tr key={c.equipo.id}>
                  <td className="font-medium">{c.equipo.interno}</td>
                  <td className="text-right">{c.cargas}</td>
                  <td className="text-right">{num(c.litros.toString())}</td>
                  <td className="text-right">{pesos(c.importe.toString())}</td>
                  <td className="text-right">{c.resumen ? num(c.resumen.km) : "—"}</td>
                  <td className="text-right">{c.resumen ? num(c.resumen.kmPorLitro.toString()) : "—"}</td>
                  <td className="text-right">{c.resumen ? num(c.resumen.litrosCada100.toString()) : "—"}</td>
                  <td className="text-right">{c.resumen ? pesos(c.resumen.costoKm.toString()) : "—"}</td>
                  <td className="text-xs">{c.anormales.map((a) => <div key={a.cargaId}><Insignia color="orange">+{num(a.desvioPorc.toString())} %</Insignia> {num(a.desde)}–{num(a.hasta)} km: {num(a.litrosCada100.toString())} l/100 km</div>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-2 text-xs text-gray-500">El consumo se mide entre cargas con tanque lleno. Se alerta un tramo que consume más de {consumos[0]?.tolerancia ?? 15} % sobre el promedio del equipo (parámetro CONSUMO_DESVIO_PORC).</p>
      </section>

      <form className="mb-3 flex flex-wrap gap-2">
        <select name="equipo" defaultValue={sp.equipo ?? ""} className="input w-auto"><option value="">Todos los equipos</option>{opciones.equipos.map((e) => <option key={e.valor} value={e.valor}>{e.etiqueta}</option>)}</select>
        <input type="date" name="desde" defaultValue={sp.desde} className="input w-auto" />
        <input type="date" name="hasta" defaultValue={sp.hasta} className="input w-auto" />
        <button className="btn-secundario">Filtrar</button>
      </form>
      <div className="tarjeta overflow-x-auto">
        {cargas.length === 0 ? <Vacio>No hay cargas con estos filtros.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Equipo</th><th>Chofer</th><th>Proveedor</th><th className="text-right">Litros</th><th className="text-right">$/l</th><th className="text-right">Importe</th><th className="text-right">Km / horas</th><th>Lleno</th><th>Imputado a</th><th></th></tr></thead>
            <tbody>
              {cargas.map((c) => (
                <tr key={c.id}>
                  <td className="whitespace-nowrap">{fecha(c.fecha)}</td>
                  <td className="font-medium">{c.equipo.interno}</td>
                  <td>{c.chofer ? `${c.chofer.apellido}, ${c.chofer.nombre}` : "—"}</td>
                  <td>{c.proveedor?.razonSocial ?? "—"}</td>
                  <td className="text-right">{num(c.litros)}</td>
                  <td className="text-right">{pesos(c.precioLitro)}</td>
                  <td className="text-right whitespace-nowrap">{pesos(c.importe)}</td>
                  <td className="text-right">{c.odometro != null ? num(c.odometro) : c.horometro != null ? `${num(c.horometro)} h` : "—"}</td>
                  <td>{c.tanqueLleno ? "Sí" : "No"}</td>
                  <td className="text-xs">{c.viaje ? <a className="text-marca-700 hover:underline" href={`/viajes/${c.viaje.id}`}>{numeroViaje(c.viaje.numero)}</a> : c.labor ? <a className="text-marca-700 hover:underline" href={`/labores/${c.labor.id}`}>{c.labor.tipoLabor.nombre}</a> : "Equipo"}</td>
                  <td className="text-right">{puedeAnular && <form action={anularCargaAccion.bind(null, c.id)}><button className="text-xs text-red-700 hover:underline">Anular</button></form>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
