// Cálculos puros de flota: consumo de combustible, alertas de mantenimiento, cubiertas y vencimientos.
import { Decimal } from "decimal.js";

type Num = Decimal.Value | { toString(): string } | null | undefined;
const d = (v: Num) => new Decimal(v == null ? 0 : v.toString());

export interface Carga {
  id: number;
  fecha: Date;
  litros: Num;
  importe: Num;
  odometro: number | null;
  tanqueLleno: boolean;
}

export interface TramoConsumo {
  cargaId: number; // carga que cierra el tramo
  fecha: Date; // fecha de esa carga
  desde: number;
  hasta: number;
  km: number;
  litros: Decimal;
  importe: Decimal;
  kmPorLitro: Decimal;
  litrosCada100: Decimal;
  costoKm: Decimal;
}

/**
 * Método tanque lleno a tanque lleno: los litros cargados DESPUÉS de un lleno y hasta el siguiente lleno
 * (inclusive) son los que se consumieron en los km recorridos entre ambos.
 */
export function tramosConsumo(cargas: Carga[]): TramoConsumo[] {
  const ordenadas = cargas.filter((c) => c.odometro !== null).sort((a, b) => a.odometro! - b.odometro! || a.fecha.getTime() - b.fecha.getTime());
  const tramos: TramoConsumo[] = [];
  let ultimoLleno: Carga | null = null;
  let litros = new Decimal(0), importe = new Decimal(0);
  for (const c of ordenadas) {
    if (ultimoLleno) {
      litros = litros.add(d(c.litros));
      importe = importe.add(d(c.importe));
    }
    if (c.tanqueLleno) {
      if (ultimoLleno && c.odometro! > ultimoLleno.odometro! && litros.gt(0)) {
        const km = c.odometro! - ultimoLleno.odometro!;
        tramos.push({
          cargaId: c.id, fecha: c.fecha, desde: ultimoLleno.odometro!, hasta: c.odometro!, km, litros, importe,
          kmPorLitro: new Decimal(km).div(litros).toDecimalPlaces(2), litrosCada100: litros.div(km).mul(100).toDecimalPlaces(2), costoKm: importe.div(km).toDecimalPlaces(2),
        });
      }
      ultimoLleno = c;
      litros = new Decimal(0);
      importe = new Decimal(0);
    }
  }
  return tramos;
}

export function resumenConsumo(tramos: TramoConsumo[]) {
  const km = tramos.reduce((a, t) => a + t.km, 0);
  const litros = tramos.reduce((a, t) => a.add(t.litros), new Decimal(0));
  const importe = tramos.reduce((a, t) => a.add(t.importe), new Decimal(0));
  if (!km || litros.isZero()) return null;
  return { km, litros, importe, kmPorLitro: new Decimal(km).div(litros).toDecimalPlaces(2), litrosCada100: litros.div(km).mul(100).toDecimalPlaces(2), costoKm: importe.div(km).toDecimalPlaces(2) };
}

/** Tramos cuyo consumo (l/100 km) supera el promedio del equipo en más del % de tolerancia. */
export function consumosAnormales(tramos: TramoConsumo[], toleranciaPorc: number) {
  const r = resumenConsumo(tramos);
  if (!r || tramos.length < 2) return [];
  const limite = r.litrosCada100.mul(1 + toleranciaPorc / 100);
  return tramos.filter((t) => t.litrosCada100.gt(limite)).map((t) => ({ ...t, promedio: r.litrosCada100, desvioPorc: t.litrosCada100.div(r.litrosCada100).sub(1).mul(100).toDecimalPlaces(1) }));
}

export type NivelAlerta = "VENCIDO" | "URGENTE" | "PROXIMO" | "AVISO" | null;

/** Nivel según días restantes y los umbrales configurados (ej. [30, 15, 7]). */
export function nivelVencimiento(dias: number | null, umbrales: number[] = [30, 15, 7]): NivelAlerta {
  if (dias === null) return null;
  const [aviso, proximo, urgente] = [...umbrales].sort((a, b) => b - a);
  if (dias < 0) return "VENCIDO";
  if (dias <= urgente) return "URGENTE";
  if (dias <= proximo) return "PROXIMO";
  if (dias <= aviso) return "AVISO";
  return null;
}
export const COLOR_NIVEL: Record<string, string> = { VENCIDO: "red", URGENTE: "red", PROXIMO: "orange", AVISO: "amber" };

/** Estado del próximo mantenimiento: por fecha, km o horas (lo que llegue primero). */
export function proximoMantenimiento(
  m: { proximaFecha: Date | null; proximoKm: number | null; proximasHoras: Num },
  actual: { hoy: Date; km: number | null; horas: Num },
  margen: { dias: number; km: number; horas: number },
) {
  const motivos: { texto: string; vencido: boolean }[] = [];
  if (m.proximaFecha) {
    const dias = Math.round((Date.UTC(m.proximaFecha.getUTCFullYear(), m.proximaFecha.getUTCMonth(), m.proximaFecha.getUTCDate()) - Date.UTC(actual.hoy.getFullYear(), actual.hoy.getMonth(), actual.hoy.getDate())) / 86400000);
    if (dias <= margen.dias) motivos.push({ texto: dias < 0 ? `vencido hace ${-dias} días` : `vence en ${dias} días`, vencido: dias < 0 });
  }
  if (m.proximoKm !== null && actual.km !== null) {
    const faltan = m.proximoKm - actual.km;
    if (faltan <= margen.km) motivos.push({ texto: faltan < 0 ? `pasado ${-faltan} km` : `vence en ${faltan} km`, vencido: faltan < 0 });
  }
  if (m.proximasHoras != null && actual.horas != null) {
    const faltan = d(m.proximasHoras).sub(d(actual.horas)).toNumber();
    if (faltan <= margen.horas) motivos.push({ texto: faltan < 0 ? `pasado ${-faltan} h` : `vence en ${faltan} h`, vencido: faltan < 0 });
  }
  return motivos.length ? { vencido: motivos.some((x) => x.vencido), motivos } : null;
}

/** Costo por km de una cubierta: costo acumulado (compra + reparaciones + recapados) / km recorridos. */
export function costoKmCubierta(costoAcumulado: Num, kmAcumulados: number): Decimal | null {
  return kmAcumulados > 0 ? d(costoAcumulado).div(kmAcumulados).toDecimalPlaces(4) : null;
}

/** Transiciones de estado de una cubierta. */
export const TRANSICIONES_CUBIERTA: Record<string, string[]> = {
  STOCK: ["INSTALADA", "BAJA"],
  INSTALADA: ["RETIRADA"],
  RETIRADA: ["INSTALADA", "REPARACION", "RECAPADO", "STOCK", "BAJA"],
  REPARACION: ["STOCK", "BAJA"],
  RECAPADO: ["STOCK", "BAJA"],
  BAJA: [],
};
