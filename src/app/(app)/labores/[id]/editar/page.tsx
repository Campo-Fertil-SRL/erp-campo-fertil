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
  const l = Number.isInteger(id) ? await prisma.labor.findUnique({ where: { id }, include: { consumos: true, insumosManuales: { orderBy: { id: "asc" } } } }) : null;
  if (!l) notFound();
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
  for (const m of consumos) {
    Object.assign(ins, { [`origen_${i}`]: "STOCK", [`art_${i}`]: String(m.articuloId), [`dep_${i}`]: String(m.depositoId), [`cant_${i}`]: c(new Decimal(m.cantidad.toString()).abs()), [`lote_${i}`]: m.loteProveedor || SIN_LOTE });
    i++;
  }
  for (const m of l.insumosManuales) {
    const usd = m.moneda === "USD";
    const total = new Decimal((usd ? m.importeUsd ?? m.importe : m.importe).toString());
    const cant = m.cantidad && !new Decimal(m.cantidad.toString()).isZero() ? new Decimal(m.cantidad.toString()) : null;
    const valor = cant ? (m.valor && !m.porHa && new Decimal(m.valor.toString()).mul(cant).sub(total).abs().lt(1) ? new Decimal(m.valor.toString()) : total.div(cant)) : total;
    Object.assign(ins, { [`origen_${i}`]: "MANUAL", [`desc_${i}`]: m.descripcion, [`cat_${i}`]: m.categoria, [`mcant_${i}`]: cant ? c(cant) : "1", [`uni_${i}`]: m.unidad ?? "", [`val_${i}`]: c(valor), [`mon_${i}`]: usd ? "USD" : "ARS", [`fecha_${i}`]: m.fechaCompra ? m.fechaCompra.toISOString().slice(0, 10) : "" });
    i++;
  }

  const servicio = l.contratistaId ? "TERCERO" : l.equipoId || l.horas || l.operador || l.combustibleLitros || new Decimal(l.costoServicio.toString()).isZero() ? "PROPIO" : "";
  const ha = new Decimal(l.hectareas.toString());
  const precioHa = l.precioHa ?? (servicio === "TERCERO" && !ha.isZero() ? new Decimal(l.costoServicio.toString()).div(ha).toDecimalPlaces(2) : null);
  const inicial: Record<string, string> = {
    fecha: l.fecha.toISOString().slice(0, 10), campaniaId: String(l.campaniaId), campoId: l.campoId ? String(l.campoId) : "", loteId: l.loteId ? String(l.loteId) : "", siembraId: l.siembraId ? String(l.siembraId) : "",
    tipoLaborId: String(l.tipoLaborId), hectareas: c(l.hectareas), servicio, equipoId: l.equipoId ? String(l.equipoId) : "", operador: l.operador ?? "", horas: c(l.horas), combustibleLitros: c(l.combustibleLitros),
    contratistaId: l.contratistaId ? String(l.contratistaId) : "", precioHa: c(precioHa), monedaPrecio: l.precioHa ? l.monedaPrecio ?? "ARS" : "ARS", ...(l.dolarPrecio ? { cotizacion: c(l.dolarPrecio) } : {}),
    costoServicio: servicio ? "" : c(l.costoServicio), observaciones: l.observaciones ?? "",
  };
  return (
    <>
      <Encabezado titulo={`Modificar labor #${id}`} subtitulo="Corregí lo que esté mal. Al guardar, los insumos que había descontado vuelven al stock y se descuentan los que quedan cargados." volver={volver} />
      {l.grupo && <Aviso tipo="info">Esta labor es una parte de una labor repartida en varios campos / lotes: se modifica solo esta parte.</Aviso>}
      <FormLabor {...props} stock={stock} lotesStock={lotesStock} inicial={inicial} editarId={id} inicialInsumos={ins} />
    </>
  );
}
