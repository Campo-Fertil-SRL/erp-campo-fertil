import Link from "next/link";
import { Decimal } from "decimal.js";
import { notFound } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { Aviso, Encabezado, Insignia, Vacio } from "@/components/ui";
import { opcionesCarga } from "@/lib/flota/consultas";
import { FormMovimientoAcopio } from "../FormAcopio";
import { proveedorDelAcopio, saldoEnPesos, saldosPorFecha, ultimosPreciosAcopio, ultimosPreciosInsumos, valoresDeMovimiento } from "@/lib/flota/acopio";
import { CargasSinFactura } from "../CargasSinFactura";
import { CargasSinRemito } from "../CargasSinRemito";
import { saldosCanje } from "@/lib/flota/canjes";
import { BotonAnularMovAcopio } from "../BotonAnular";
import { ImportarCargas } from "../ImportarCargas";
import { BorrarSeleccionados } from "@/components/BorrarSeleccionados";
import { asignarFacturaAccion, borrarMovimientosAcopioAccion, completarRemitoAccion, completarRemitosAccion, proveedorAcopioAccion } from "../acciones";

export const metadata = { title: "Acopio de combustible" };
const TIPOS: Record<string, [string, string]> = { INGRESO: ["Ingreso", "green"], SALIDA: ["Salida", "blue"], AJUSTE: ["Ajuste", "orange"], INSUMO: ["Insumo", "purple"] };

type Filtros = { desde?: string; hasta?: string; tipo?: string; equipo?: string; producto?: string; canje?: string };
const fechaOk = (t?: string) => (t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? new Date(`${t}T00:00:00Z`) : undefined);
const hayFiltro = (f: Filtros) => !!(f.desde || f.hasta || f.tipo || f.equipo || f.producto || f.canje);
function filtroMovs(f: Filtros) {
  const desde = fechaOk(f.desde), hasta = fechaOk(f.hasta);
  return {
    ...(desde || hasta ? { fecha: { ...(desde ? { gte: desde } : {}), ...(hasta ? { lte: hasta } : {}) } } : {}),
    ...(f.tipo && ["INGRESO", "SALIDA", "INSUMO", "AJUSTE"].includes(f.tipo) ? { tipo: f.tipo } : {}),
    ...(f.equipo && /^\d+$/.test(f.equipo) ? { equipoId: Number(f.equipo) } : {}),
    ...(f.producto ? { producto: f.producto } : {}),
    // FB-431: a cuenta del canje o no afectados al canje
    ...(f.canje === "si" ? { porCanje: true } : f.canje === "no" ? { porCanje: false } : {}),
  };
}

