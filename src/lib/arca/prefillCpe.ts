// FB-465: lo que ya se sabe del egreso o del ingreso para proponer la carta de porte (todo se puede cambiar).
import { prisma } from "../db";
import { ambienteArca, soloDigitos, type Ambiente } from "./config";
import { cuitsConArca } from "./cartaPorte";

const norm = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

const FINA = ["TRIGO", "CEBADA", "COLZA", "CARINATA", "AVENA", "CENTENO", "ARVEJA", "GARBANZO", "LENTEJA"];
/**
 * Cosecha de ARCA (4 números: 2526 = 2025/26) desde la campaña o, si no hay, desde la fecha y el cultivo: los de
 * cosecha fina (trigo, cebada, colza…) se cosechan de noviembre a enero (dic 2026 → 2627); los de gruesa (soja, maíz…)
 * de marzo a agosto (lo que sale hasta febrero del año siguiente es de esa cosecha: dic 2026 → 2526).
 */
export function cosechaDe(campania: string | null | undefined, fecha: Date, producto = "") {
  const anios = (campania ?? "").match(/\d{2,4}/g)?.map((a) => Number(a.slice(-2))) ?? [];
  const dd = (n: number) => String(((n % 100) + 100) % 100).padStart(2, "0");
  if (anios.length >= 2) return `${dd(anios[0])}${dd(anios[1])}`;
  const y = fecha.getUTCFullYear(), m = fecha.getUTCMonth() + 1;
  const fina = FINA.some((f) => norm(producto).includes(f));
  const cosechado = fina ? (m >= 11 ? y : y - 1) : (m >= 3 ? y : y - 1); // año en que se cosechó
  return fina ? `${dd(cosechado)}${dd(cosechado + 1)}` : `${dd(cosechado - 1)}${dd(cosechado)}`;
}

/** «AB 123 CD / AA111BB» → ["AB123CD", "AA111BB"] */
export const patentes = (t: string | null | undefined) => (t ?? "").toUpperCase().split(/[\/,;\-]|\s{2,}|\s+y\s+/).map((x) => x.replace(/[^A-Z0-9]/g, "")).filter((x) => x.length >= 6 && x.length <= 7).slice(0, 3);

export interface PrefillCpe {
  /** FB-466: «homologacion» = de prueba, sin validez */ ambiente: Ambiente;
  titulo: string; volver: string; egresoId: number | null; ingresoId: number | null;
  razones: { id: number; nombre: string; cuit: string }[]; razonSocialId: string;
  origenTipo: "PLANTA" | "CAMPO"; producto: string; cosecha: string; kgNetos: number;
  destinoCuit: string; destinoCampo: boolean; destinatarioCuit: string;
  cuitTransportista: string; dominios: string[]; cuitChofer: string; km: string; cuitPagadorFlete: string; fechaPartida: string;
  intervinientes: Record<string, string>; observaciones: string;
}

async function cuitChoferDe(nombre: string | null | undefined) {
  const n = norm(nombre);
  if (!n) return "";
  const ch = await prisma.chofer.findMany({ select: { nombre: true, apellido: true, cuil: true } });
  const c = ch.find((x) => [norm(`${x.apellido}${x.nombre}`), norm(`${x.nombre}${x.apellido}`)].includes(n)) ?? ch.find((x) => n.includes(norm(x.apellido)) && n.includes(norm(x.nombre)));
  return soloDigitos(c?.cuil);
}

async function cuitDeRazon(nombre: string | null | undefined) {
  const n = norm(nombre);
  if (!n) return "";
  const [pv, cl] = await Promise.all([prisma.proveedor.findMany({ where: { cuit: { not: null } }, select: { razonSocial: true, cuit: true } }), prisma.cliente.findMany({ where: { cuit: { not: null } }, select: { razonSocial: true, cuit: true } })]);
  return soloDigitos([...pv, ...cl].find((x) => norm(x.razonSocial) === n)?.cuit);
}

/** Fecha y hora de ahora en Argentina, para el campo «partida» (aaaa-mm-ddThh:mm). */
const ahoraAr = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 16);

