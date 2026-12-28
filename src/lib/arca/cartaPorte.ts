// FB-285: «Traer de ARCA» en ingresos (directo del campo al comprador) y egresos de planta: consulta el CTG con el CUIT
// de las razones sociales que tengan el certificado cargado y arma los valores para completar el formulario.
import { prisma } from "../db";
import { ambienteArca, cuitValido, estadoCertificado, soloDigitos, type Ambiente } from "./config";
import { consultarCtg, ErrorArca, tiposGrano, type CartaPorteArca } from "./wscpe";

export interface ResultadoArca {
  ok: true; cuitUsado: string; razonSocial: string; cpe: Omit<CartaPorteArca, "pdf">;
  /** Para mostrar (etiqueta, valor) */ resumen: [string, string][];
  /** Para completar el formulario (solo lo que se pudo resolver) */ valores: Record<string, string>;
  avisos: string[];
}

/** Razones sociales activas con CUIT válido y certificado de ARCA cargado (la predeterminada primero). */
export async function cuitsConArca(amb: Ambiente = ambienteArca()) {
  const rs = await prisma.razonSocial.findMany({ where: { activo: true, cuit: { not: null } }, orderBy: [{ predeterminada: "desc" }, { nombre: "asc" }] });
  const out: { nombre: string; cuit: string }[] = [];
  for (const r of rs) {
    if (!cuitValido(r.cuit ?? "")) continue;
    const e = await estadoCertificado(r.cuit!, amb).catch(() => null);
    if (e?.certificado?.coincide) out.push({ nombre: r.nombre, cuit: soloDigitos(r.cuit) });
  }
  return out;
}

const fechaCorta = (x: string | null) => (x ? x.slice(0, 10) : "");
const kgTxt = (x: number | null) => (x === null ? "—" : `${x.toLocaleString("es-AR")} kg`);
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z]/g, "");

