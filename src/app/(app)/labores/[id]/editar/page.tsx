import { notFound } from "next/navigation";
import { Decimal } from "decimal.js";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado } from "@/components/ui";
import { SIN_LOTE } from "@/lib/agro/lotesTipos";
import { FormLabor } from "../../FormLabor";
import { datosFormLabor } from "../../datosForm";

export const metadata = { title: "Modificar labor" };

/** Número para el formulario: con coma decimal (el punto se toma como separador de miles). */
const c = (v: Decimal | { toString(): string } | null | undefined) => (v === null || v === undefined ? "" : new Decimal(v.toString()).toDecimalPlaces(4).toString().replace(".", ","));

/** FB-343: corregir una labor cargada (sin anularla y volver a cargarla). */
export default async function EditarLabor({ params }: { params: Promise<{ id: string }> }) {
  await requerirPermisoPagina("labores.editar");
  const id = Number((await params).id);
  const l0 = Number.isInteger(id) ? await prisma.labor.findUnique({ where: { id }, include: { consumos: true, insumosManuales: { orderBy: { id: "asc" } } } }) : null;
  if (!l0) notFound();
  // FB-366: labor repartida: se modifica entera (todas sus partes juntas)
  const partesG = l0.grupo && !l0.anulada ? await prisma.labor.findMany({ where: { grupo: l0.grupo, anulada: false }, orderBy: { id: "asc" }, include: { consumos: true, insumosManuales: { orderBy: { id: "asc" } } } }) : [];
  const enGrupo = partesG.length > 1;
  const sumar = (k: "horas" | "combustibleLitros" | "costoServicio") => partesG.some((x) => x[k] !== null) ? partesG.reduce((t, x) => t.add(x[k]?.toString() ?? 0), new Decimal(0)) : null;
  const l = enGrupo ? { ...l0, consumos: partesG.flatMap((x) => x.consumos), insumosManuales: partesG.flatMap((x) => x.insumosManuales), hectareas: partesG.reduce((t, x) => t.add(x.hectareas.toString()), new Decimal(0)), horas: sumar("horas"), combustibleLitros: sumar("combustibleLitros"), costoServicio: sumar("costoServicio") ?? new Decimal(0) } : l0;
  const { props } = await datosFormLabor();
  const volver = `/labores/${id}`;
  if (l.anulada) return (<><Encabezado titulo="Modificar labor" volver={volver} /><Aviso tipo="error">La labor está anulada: no se puede modificar.</Aviso></>);

  // Lo que consumió esta labor vuelve al stock al guardar: se muestra como disponible
  const consumos = l.consumos.filter((m) => m.tipo === "CONSUMO");
  const stock = { ...props.stock };
  const lotesStock = Object.fromEntries(Object.entries(props.lotesStock).map(([k, v]) => [k, v.map((x) => ({ ...x }))]));
  for (const m of consumos) {
    const k = `${m.articuloId}-${m.depositoId}`, cant = new Decimal(m.cantidad.toString()).abs();
    stock[k] = { cantidad: new Decimal(stock[k]?.cantidad ?? 0).add(cant).toString(), costo: stock[k]?.costo ?? m.costoUnitario.toString() };
    const ls = (lotesStock[k] ??= []), lote = m.loteProveedor ?? "", e = ls.find((x) => x.lote === lote);
    if (e) e.cantidad = new Decimal(e.cantidad).add(cant).toString();
    else ls.push({ lote, vencimiento: m.vencimiento ? m.vencimiento.toISOString().slice(0, 10) : null, cantidad: cant.toString() });
  }

  // Insumos: primero los del stock, después los cargados a mano (se pasan a «cantidad × valor por unidad»)
  const ins: Record<string, string> = {};
  let i = 0;
  // En una labor repartida, cada insumo se junta (total de todas las partes)
  const juntos = new Map<string, { articuloId: number; depositoId: number; lote: string; cant: Decimal }>();
  for (const m of consumos) {
    const k = `${m.articuloId}-${m.depositoId}-${m.loteProveedor ?? ""}`;
    const x = juntos.get(k) ?? { articuloId: m.articuloId, depositoId: m.depositoId, lote: m.loteProveedor || SIN_LOTE, cant: new Decimal(0) };
    x.cant = x.cant.add(new Decimal(m.cantidad.toString()).abs());
    juntos.set(k, x);
  }
  for (const m of juntos.values()) {
    Object.assign(ins, { [`origen_${i}`]: "STOCK", [`art_${i}`]: String(m.articuloId), [`dep_${i}`]: String(m.depositoId), [`cant_${i}`]: c(m.cant), [`lote_${i}`]: m.lote });
    i++;
  }
  if (enGrupo) {
    // Cargados a mano: se juntan como «cantidad × valor por unidad» (sin cantidad: 1 × el total), que se reparte por ha al guardar
    const man = new Map<string, { descripcion: string; categoria: string; unidad: string; usd: boolean; fecha: string; cant: Decimal | null; total: Decimal }>();
    for (const m of l.insumosManuales) {
      const usd = m.moneda === "USD", fechaC = m.fechaCompra ? m.fechaCompra.toISOString().slice(0, 10) : "";
      const k = [m.descripcion, m.categoria, m.unidad ?? "", m.moneda, fechaC].join("|");
      const x = man.get(k) ?? { descripcion: m.descripcion, categoria: m.categoria, unidad: m.unidad ?? "", usd, fecha: fechaC, cant: new Decimal(0), total: new Decimal(0) };
      const cant = m.cantidad && !new Decimal(m.cantidad.toString()).isZero() ? new Decimal(m.cantidad.toString()) : null;
      x.cant = cant && x.cant ? x.cant.add(cant) : null;
      x.total = x.total.add((usd ? m.importeUsd ?? m.importe : m.importe).toString());
      man.set(k, x);
    }
    for (const m of man.values()) {
      const cant = m.cant && !m.cant.isZero() ? m.cant : null;
      Object.assign(ins, { [`origen_${i}`]: "MANUAL", [`desc_${i}`]: m.descripcion, [`cat_${i}`]: m.categoria, [`mcant_${i}`]: cant ? c(cant) : "1", [`uni_${i}`]: m.unidad, [`val_${i}`]: c(cant ? m.total.div(cant) : m.total), [`mon_${i}`]: m.usd ? "USD" : "ARS", [`fecha_${i}`]: m.fecha });
      i++;
    }
  }
  for (const m of enGrupo ? [] : l.insumosManuales) {
    const usd = m.moneda === "USD";
    const total = new Decimal((usd ? m.importeUsd ?? m.importe : m.importe).toString());
    const cant = m.cantidad && !new Decimal(m.cantidad.toString()).isZero() ? new Decimal(m.cantidad.toString()) : null;
    const valor = cant ? (m.valor && !m.porHa && new Decimal(m.valor.toString()).mul(cant).sub(total).abs().lt(1) ? new Decimal(m.valor.toString()) : total.div(cant)) : total;
    Object.assign(ins, { [`origen_${i}`]: "MANUAL", [`desc_${i}`]: m.descripcion, [`cat_${i}`]: m.categoria, [`mcant_${i}`]: cant ? c(cant) : "1", [`uni_${i}`]: m.unidad ?? "", [`val_${i}`]: c(valor), [`mon_${i}`]: usd ? "USD" : "ARS", [`fecha_${i}`]: m.fechaCompra ? m.fechaCompra.toISOString().slice(0, 10) : "" });
    i++;
  }

  const servicio = l.contratistaId ? "TERCERO" : l.equipoId || l.horas || l.operador || l.combustibleLitros || new Decimal(l.costoServicio.toString()).isZero() ? "PROPIO" : "";
  const ha = new Decimal(l.hectareas.toString());
  const precioHa = l.precioHa ?? (servicio === "TERCERO" && !ha.isZero() && !new Decimal(l.costoServicio.toString()).isZero() ? new Decimal(l.costoServicio.toString()).div(ha).toDecimalPlaces(2) : null);
  const inicial: Record<string, string> = {
    fecha: l.fecha.toISOString().slice(0, 10), campaniaId: String(l.campaniaId), campoId: l.campoId ? String(l.campoId) : "", loteId: l.loteId ? String(l.loteId) : "", siembraId: l.siembraId ? String(l.siembraId) : "",
    tipoLaborId: String(l.tipoLaborId), hectareas: c(l.hectareas), servicio, equipoId: l.equipoId ? String(l.equipoId) : "", operador: l.operador ?? "", remitoTercero: l.remitoTercero ?? "", horas: c(l.horas), combustibleLitros: c(l.combustibleLitros),
    contratistaId: l.contratistaId ? String(l.contratistaId) : "", precioHa: c(precioHa), monedaPrecio: l.precioHa ? l.monedaPrecio ?? "ARS" : "ARS", ...(l.dolarPrecio ? { cotizacion: c(l.dolarPrecio) } : {}),
    costoServicio: servicio ? "" : c(l.costoServicio), observaciones: l.observaciones ?? "",
  };
  return (
    <>
      <Encabezado titulo={`Modificar labor #${id}`} subtitulo="Corregí lo que esté mal. Al guardar, los insumos que había descontado vuelven al stock y se descuentan los que quedan cargados." volver={volver} />
      {enGrupo && <Aviso tipo="info">Labor repartida en {partesG.length} campos / lotes: se modifica entera. Los insumos, el servicio, las horas y el combustible son el total y se reparten por las hectáreas de cada uno.</Aviso>}
      <FormLabor {...props} stock={stock} lotesStock={lotesStock} inicial={inicial} editarId={id} inicialInsumos={ins}
        {...(enGrupo ? { editarGrupo: l0.grupo!, inicialPartes: partesG.map((x) => ({ campoId: x.campoId ? String(x.campoId) : "", loteId: x.loteId ? String(x.loteId) : "", siembraId: x.siembraId ? String(x.siembraId) : "", ha: c(x.hectareas) })) } : {})} />
    </>
  );
}
