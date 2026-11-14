import Link from "next/link";
import { prisma } from "@/lib/db";
import { resultadoDeSiembra } from "@/lib/agro/resultados";
import { tn as fmtTn, fecha, num, pesos } from "@/lib/formato";
import { numeroViaje } from "@/lib/viajes/calculos";
import { Insignia } from "@/components/ui";
import { calcularComisionAccion, estadoComisionAccion } from "../../comisiones-agricolas/acciones";

const Fila = ({ t, v, ha, tn, fuerte }: { t: React.ReactNode; v: unknown; ha?: unknown; tn?: unknown; fuerte?: boolean }) => (
  <tr className={fuerte ? "border-t font-semibold" : ""}><td>{t}</td><td className="text-right">{pesos(v)}</td><td className="text-right text-gray-600">{ha == null ? "—" : pesos(ha)}</td><td className="text-right text-gray-600">{tn == null ? "—" : pesos(tn)}</td></tr>
);

export async function SeccionSiembra({ siembraId, permisos, ok }: { siembraId: number; permisos: string[]; ok?: string }) {
  const { siembra: s, toneladas, hectareasBase, rendimiento, resultado: r, detalle } = await resultadoDeSiembra(siembraId);
  const ha = Number(s.superficieSembrada);
  const tn = Number(toneladas);
  const x = (v: unknown) => (ha ? Number(v) / ha : null);
  const y = (v: unknown) => (tn ? Number(v) / tn : null);
  const [comisiones, reglas] = await Promise.all([
    prisma.comisionAgricola.findMany({ where: { siembraId }, orderBy: { fecha: "desc" } }),
    prisma.reglaComisionAgricola.findMany({ where: { activo: true, AND: [{ OR: [{ cultivoId: null }, { cultivoId: s.cultivoId }] }, { OR: [{ agronomoId: null }, ...(s.lote.campo.agronomoId ? [{ agronomoId: s.lote.campo.agronomoId }] : [])] }] }, orderBy: { nombre: "asc" } }),
  ]);
  const puede = (p: string) => permisos.includes(p);
  return (
    <>
      <section className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="tarjeta p-4"><p className="text-xs uppercase text-gray-500">Producción</p><p className="text-2xl font-semibold">{num(toneladas)} t</p><p className="text-xs text-gray-500">{s.cosechas.length} cosecha(s)</p></div>
        <div className="tarjeta p-4"><p className="text-xs uppercase text-gray-500">Rendimiento</p><p className="text-2xl font-semibold">{rendimiento.kgHa ? `${num(rendimiento.kgHa)} kg/ha` : "—"}</p><p className="text-xs text-gray-500">{rendimiento.tnHa ? `${num(rendimiento.tnHa)} t/ha sobre ${num(hectareasBase)} ha` : "sin cosecha"}</p></div>
        <div className="tarjeta p-4"><p className="text-xs uppercase text-gray-500">Costo por tonelada</p><p className="text-2xl font-semibold">{r.costoTn ? pesos(r.costoTn) : "—"}</p><p className="text-xs text-gray-500">productivo {r.costoProductivoTn ? pesos(r.costoProductivoTn) : "—"} + logístico</p></div>
        <div className="tarjeta p-4"><p className="text-xs uppercase text-gray-500">Margen</p><p className={`text-2xl font-semibold ${Number(r.margen) < 0 ? "text-red-700" : "text-green-700"}`}>{pesos(r.margen)}</p><p className="text-xs text-gray-500">{r.margenHa ? `${pesos(r.margenHa)} por ha` : ""}</p></div>
      </section>

      <section className="tarjeta mb-5 overflow-x-auto p-4">
        <h2 className="mb-2 text-sm font-semibold">Resultado y composición</h2>
        <table className="w-full text-sm">
          <thead><tr className="text-xs text-gray-500"><th className="text-left">Concepto</th><th className="text-right">Total</th><th className="text-right">Por ha</th><th className="text-right">Por t</th></tr></thead>
          <tbody>
            <Fila t="Ingreso (cosechas × precio)" v={r.ingreso} ha={x(r.ingreso)} tn={y(r.ingreso)} />
            <Fila t="− Insumos (consumos de stock en labores)" v={r.insumos} ha={x(r.insumos)} tn={y(r.insumos)} />
            <Fila t="− Labores (servicios y contratistas)" v={r.labores} ha={x(r.labores)} tn={y(r.labores)} />
            <Fila t="− Maquinaria propia (por ha trabajada)" v={r.maquinaria} ha={x(r.maquinaria)} tn={y(r.maquinaria)} />
            <Fila t="− Gastos asignados / prorrateados" v={r.gastos} ha={x(r.gastos)} tn={y(r.gastos)} />
            <Fila t="= Costo productivo" v={r.costoProductivo} ha={x(r.costoProductivo)} tn={y(r.costoProductivo)} fuerte />
            <Fila t="− Transporte de la cosecha" v={r.transporte} ha={x(r.transporte)} tn={y(r.transporte)} />
            <Fila t="= Costo real total" v={r.costoTotal} ha={x(r.costoTotal)} tn={y(r.costoTotal)} fuerte />
            <Fila t="Margen" v={r.margen} ha={x(r.margen)} tn={y(r.margen)} fuerte />
          </tbody>
        </table>
        <p className="mt-2 text-xs text-gray-500">Labores incluye el combustible cargado a cada labor y el costo propio (mano de obra/operador). Maquinaria propia: mantenimiento, cubiertas, seguros y combustible no cargado a labores de cada máquina en la campaña, repartido por hectárea trabajada. Transporte: propio al costo real (chofer, gastos y combustible del viaje); contratado, lo pagado al fletero.</p>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="tarjeta p-4 text-sm">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Labores ({s.labores.length})</h2>{puede("labores.crear") && <Link href={`/labores/nuevo?siembra=${s.id}`} className="text-marca-700 hover:underline">+ Labor</Link>}</div>
          <ul className="space-y-1">{s.labores.map((l) => <li key={l.id}><Link className="text-marca-700 hover:underline" href={`/labores/${l.id}`}>{fecha(l.fecha)} · {l.tipoLabor.nombre}</Link> — insumos {pesos(l.costoInsumos)} + servicio {pesos(l.costoServicio)}{l.consumos.length ? <span className="text-xs text-gray-500"> ({l.consumos.filter((c) => c.tipo === "CONSUMO").map((c) => c.articulo.nombre).join(", ")})</span> : null}</li>)}</ul>
        </section>
        <section className="tarjeta p-4 text-sm">
          <h2 className="mb-2 font-semibold">Gastos asignados ({s.distribuciones.length})</h2>
          <ul className="space-y-1">{s.distribuciones.map((dd) => <li key={dd.id}><Link className="text-marca-700 hover:underline" href={`/gastos-agricolas/${dd.gastoId}`}>{dd.gasto.descripcion}</Link> — {pesos(dd.importe)} <span className="text-xs text-gray-500">({num(dd.porcentaje)} % de {pesos(dd.gasto.importe)})</span></li>)}</ul>
        </section>
        <section className="tarjeta p-4 text-sm">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Cosechas ({s.cosechas.length})</h2>{puede("planta.crear") && <Link href="/planta/nuevo" className="text-marca-700 hover:underline">+ Ingreso a planta</Link>}</div>
          <ul className="space-y-1">{s.cosechas.map((c) => <li key={c.id}><Link className="text-marca-700 hover:underline" href={`/cosechas/${c.id}`}>{fecha(c.fecha)} · {num(c.toneladas)} t</Link> × {pesos(c.precioTn)} = {pesos(c.ingreso)}{c.humedad ? ` · ${num(c.humedad)} % hum.` : ""}</li>)}</ul>
        </section>
        <section className="tarjeta p-4 text-sm">
          <h2 className="mb-2 font-semibold">Transporte de la cosecha ({detalle.viajes.length} viajes)</h2>
          <ul className="space-y-1">{detalle.viajes.map((v) => <li key={v.id}><Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{numeroViaje(v.numero)}</Link> · {fmtTn(v.toneladas)} t · {v.tipoTransporte === "CONTRATADO" ? "contratado (flete)" : `propio (${v.camion?.patente ?? v.camion?.interno ?? "—"})`} — {pesos(v.costo)}</li>)}</ul>
          {detalle.viajes.length === 0 && <p className="text-gray-500">Vinculá los viajes desde el formulario del viaje (campo “Cosecha”).</p>}
        </section>
      </div>

      <section id="comisiones" className="tarjeta mt-5 p-4 text-sm">
        <h2 className="mb-2 font-semibold">Comisiones agrícolas</h2>
        {ok?.startsWith("error:") && <p className="mb-2 rounded bg-red-50 px-3 py-2 text-red-800">{decodeURIComponent(ok.slice(6))}</p>}
        {ok === "comision" && <p className="mb-2 rounded bg-green-50 px-3 py-2 text-green-800">Comisión calculada.</p>}
        {comisiones.length > 0 && (
          <table className="tabla mb-3">
            <thead><tr><th>Fecha</th><th>Beneficiario</th><th>Regla (copia)</th><th className="text-right">Rend. kg/ha</th><th className="text-right">Base</th><th className="text-right">%</th><th className="text-right">Importe</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              {comisiones.map((c) => {
                const snap = c.reglaSnapshot as { nombre?: string };
                return (
                  <tr key={c.id} className={c.estado === "ANULADA" ? "opacity-50" : ""}>
                    <td>{fecha(c.fecha)}</td><td>{c.beneficiario}</td><td>{snap.nombre}</td><td className="text-right">{num(c.rendimientoKgHa)}</td>
                    <td className="text-right">{pesos(c.baseImporte)} <span className="text-xs text-gray-500">({c.baseTipo.toLowerCase()})</span></td><td className="text-right">{num(c.porcentaje)}</td><td className="text-right font-medium">{pesos(c.importe)}</td>
                    <td><Insignia color={c.estado === "APROBADA" ? "green" : c.estado === "ANULADA" ? "red" : "blue"}>{c.estado}</Insignia></td>
                    <td className="whitespace-nowrap text-right">
                      {c.estado === "CALCULADA" && puede("comisiones_agricolas.aprobar") && <form className="inline" action={estadoComisionAccion.bind(null, c.id, "APROBADA", `/siembras/${siembraId}`)}><button className="text-xs text-green-700 hover:underline">Aprobar</button></form>}
                      {c.estado !== "ANULADA" && puede("comisiones_agricolas.anular") && <form className="ml-2 inline" action={estadoComisionAccion.bind(null, c.id, "ANULADA", `/siembras/${siembraId}`)}><button className="text-xs text-red-700 hover:underline">Anular</button></form>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {puede("comisiones_agricolas.crear") && (reglas.length ? (
          <form action={calcularComisionAccion.bind(null, siembraId)} className="flex flex-wrap items-end gap-2">
            <select name="reglaId" className="input w-auto">{reglas.map((rg) => <option key={rg.id} value={rg.id}>{rg.nombre} — {rg.beneficiario}</option>)}</select>
            <button className="btn-secundario">Calcular comisión</button>
          </form>
        ) : <p className="text-gray-500">No hay reglas de comisión cargadas para este cultivo (Configuración → Reglas de comisión agrícola).</p>)}
      </section>
    </>
  );
}