export async function traerCartaPorte(ctg: string, uso: "ingreso" | "egreso"): Promise<ResultadoArca | { ok: false; error: string }> {
  const nro = soloDigitos(ctg);
  if (nro.length < 8) return { ok: false, error: "Escribí el número de CTG completo" };
  const cuits = await cuitsConArca();
  if (!cuits.length) return { ok: false, error: "Todavía no hay ninguna razón social conectada con ARCA (Configuración → ARCA)" };
  let cpe: CartaPorteArca | null = null, usado = cuits[0];
  const errores: string[] = [];
  for (const c of cuits) {
    try { cpe = await consultarCtg(c.cuit, nro); usado = c; break; }
    catch (e) { errores.push(`${c.nombre}: ${(e as Error).message}`); if (!(e instanceof ErrorArca)) break; }
  }
  if (!cpe) return { ok: false, error: errores.length > 1 ? `ARCA no devolvió el CTG ${nro} con ninguna razón social. ${errores.join(" · ")}` : errores[0] };

  // Nombres por CUIT: clientes, proveedores (transportistas) y choferes (CUIL)
  const cuitsCpe = [cpe.origen.cuit, cpe.cuitDestinatario, cpe.destino.cuit, cpe.cuitRemitenteComercialProductor, cpe.transporte.cuitTransportista, cpe.transporte.cuitChofer, ...Object.values(cpe.intervinientes)].filter((x): x is string => !!x);
  const [clientes, proveedores, choferes] = await Promise.all([
    prisma.cliente.findMany({ where: { cuit: { not: null } }, select: { id: true, razonSocial: true, cuit: true, activo: true } }),
    prisma.proveedor.findMany({ where: { cuit: { not: null } }, select: { id: true, razonSocial: true, cuit: true } }),
    prisma.chofer.findMany({ where: { cuil: { not: null } }, select: { id: true, apellido: true, nombre: true, cuil: true } }),
  ]);
  const cli = new Map(clientes.filter((c) => cuitsCpe.includes(soloDigitos(c.cuit))).map((c) => [soloDigitos(c.cuit), c]));
  const pro = new Map(proveedores.filter((c) => cuitsCpe.includes(soloDigitos(c.cuit))).map((c) => [soloDigitos(c.cuit), c]));
  const cho = new Map(choferes.filter((c) => cuitsCpe.includes(soloDigitos(c.cuil))).map((c) => [soloDigitos(c.cuil), c]));
  const nombre = (c: string | null) => (!c ? "" : cli.get(c)?.razonSocial ?? pro.get(c)?.razonSocial ?? (cho.get(c) ? `${cho.get(c)!.apellido}, ${cho.get(c)!.nombre}` : `CUIT ${c}`));

  const granos = await tiposGrano(usado.cuit).catch(() => ({} as Record<string, string>));
  const grano = cpe.carga.codGrano !== null ? granos[String(cpe.carga.codGrano)] ?? `código ${cpe.carga.codGrano}` : "";
  const cereales = await prisma.productoCarga.findMany({ where: { activo: true, esCereal: true }, select: { id: true, nombre: true } });
  const cereal = grano ? cereales.find((c) => norm(grano).includes(norm(c.nombre)) || norm(c.nombre).includes(norm(grano))) : undefined;

  // Titular: el productor (remitente comercial productor) o, si no figura, el de origen
  const titular = cpe.cuitRemitenteComercialProductor ?? cpe.origen.cuit;
  const remitente = cpe.intervinientes.cuitRemitenteComercialVentaPrimaria ?? null;
  const avisos: string[] = [];
  if (cpe.estado === "AN" || cpe.estado === "AP") avisos.push("La carta de porte está ANULADA en ARCA.");
  if (cpe.estado === "RE") avisos.push("La carta de porte está RECHAZADA en ARCA.");
  if (grano && !cereal) avisos.push(`El grano «${grano}» no coincide con ningún cereal del sistema: elegilo a mano.`);
  for (const [c, que] of [[titular, "titular"], [cpe.cuitDestinatario, "destinatario"]] as const) if (c && !cli.has(c)) avisos.push(`El ${que} (CUIT ${c}) no está cargado como cliente: cargalo con ese CUIT para que se complete solo.`);

  const partida = fechaCorta(cpe.transporte.fechaHoraPartida) || fechaCorta(cpe.fechaEmision);
  const patente = cpe.transporte.dominios.join(" / ");
  const valores: Record<string, string> = { ctg: nro };
  if (uso === "ingreso") {
    Object.assign(valores, {
      fechaCartaPorte: partida, productoId: cereal ? String(cereal.id) : "", productorId: titular && cli.has(titular) ? String(cli.get(titular)!.id) : "",
      kgDeclarado: cpe.carga.neto !== null ? String(cpe.carga.neto) : "", transporte: nombre(cpe.transporte.cuitTransportista), chofer: nombre(cpe.transporte.cuitChofer), patente,
      cartaPorte: cpe.sucursal !== null && cpe.nroOrden !== null ? `${cpe.sucursal}-${cpe.nroOrden}` : "",
    });
  } else {
    Object.assign(valores, {
      fecha: partida, productoId: cereal ? String(cereal.id) : "", titularId: titular && cli.has(titular) ? String(cli.get(titular)!.id) : "",
      compradorId: cpe.cuitDestinatario && cli.has(cpe.cuitDestinatario) ? String(cli.get(cpe.cuitDestinatario)!.id) : "",
      kgDeclarados: cpe.carga.neto !== null ? String(cpe.carga.neto) : "", kgDescargados: cpe.carga.netoDescarga !== null ? String(cpe.carga.netoDescarga) : "",
      transporte: nombre(cpe.transporte.cuitTransportista), chofer: nombre(cpe.transporte.cuitChofer), patente,
      destino: [nombre(cpe.destino.cuit), cpe.destino.planta ? `planta ${cpe.destino.planta}` : ""].filter(Boolean).join(" · "), localidad: cpe.destino.domicilio ?? "",
      remitenteComercial: remitente ? nombre(remitente) : "", km: cpe.transporte.km !== null ? String(cpe.transporte.km) : "",
      cartaPorte: cpe.sucursal !== null && cpe.nroOrden !== null ? `${cpe.sucursal}-${cpe.nroOrden}` : "",
    });
  }
  const resumen: [string, string][] = [
    ["Estado en ARCA", cpe.estadoNombre], ["Fecha de partida", partida || "—"], ["Grano / cosecha", [grano, cpe.carga.cosecha ? `cosecha ${String(cpe.carga.cosecha).replace(/^(\d\d)(\d\d)$/, "20$1/$2")}` : ""].filter(Boolean).join(" · ") || "—"],
    ["Titular", nombre(titular) || "—"], ["Destinatario", nombre(cpe.cuitDestinatario) || "—"], ["Destino", [nombre(cpe.destino.cuit), cpe.destino.domicilio].filter(Boolean).join(" · ") || "—"],
    ["Kg en origen (bruto − tara)", cpe.carga.neto === null ? "—" : `${kgTxt(cpe.carga.pesoBruto)} − ${kgTxt(cpe.carga.pesoTara)} = ${kgTxt(cpe.carga.neto)}`],
    ["Kg descargados en destino", cpe.carga.netoDescarga === null ? "Todavía no confirmado" : `${kgTxt(cpe.carga.pesoBrutoDescarga)} − ${kgTxt(cpe.carga.pesoTaraDescarga)} = ${kgTxt(cpe.carga.netoDescarga)}`],
    ["Transporte", [nombre(cpe.transporte.cuitTransportista), patente, nombre(cpe.transporte.cuitChofer)].filter(Boolean).join(" · ") || "—"],
    ["Consultado con", `${usado.nombre} (CUIT ${usado.cuit})`],
  ];
  const { pdf: _pdf, ...sinPdf } = cpe;
  void _pdf;
  return { ok: true, cuitUsado: usado.cuit, razonSocial: usado.nombre, cpe: sinPdf, resumen, valores: Object.fromEntries(Object.entries(valores).filter(([, x]) => x !== "")), avisos };
}