export async function prefillCartaPorte(o: { egresoId?: number | null; ingresoId?: number | null; ambiente?: Ambiente }): Promise<PrefillCpe | null> {
  const ambiente = o.ambiente ?? ambienteArca();
  const conArca = await cuitsConArca(ambiente);
  const rs = await prisma.razonSocial.findMany({ where: { activo: true } });
  const razones = conArca.map((c) => ({ id: rs.find((r) => soloDigitos(r.cuit) === c.cuit)!.id, nombre: c.nombre, cuit: c.cuit }));
  const razonDe = (cuit: string) => String(razones.find((r) => r.cuit === cuit)?.id ?? razones[0]?.id ?? "");
  // FB-467: carta de porte suelta (desde la pestaña «Cartas de porte»), sin egreso ni ingreso
  if (!o.egresoId && !o.ingresoId) {
    const sol = razones[0]?.cuit ?? "";
    return {
      ambiente, titulo: "Carta de porte nueva", volver: "/cartas-porte", egresoId: null, ingresoId: null, razones, razonSocialId: razonDe(sol),
      origenTipo: "PLANTA", producto: "", cosecha: cosechaDe(null, new Date(), ""), kgNetos: 0, destinoCuit: "", destinoCampo: false, destinatarioCuit: "",
      cuitTransportista: "", dominios: [], cuitChofer: "", km: "", cuitPagadorFlete: sol, fechaPartida: ahoraAr(), intervinientes: {}, observaciones: "",
    };
  }
  if (o.egresoId) {
    const e = await prisma.egresoPlanta.findUnique({ where: { id: o.egresoId }, include: { producto: true, titular: true, comprador: true, campania: true } });
    if (!e) return null;
    const titular = soloDigitos(e.titular.cuit), comprador = soloDigitos(e.comprador?.cuit);
    const solicitante = razones.find((r) => r.cuit === titular)?.cuit ?? razones[0]?.cuit ?? "";
    return {
      ambiente, titulo: `Egreso ${e.numero}`, volver: `/planta/egresos/${e.id}`, egresoId: e.id, ingresoId: null, razones, razonSocialId: razonDe(solicitante),
      // el egreso directo sale del campo; los demás, de la planta
      origenTipo: e.directo && e.campoId ? "CAMPO" : "PLANTA", producto: e.producto.nombre, cosecha: cosechaDe(e.campania?.ciclo ?? e.campania?.nombre, e.fecha, e.producto.nombre), kgNetos: e.kgNetos,
      destinoCuit: comprador, destinoCampo: false, destinatarioCuit: comprador,
      cuitTransportista: (await cuitDeRazon(e.transporte)) || solicitante, dominios: patentes(e.patente), cuitChofer: await cuitChoferDe(e.chofer), km: e.km ? String(e.km) : "",
      cuitPagadorFlete: solicitante, fechaPartida: ahoraAr(), intervinientes: {}, observaciones: "",
    };
  }
  if (o.ingresoId) {
    const i = await prisma.ingresoPlanta.findUnique({ where: { id: o.ingresoId }, include: { producto: true, productor: true, campania: true, viaje: { include: { chofer: true, camion: true, acoplado: true } } } });
    if (!i) return null;
    // Del campo a la planta: la carta de porte la hace el productor (Campo Fértil si es propio) y el destino es la planta
    const productor = soloDigitos(i.productor.cuit);
    const solicitante = razones.find((r) => r.cuit === productor)?.cuit ?? razones[0]?.cuit ?? "";
    const planta = razones[0]?.cuit ?? "";
    return {
      ambiente, titulo: `Ingreso ${i.numero}`, volver: `/planta/${i.id}`, egresoId: null, ingresoId: i.id, razones, razonSocialId: razonDe(solicitante),
      origenTipo: "CAMPO", producto: i.producto.nombre, cosecha: cosechaDe(i.campania?.ciclo ?? i.campania?.nombre, i.fecha, i.producto.nombre), kgNetos: i.kgDeclarado ?? i.kgSinMerma,
      destinoCuit: planta, destinoCampo: false, destinatarioCuit: planta,
      cuitTransportista: (i.viaje?.camion ? solicitante : await cuitDeRazon(i.transporte)) || solicitante,
      dominios: i.viaje ? [i.viaje.camion?.patente, i.viaje.acoplado?.patente].flatMap((p) => patentes(p)) : patentes(i.patente),
      cuitChofer: soloDigitos(i.viaje?.chofer?.cuil) || (await cuitChoferDe(i.chofer)), km: i.viaje?.kmEstimados ? String(i.viaje.kmEstimados) : "",
      cuitPagadorFlete: solicitante, fechaPartida: ahoraAr(), intervinientes: {}, observaciones: "",
    };
  }
  return null;
}
