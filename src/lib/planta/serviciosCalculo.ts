// FB-424: cálculo de los servicios del comprador (sin acceso a la base: se usa también en el formulario del egreso).
export const CONCEPTOS_GASTO_COMPRADOR = [
  // FB-424: los servicios que cobra la planta de destino (Cargill: comisión, flete largo, laboratorio, paritaria, punto
  // excedente de secada y secada)
  ["COMISION_PLANTA", "Comisión de planta"], ["FLETE", "Flete largo"], ["LABORATORIO", "Honorarios de laboratorio"], ["PARITARIA", "Paritaria planta"],
  ["HUMEDAD_EXCEDENTE", "Punto excedente de secada"], ["SECADA", "Secada"], ["ZARANDEO", "Zarandeo / merma"], ["COMISION", "Comisión y paritaria"], ["OTROS", "Otros"],
] as const;
export const nombreConceptoGasto = (k: string) => CONCEPTOS_GASTO_COMPRADOR.find(([c]) => c === k)?.[1] ?? k;

export const CALCULOS_SERVICIO = [
  ["TN_DESCARGA", "por t de descarga"], ["TN_MERMA", "por t con merma (aplicadas)"], ["UNIDAD", "por CTG (unidad)"],
  ["SECADA", "secada: por t de descarga si la humedad pasa la base"], ["PUNTO_EXCEDENTE", "punto excedente: por punto sobre la base × t de descarga"],
] as const;
export type CalculoServicio = (typeof CALCULOS_SERVICIO)[number][0];
export const nombreCalculo = (k: string) => CALCULOS_SERVICIO.find(([c]) => c === k)?.[1] ?? k;

export interface PrecioComprador { id?: number; compradorId: number; productoId: number | null; concepto: string; calculo: string; precio: number; moneda: string; humedadDesde: number | null; porFraccion: boolean }
export interface DatosDescarga { productoId: number | null; kgNetos: number | null; kgDescargados: number | null; kgAplicados: number | null; humedadDescarga: number | null }
export interface ServicioCalculado { concepto: string; calculo: string; precio: number; moneda: string; cantidad: number; puntos: number | null; importe: number; detalle: string }

const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Servicios de una CTG con los precios de su comprador: para cada concepto, el precio del cereal (o el general). Las t
 * van con 2 decimales (como en el detalle del comprador). Sin datos para calcular (t o humedad), el servicio no va.
 */
export function calcularServicios(precios: PrecioComprador[], x: DatosDescarga, humedadBase: number | null): ServicioCalculado[] {
  const tDesc = r2((x.kgDescargados ?? x.kgNetos ?? 0) / 1000), tMerma = r2((x.kgAplicados ?? x.kgDescargados ?? x.kgNetos ?? 0) / 1000);
  const fmt = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 2 });
  const out: ServicioCalculado[] = [];
  for (const [concepto] of CONCEPTOS_GASTO_COMPRADOR) {
    const p = precios.find((q) => q.concepto === concepto && q.productoId !== null && q.productoId === x.productoId) ?? precios.find((q) => q.concepto === concepto && q.productoId === null);
    if (!p || !(p.precio > 0)) continue;
    const mon = p.moneda === "ARS" ? "$" : "US$";
    const desde = p.humedadDesde ?? humedadBase;
    if (p.calculo === "TN_DESCARGA" || p.calculo === "TN_MERMA") {
      const t = p.calculo === "TN_DESCARGA" ? tDesc : tMerma;
      if (t > 0) out.push({ concepto, calculo: p.calculo, precio: p.precio, moneda: p.moneda, cantidad: t, puntos: null, importe: r2(p.precio * t), detalle: `${mon} ${fmt(p.precio)} × ${fmt(t)} t` });
    } else if (p.calculo === "UNIDAD") {
      out.push({ concepto, calculo: p.calculo, precio: p.precio, moneda: p.moneda, cantidad: 1, puntos: null, importe: r2(p.precio), detalle: `${mon} ${fmt(p.precio)} × 1` });
    } else if (p.calculo === "SECADA") {
      if (x.humedadDescarga !== null && desde !== null && x.humedadDescarga > desde && tDesc > 0)
        out.push({ concepto, calculo: p.calculo, precio: p.precio, moneda: p.moneda, cantidad: tDesc, puntos: null, importe: r2(p.precio * tDesc), detalle: `${mon} ${fmt(p.precio)} × ${fmt(tDesc)} t (humedad ${fmt(x.humedadDescarga)} % > ${fmt(desde)} %)` });
    } else if (p.calculo === "PUNTO_EXCEDENTE") {
      if (x.humedadDescarga === null || desde === null || tDesc <= 0) continue;
      const exceso = Math.round((x.humedadDescarga - desde) * 100) / 100;
      if (exceso <= 0) continue;
      const puntos = p.porFraccion ? Math.ceil(exceso) : exceso;
      out.push({ concepto, calculo: p.calculo, precio: p.precio, moneda: p.moneda, cantidad: tDesc, puntos, importe: r2(p.precio * puntos * tDesc), detalle: `${mon} ${fmt(p.precio)} × ${fmt(puntos)} punto(s) × ${fmt(tDesc)} t (humedad ${fmt(x.humedadDescarga)} % sobre ${fmt(desde)} %)` });
    }
  }
  return out;
}