export default async function Acopio({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ corregir?: string; corregido?: string; anulados?: string; desde?: string; hasta?: string; tipo?: string; equipo?: string; producto?: string; canje?: string }> }) {
  const u = await requerirPermisoPagina("combustible.ver");
  const { id } = await params;
  const sp = await searchParams;
  const a = /^\d+$/.test(id) ? await prisma.acopioCombustible.findUnique({ where: { id: Number(id) } }) : null;
  if (!a) notFound();
  const [movs, op, campos, acopios] = await Promise.all([
    // FB-415: filtros por fechas, tipo, equipo y producto
    prisma.movimientoAcopio.findMany({ where: { acopioId: a.id, ...filtroMovs(sp) }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: hayFiltro(sp) ? 2000 : 300 }),
    opcionesCarga(),
    prisma.campo.findMany({ orderBy: { nombre: "asc" }, select: { id: true, nombre: true, activo: true } }),
    prisma.acopioCombustible.findMany({ orderBy: { nombre: "asc" }, select: { id: true, nombre: true, tipo: true, activo: true } }),
  ]);
  const nombreAcopio = new Map(acopios.map((x) => [x.id, x.nombre]));
  // FB-473: el proveedor del acopio aunque no esté guardado (por el nombre o por sus ingresos)
  const provAcopio = await proveedorDelAcopio(a);
  // FB-327: equipo / movilidad asignado a cada chofer: el de su equipo (tractor) o el que lo tiene como chofer asignado
  const [unidadesChofer, equiposChofer] = await Promise.all([
    prisma.unidad.findMany({ where: { activo: true, choferId: { not: null } }, select: { choferId: true, camionId: true } }),
    prisma.equipo.findMany({ where: { activo: true, choferHabitualId: { not: null } }, orderBy: { id: "asc" }, select: { id: true, choferHabitualId: true } }),
  ]);
  const enLista = new Set(op.equipos.map((e) => e.valor));
  const equipoDeChofer: Record<string, string> = {};
  for (const e of equiposChofer) if (enLista.has(String(e.id))) equipoDeChofer[String(e.choferHabitualId)] ??= String(e.id);
  for (const u of unidadesChofer) if (u.choferId && enLista.has(String(u.camionId))) equipoDeChofer[String(u.choferId)] ??= String(u.camionId);
  // FB-337: los responsables de las movilidades también se pueden elegir (con su movilidad)
  const responsables = (await prisma.equipo.findMany({ where: { activo: true, categoria: "MOVILIDAD", responsable: { not: null } }, orderBy: { responsable: "asc" }, select: { id: true, responsable: true, patente: true, interno: true } }))
    .filter((e) => e.responsable!.trim() && enLista.has(String(e.id))).map((e) => ({ nombre: e.responsable!.trim(), equipo: String(e.id), dominio: e.patente ?? e.interno }));
  const [equipos, provs] = await Promise.all([
    prisma.equipo.findMany({ where: { id: { in: movs.map((m) => m.equipoId).filter((x): x is number => !!x) } }, select: { id: true, interno: true, patente: true } }),
    prisma.proveedor.findMany({ where: { id: { in: movs.map((m) => m.proveedorId).filter((x): x is number => !!x) } }, select: { id: true, razonSocial: true } }),
  ]);
  const nombreCampo = new Map(campos.map((c) => [c.id, c.nombre]));
  const destinoDe = (m: (typeof movs)[number]) => {
    if (m.tipo === "INGRESO") return m.vinculadoId ? m.comprobante ?? "Desde otro acopio" : `${provs.find((p) => p.id === m.proveedorId)?.razonSocial ?? ""}`;
    if (m.destino === "CISTERNA") return `A la cisterna: ${m.cisternaId ? nombreAcopio.get(m.cisternaId) ?? "" : ""}`;
    if (m.tipo === "AJUSTE") return m.observaciones ?? "";
    if (m.destino === "EQUIPO") { const e = equipos.find((x) => x.id === m.equipoId); return `Equipo ${e ? e.patente ?? e.interno : ""}`; }
    if (m.destino === "CAMPO") return `Campo ${m.campoId ? nombreCampo.get(m.campoId) ?? `#${m.campoId}` : ""}`;
    return m.destinoTexto || "Otro";
  };
  const puedeAnular = tienePermiso(u, "combustible.anular");
  // FB-402/404: últimos precios para la carga y las cargas que todavía no tienen factura
  const [precios, insumos, sinFactura, saldos, saldo] = await Promise.all([
    ultimosPreciosAcopio(a.id), ultimosPreciosInsumos(),
    prisma.movimientoAcopio.findMany({ where: { acopioId: a.id, tipo: { in: ["SALIDA", "INSUMO"] }, anulado: false }, orderBy: [{ fecha: "asc" }, { id: "asc" }] }),
    saldosPorFecha(a.id, "importe"), // FB-408 / FB-416: el saldo en plata
    saldoEnPesos(a.id),
  ]);
  const eqSF = await prisma.equipo.findMany({ where: { id: { in: sinFactura.map((m) => m.equipoId).filter((x): x is number => !!x) } }, select: { id: true, interno: true, patente: true } });
  const puedeBorrar = puedeAnular && u.rolCodigo === "ADMINISTRADOR"; // FB-387
  // FB-404/432: las cargas (salidas e insumos) para las ventanas de facturas y de remitos
  const cargasAcopio = sinFactura.map((m) => {
              const e = eqSF.find((x) => x.id === m.equipoId);
              return { id: m.id, fecha: fecha(m.fecha), iso: m.fecha.toISOString().slice(0, 10), factura: m.factura, remito: (m.comprobante ?? "").replace(/^R /, ""), producto: m.producto ?? "", detalle: [m.destino === "EQUIPO" && e ? e.patente ?? e.interno : m.destino === "CISTERNA" ? `Cisterna ${m.cisternaId ? nombreAcopio.get(m.cisternaId) ?? "" : ""}` : m.destinoTexto ?? "", m.porCanje ? "Canje" : ""].filter(Boolean).join(" · "), litros: Math.abs(Number(m.litros)), importe: Math.abs(Number(m.importe)) };
            });
  const puedeCorregir = tienePermiso(u, "combustible.crear") && puedeAnular;
  // FB-340: corregir un movimiento (ingreso o salida no anulados; no el ingreso que viene de otro acopio)
  const visibles = sp.anulados ? movs : movs.filter((m) => !m.anulado);
  // Opciones de los filtros: los equipos y productos que tienen movimientos en este acopio
  const [eqFiltro, prodFiltro] = await Promise.all([
    prisma.movimientoAcopio.findMany({ where: { acopioId: a.id, equipoId: { not: null } }, distinct: ["equipoId"], select: { equipoId: true } })
      .then((x) => prisma.equipo.findMany({ where: { id: { in: x.map((m) => m.equipoId!) } }, select: { id: true, interno: true, patente: true }, orderBy: { interno: "asc" } })),
    prisma.movimientoAcopio.findMany({ where: { acopioId: a.id, producto: { not: null } }, distinct: ["producto"], select: { producto: true }, orderBy: { producto: "asc" } }),
  ]);
  const qs = (extra: Record<string, string | undefined>) => { const q = new URLSearchParams(Object.entries({ desde: sp.desde, hasta: sp.hasta, tipo: sp.tipo, equipo: sp.equipo, producto: sp.producto, canje: sp.canje, anulados: sp.anulados, ...extra }).filter(([, v]) => v) as [string, string][]).toString(); return `/flota/acopios/${a.id}${q ? `?${q}` : ""}`; };
  // FB-416: las observaciones solas (producto, remito y factura van en sus columnas; en un insumo, sin «UREA × 2»)
  const obsDe = (m: (typeof movs)[number]) => m.tipo === "AJUSTE" ? "" : m.tipo === "INSUMO" ? (m.observaciones ?? "").split(" · ").slice(1).join(" · ") : m.observaciones ?? "";
  const corregible = (m: (typeof movs)[number]) => !m.anulado && (m.tipo === "SALIDA" || (m.tipo === "INGRESO" && !m.vinculadoId));
  const movCorr = sp.corregir ? movs.find((m) => m.id === Number(sp.corregir) && corregible(m)) : undefined;
  const datosCorr = movCorr ? await valoresDeMovimiento(movCorr.id) : null;
  const corrige = movCorr && datosCorr ? { id: movCorr.id, tipo: datosCorr.tipo, fecha: datosCorr.valores.fecha, valores: datosCorr.valores } : undefined;
  return (
    <>
      <Encabezado titulo={`${a.tipo === "CISTERNA" ? "Cisterna · " : ""}${a.nombre}`} subtitulo={`Saldo ${pesos(saldo.pesos.toString())}${saldo.litrosGasoil && saldo.precioGasoil ? ` · equivale a ${num(saldo.litrosGasoil.toString())} l de gasoil común (a ${pesos(saldo.precioGasoil.toString())}/l)` : ""}${a.ubicacion ? ` · ${a.ubicacion}` : ""}`} volver="/flota/acopios" />
      {(sp.corregido || (sp.corregir && movs.some((m) => m.id === Number(sp.corregir) && m.anulado))) && <Aviso>Movimiento corregido: el original quedó anulado y se registró el corregido.</Aviso>}
      {/* FB-431: acopio de un proveedor: sus movimientos llevan ese proveedor sin pedirlo */}
      {tienePermiso(u, "combustible.crear") && (
        <form action={proveedorAcopioAccion.bind(null, a.id)} className="mb-3 flex flex-wrap items-end gap-2 text-sm">
          <label className="block"><span className="etiqueta">Proveedor del acopio</span><select name="proveedorId" defaultValue={provAcopio.id ?? ""} className="input w-auto"><option value="">— No es de un proveedor —</option>{op.proveedores.map((p) => <option key={p.valor} value={p.valor}>{p.etiqueta}</option>)}</select></label>
          <button className="btn-secundario">Guardar</button>
          <span className="pb-2 text-xs text-gray-500">{provAcopio.deducido ? "Se tomó solo (por el nombre del acopio o sus ingresos); tocá «Guardar» para dejarlo fijo. " : ""}Si el combustible queda en el proveedor, sus cargas e ingresos llevan ese proveedor sin pedirlo.</span>
        </form>
      )}
      {tienePermiso(u, "combustible.crear") && a.activo && (
        <div className="mb-5">
          <FormMovimientoAcopio key={corrige?.id ?? "nuevo"} corrige={corrige} acopioId={a.id} costo={Number(a.costoPromedio)} opciones={{ proveedorAcopio: provAcopio.id ? op.proveedores.find((p) => p.valor === String(provAcopio.id)) ?? null : null, equipos: op.equipos, choferes: op.choferes, proveedores: op.proveedores, cisternas: acopios.filter((x) => x.tipo === "CISTERNA" && x.activo && x.id !== a.id).map((x) => ({ valor: String(x.id), etiqueta: x.nombre })), esCisterna: a.tipo === "CISTERNA", campos: campos.filter((c) => c.activo).map((c) => ({ valor: String(c.id), etiqueta: c.nombre })), equipoDeChofer, responsables, precios, insumos }} />
        </div>
      )}
      {/* FB-392: solo administradores */}{tienePermiso(u, "combustible.crear") && u.rolCodigo === "ADMINISTRADOR" && <ImportarCargas acopioId={a.id} proveedorAcopio={provAcopio.id ? String(provAcopio.id) : ""} litrosAcopio={Number(a.litros)} creditos={Object.fromEntries((await saldosCanje()).map((c) => [String(c.proveedorId), Number(Decimal.max(0, c.disponible.sub(c.sinRecibo)))]))} proveedores={op.proveedores} equipos={op.equipos} cisternas={acopios.filter((x) => x.tipo === "CISTERNA" && x.activo && x.id !== a.id).map((x) => ({ valor: String(x.id), etiqueta: x.nombre }))} />}
      <section className="tarjeta overflow-x-auto p-4">
        {/* FB-372: los anulados no se muestran salvo que se pidan */}
        {(() => { const n = movs.filter((m) => m.anulado).length; return (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">Movimientos</h2>
            <span className="flex flex-wrap gap-2">{tienePermiso(u, "combustible.crear") && <CargasSinRemito cargas={cargasAcopio} guardar={completarRemitosAccion.bind(null, a.id)} />}
            {tienePermiso(u, "combustible.crear") && <CargasSinFactura asignar={asignarFacturaAccion.bind(null, a.id)} remito={completarRemitoAccion.bind(null, a.id)} cargas={cargasAcopio} />}
            {n > 0 && <Link href={qs({ anulados: sp.anulados ? undefined : "1" })} className="btn-secundario !py-1 text-sm">{sp.anulados ? "Ocultar anulados" : `Ver anulados (${n})`}</Link>}</span>
          </div>
        ); })()}
        {/* FB-415: filtros */}
        <form className="mb-3 flex flex-wrap items-end gap-2 text-sm">
          {sp.anulados && <input type="hidden" name="anulados" value="1" />}
          <label className="block"><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={sp.desde} className="input w-auto" /></label>
          <label className="block"><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={sp.hasta} className="input w-auto" /></label>
          <label className="block"><span className="etiqueta">Tipo</span><select name="tipo" defaultValue={sp.tipo ?? ""} className="input w-auto"><option value="">Todos</option><option value="INGRESO">Ingresos</option><option value="SALIDA">Salidas (cargas)</option><option value="INSUMO">Insumos (urea, agua…)</option><option value="AJUSTE">Ajustes</option></select></label>
          <label className="block"><span className="etiqueta">Equipo</span><select name="equipo" defaultValue={sp.equipo ?? ""} className="input w-auto"><option value="">Todos</option>{eqFiltro.map((e) => <option key={e.id} value={e.id}>{e.patente ? `${e.interno} · ${e.patente}` : e.interno}</option>)}</select></label>
          <label className="block"><span className="etiqueta">Canje</span><select name="canje" defaultValue={sp.canje ?? ""} className="input w-auto"><option value="">Todos</option><option value="si">A cuenta del canje</option><option value="no">No afectados al canje</option></select></label>
          <label className="block"><span className="etiqueta">Producto</span><select name="producto" defaultValue={sp.producto ?? ""} className="input w-auto"><option value="">Todos</option>{prodFiltro.map((x) => <option key={x.producto} value={x.producto!}>{x.producto}</option>)}</select></label>
          <button className="btn-secundario">Filtrar</button>
          {hayFiltro(sp) && <Link href={sp.anulados ? `/flota/acopios/${a.id}?anulados=1` : `/flota/acopios/${a.id}`} className="pb-2 text-xs text-gray-500 underline">Quitar filtros</Link>}
          {hayFiltro(sp) && <span className="pb-2 text-gray-600">{visibles.length} movimiento(s) · {num(String(visibles.reduce((t, m) => t + Math.abs(Number(m.litros)), 0)))} l · {pesos(visibles.reduce((t, m) => t + Math.abs(Number(m.importe)), 0))}</span>}
        </form>
        {puedeBorrar && visibles.length > 0 && <BorrarSeleccionados formId="borrar-movs" accion={borrarMovimientosAcopioAccion.bind(null, a.id)} que="movimientos (y las cargas que generaron)" />}
        {visibles.length === 0 ? <Vacio>Sin movimientos.</Vacio> : (
          <table className="tabla">
            <thead><tr>{puedeBorrar && <th />}<th>Fecha</th><th>Tipo</th><th>Producto</th><th>Uso / detalle</th><th>N° remito</th><th>N° factura</th><th className="text-right">Litros</th><th className="text-right">$/l</th><th className="text-right">Importe</th><th className="text-right">Saldo $</th><th>Observaciones</th>{(puedeAnular || puedeCorregir) && <th></th>}</tr></thead>
            <tbody>
              {visibles.map((m) => (
                <tr key={m.id} className={m.anulado ? "text-gray-400 line-through" : ""}>
                  {puedeBorrar && <td>{!m.canjeReciboId && <input type="checkbox" name="sel" value={m.id} form="borrar-movs" aria-label="Elegir para borrar" />}</td>}
                  <td>{fecha(m.fecha)}</td>
                  <td><Insignia color={TIPOS[m.tipo]?.[1]}>{TIPOS[m.tipo]?.[0] ?? m.tipo}</Insignia></td>
                  <td className="whitespace-nowrap text-xs">{m.producto ?? ""}</td>
                  <td>{destinoDe(m)}{m.cargaCombustibleId && <Link href="/flota/combustible" className="ml-1 text-xs text-marca-700 underline">(carga)</Link>}{m.gastoAgricolaId && <span className="ml-1 text-xs text-gray-500">(gasto del campo)</span>}</td>
                  <td className="whitespace-nowrap text-xs">{m.vinculadoId ? "" : (m.comprobante ?? "").replace(/^R /, "")}</td>
                  <td className="whitespace-nowrap text-xs">{m.factura ?? ""}</td>
                  <td className="text-right">{m.tipo === "INSUMO" ? <span className="text-xs text-gray-500">{m.observaciones?.split(" · ")[0].split(" × ")[1] ?? ""} u.</span> : num(m.litros.toString())}</td>
                  <td className="text-right">{pesos(m.precioLitro.toString())}</td>
                  <td className="text-right">{pesos(m.importe.toString())}</td>
                  <td className={`text-right ${saldos.get(m.id)?.lt(0) ? "text-red-700" : ""}`}>{saldos.has(m.id) ? pesos(saldos.get(m.id)!.toString()) : "—"}</td>
                  <td className="text-xs">{obsDe(m)}{m.porCanje && <span className="ml-1"><Insignia color={m.canjeReciboId ? "green" : "amber"}>{m.canjeReciboId ? "Canje · con recibo" : "Canje"}</Insignia></span>}{m.anulado && <Insignia color="red">Anulado</Insignia>}</td>
                  {(puedeAnular || puedeCorregir) && <td className="whitespace-nowrap">
                    {puedeCorregir && corregible(m) && <Link href={`/flota/acopios/${a.id}?corregir=${m.id}`} className="mr-3 text-xs text-marca-700 underline">Corregir</Link>}
                    {puedeAnular && !m.anulado && <BotonAnularMovAcopio id={m.id} />}
                  </td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
