import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado, Insignia, Kpi, Vacio } from "@/components/ui";
import { fecha, num, pesos } from "@/lib/formato";
import { nombreEstadoServicio, OPERACIONES } from "@/lib/planta/calculos";
import { completarMermas, numeroIngreso } from "@/lib/planta/servicio";
import { completarMermasAccion } from "./acciones";

export const metadata = { title: "Planta · Ingresos" };
const COLOR_OP: Record<string, string> = { PROPIO: "green", ACOPIO: "blue", COMPRA: "amber", CANJE: "purple" };
const ini = () => new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10); // últimos 60 días

/** Ingresos de cereal a la planta (FB-160) con filtros y totales. */
export default async function IngresosPlanta({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const sp = await searchParams;
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(sp.desde ?? "") ? sp.desde! : ini();
  const hasta = /^\d{4}-\d{2}-\d{2}$/.test(sp.hasta ?? "") ? sp.hasta! : new Date().toISOString().slice(0, 10);
  const where = {
    fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) },
    ...(sp.cereal ? { productoId: Number(sp.cereal) } : {}), ...(sp.productor ? { productorId: Number(sp.productor) } : {}),
    ...(sp.operacion ? { operacion: sp.operacion } : {}), ...(sp.anulados === "1" ? {} : { anulado: false }),
  };
  const [ingresos, cereales, productores] = await Promise.all([
    prisma.ingresoPlanta.findMany({ where, include: { producto: true, productor: true, silo: true, viaje: { select: { numero: true } } }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: 1000 }),
    prisma.productoCarga.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.cliente.findMany({ where: { ingresosPlanta: { some: {} } }, orderBy: { razonSocial: "asc" } }),
  ]);
  // FB-193: ingresos ya cargados con puntos de humedad y merma en 0
  const faltan = tienePermiso(u, "planta.editar") ? await completarMermas(u.id, false) : { cantidad: 0, kg: 0 };
  const validos = ingresos.filter((i) => !i.anulado);
  const suma = (f: (i: (typeof validos)[number]) => number) => validos.reduce((a, i) => a + f(i), 0);
  const aPlanta = validos.filter((i) => !i.directo);
  return (
    <>
      <Encabezado titulo="Planta · Ingresos" subtitulo="Cereal que entra a la planta (o va directo al cliente), con lo declarado, lo medido y los servicios">
        <Link href="/planta/egresos" className="btn-secundario">Egresos</Link>
        <Link href="/planta/stock" className="btn-secundario">Stock</Link>
        <Link href="/planta/servicios" className="btn-secundario">Servicios</Link>
        {tienePermiso(u, "planta.crear") && <Link href="/planta/nuevo" className="btn-primario">+ Nuevo ingreso</Link>}
      </Encabezado>
      {sp.mermas && <div className="mb-3"><Aviso>Merma por humedad completada en {sp.mermas} ingreso(s).</Aviso></div>}
      {faltan.cantidad > 0 && (
        <form action={completarMermasAccion} className="tarjeta mb-4 flex flex-wrap items-center justify-between gap-2 border-amber-300 bg-amber-50 p-3 text-sm">
          <span>Hay <b>{faltan.cantidad}</b> ingreso(s) con puntos de humedad y la merma en 0. Calcularla (kg × puntos / 100) los deja con <b>{num(faltan.kg)} kg</b> de merma en total.</span>
          <button className="btn-primario">Calcular mermas</button>
        </form>
      )}
      <form className="tarjeta mb-4 flex flex-wrap items-end gap-2 p-3">
        <label><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={desde} className="input w-auto" /></label>
        <label><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={hasta} className="input w-auto" /></label>
        <label><span className="etiqueta">Cereal</span><select name="cereal" defaultValue={sp.cereal ?? ""} className="input w-auto"><option value="">Todos</option>{cereales.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label><span className="etiqueta">Productor</span><select name="productor" defaultValue={sp.productor ?? ""} className="input w-56"><option value="">Todos</option>{productores.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}</select></label>
        <label><span className="etiqueta">De quién es</span><select name="operacion" defaultValue={sp.operacion ?? ""} className="input w-auto"><option value="">Todos</option>{OPERACIONES.map(([k, t]) => <option key={k} value={k}>{t.split(" (")[0]}</option>)}</select></label>
        <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" name="anulados" value="1" defaultChecked={sp.anulados === "1"} /> Ver anulados</label>
        <button className="btn-secundario">Filtrar</button>
      </form>
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Kpi titulo="Ingresos" valor={validos.length} detalle={`${aPlanta.length} a planta · ${validos.length - aPlanta.length} directo`} />
        <Kpi titulo="Kg con merma a planta" valor={num(suma((i) => (i.directo ? 0 : i.kgConMerma)))} detalle={`${num(suma((i) => (i.directo ? 0 : i.mermaKg)))} kg de merma`} />
        <Kpi titulo="Kg declarados" valor={num(suma((i) => i.kgDeclarado ?? 0))} detalle={`Medido sin merma: ${num(suma((i) => i.kgSinMerma))}`} />
        <Kpi titulo="Servicios (final)" valor={pesos(suma((i) => Number(i.totalServicios)))} detalle={`U$D ${num(suma((i) => Number(i.totalUsd)).toFixed(2))}`} />
      </div>
      <div className="tarjeta overflow-x-auto p-0">
        {ingresos.length === 0 ? <div className="p-4"><Vacio>No hay ingresos con esos filtros.</Vacio></div> : (
          <table className="tabla text-sm">
            <thead><tr><th>N°</th><th>Fecha</th><th>Cereal</th><th>Productor</th><th>De quién</th><th>CP / CTG</th><th>Silo</th><th className="text-right">Kg decl.</th><th className="text-right">Kg s/merma</th><th className="text-right">Merma</th><th className="text-right">Kg c/merma</th><th className="text-right">Hum. %</th><th className="text-right">Puntos</th><th className="text-right">Servicios</th><th>Estado</th></tr></thead>
            <tbody>
              {ingresos.map((i) => (
                <tr key={i.id} className={i.anulado ? "opacity-50 line-through" : ""}>
                  <td className="whitespace-nowrap"><Link className="text-marca-700 hover:underline" href={`/planta/${i.id}`}>{numeroIngreso(i.numero)}</Link></td>
                  <td className="whitespace-nowrap">{fecha(i.fecha)}</td>
                  <td>{i.producto.nombre}</td>
                  <td>{i.productor.razonSocial}</td>
                  <td><Insignia color={COLOR_OP[i.operacion]}>{OPERACIONES.find(([k]) => k === i.operacion)?.[1].split(" (")[0]}</Insignia>{i.directo && <span className="ml-1 text-xs text-gray-600">directo</span>}</td>
                  <td className="text-xs">{[i.cartaPorte, i.ctg].filter(Boolean).join(" · ") || "—"}{i.viaje && <div className="text-gray-500">V-{String(i.viaje.numero).padStart(5, "0")}</div>}</td>
                  <td>{i.silo?.nombre ?? "—"}</td>
                  <td className="text-right">{i.kgDeclarado != null ? num(i.kgDeclarado) : "—"}</td>
                  <td className="text-right">{num(i.kgSinMerma)}</td>
                  <td className="text-right">{num(i.mermaKg)}</td>
                  <td className="text-right font-medium">{num(i.kgConMerma)}</td>
                  <td className="text-right">{i.humedad ? num(i.humedad.toString()) : "—"}</td>
                  <td className="text-right">{i.puntos ? num(i.puntos.toString()) : "—"}</td>
                  <td className="text-right">{Number(i.totalServicios) ? pesos(i.totalServicios) : "—"}</td>
                  <td className="text-xs">{Number(i.totalUsd) ? nombreEstadoServicio(i.estadoServicios) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
