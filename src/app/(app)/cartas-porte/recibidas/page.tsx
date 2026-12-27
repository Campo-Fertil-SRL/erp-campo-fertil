// FB-467: «Confirmar las que nos emiten»: las cartas de porte que llegan a nuestras plantas (ARCA, por fecha de
// partida), con el arribo y la confirmación definitiva.
import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { Aviso, Encabezado } from "@/components/ui";
import { soloDigitos } from "@/lib/arca/config";
import { cartasRecibidas } from "@/lib/arca/emitirCpe";
import { consultarCtg, ESTADOS_CPE, tiposGrano, type CartaPorteArca } from "@/lib/arca/wscpe";
import { numeroIngreso } from "@/lib/planta/servicio";
import { prisma } from "@/lib/db";
import { confirmarArriboCtgAccion, confirmarDefinitivaCtgAccion } from "../../planta/carta-porte/acciones";
import { PestanasCartasPorte } from "../Pestanas";
import { FormArribo } from "../../planta/carta-porte/FormArribo";
import { cerealDeCarta } from "@/lib/arca/emitirCpe";
import { reglasMermaCereal } from "@/lib/planta/consultas";
import type { ReglasMerma } from "@/lib/planta/calculos";

export const metadata = { title: "Confirmar cartas de porte" };

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const hoyAr = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const masDias = (f: string, n: number) => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const kg = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("es-AR")} kg`);
const fechaHora = (x: string | null) => (x ? `${x.slice(8, 10)}/${x.slice(5, 7)}/${x.slice(0, 4)} ${x.slice(11, 16)}` : "—");

export default async function CartasRecibidas({ searchParams }: { searchParams: Promise<{ desde?: string; hasta?: string; aviso?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const sp = await searchParams;
  const puedeEditar = tienePermiso(u, "planta.editar");
  const hasta = FECHA.test(sp.hasta ?? "") ? sp.hasta! : hoyAr();
  let desde = FECHA.test(sp.desde ?? "") ? sp.desde! : masDias(hasta, -2);
  // ARCA acepta hasta 3 días por consulta
  let ajuste = "";
  if (desde > hasta || masDias(desde, 2) < hasta) { desde = masDias(hasta, -2); ajuste = "ARCA permite consultar hasta 3 días por vez: se muestran los 3 días que terminan en la fecha «hasta»."; }
  const volver = `/cartas-porte/recibidas?desde=${desde}&hasta=${hasta}`;

  let lista: Awaited<ReturnType<typeof cartasRecibidas>>["lista"] = [], avisos: string[] = [], fallo = "";
  try { ({ lista, avisos } = await cartasRecibidas(desde, hasta)); } catch (e) { fallo = (e as Error).message; }
  // El detalle (quién la manda, grano, kilos) de las que hay que confirmar
  const pendientes = lista.filter((x) => ["AC", "CF"].includes(x.estado)).slice(0, 30);
  const detalle = new Map<string, CartaPorteArca>();
  await Promise.all(pendientes.map(async (x) => { try { detalle.set(x.ctg, await consultarCtg(x.cuitRep, x.ctg)); } catch { /* se muestra sin detalle */ } }));
  const granos = lista[0] ? await tiposGrano(lista[0].cuitRep).catch(() => ({} as Record<string, string>)) : {};
  const cuits = [...new Set([...detalle.values()].flatMap((c) => [c.origen.cuit, c.intervinientes.cuitRemitenteComercialVentaPrimaria].filter((x): x is string => !!x)))];
  const clientes = cuits.length ? await prisma.cliente.findMany({ where: { cuit: { not: null } }, select: { cuit: true, razonSocial: true } }) : [];
  // FB-474: el cereal de cada una que falta confirmar el arribo, para proponer sus mermas
  const cereales = new Map<string, { nombre: string; reglas: ReglasMerma | null }>();
  await Promise.all(pendientes.filter((x) => x.estado === "AC").map(async (x) => {
    const c = detalle.get(x.ctg);
    const id = c ? await cerealDeCarta(x.ctg, c, x.cuitRep).catch(() => null) : null;
    if (!id) return;
    const p = await prisma.productoCarga.findUnique({ where: { id }, select: { nombre: true } });
    cereales.set(x.ctg, { nombre: p?.nombre ?? "", reglas: await reglasMermaCereal(id) });
  }));
  // FB-474: lo que se cargó al confirmar el arribo (se propone en la definitiva)
  const recep = new Map((lista.length ? await prisma.recepcionCpe.findMany({ where: { ctg: { in: lista.map((x) => x.ctg) } } }) : []).map((r) => [r.ctg, r]));
  const nombre = (c: string | null | undefined) => (c ? clientes.find((x) => soloDigitos(x.cuit) === c)?.razonSocial ?? c : "—");

  return (
    <>
      <Encabezado titulo="Cartas de porte" subtitulo="Emitir cartas de porte en ARCA y confirmar las que nos emiten" />
      <PestanasCartasPorte activa="recibidas" />
      {sp.aviso && <Aviso>{sp.aviso}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      <form className="cartas-porte-filtro tarjeta">
        <label><span className="etiqueta">Salieron desde</span><input type="date" name="desde" defaultValue={desde} className="input" /></label>
        <label><span className="etiqueta">hasta</span><input type="date" name="hasta" defaultValue={hasta} className="input" /></label>
        <button className="btn-secundario">Buscar en ARCA</button>
        <span className="cartas-porte-ayuda">Las cartas de porte que tienen como destino las plantas de nuestras razones sociales conectadas con ARCA, por fecha de partida (hasta 3 días por búsqueda).</span>
      </form>
      {ajuste && <Aviso tipo="info">{ajuste}</Aviso>}
      {fallo && <Aviso tipo="error">{fallo}</Aviso>}
      {avisos.map((a) => <Aviso key={a} tipo="info">{a}</Aviso>)}
      {!fallo && lista.length === 0 ? <p className="cartas-porte-vacio tarjeta">ARCA no tiene cartas de porte hacia nuestras plantas con salida entre esas fechas.</p> : (
        <ul className="cartas-porte-lista">
          {lista.map((x) => {
            const c = detalle.get(x.ctg);
            const pendiente = ["AC", "CF"].includes(x.estado);
            return (
              <li key={x.ctg} className="cartas-porte-item">
                <div className="cartas-porte-item__cabecera">
                  <span className="cartas-porte-item__ctg">CTG {x.ctg}</span>
                  <span className={`cartas-porte-item__estado${pendiente ? " cartas-porte-item__estado--pendiente" : ""}`}>{x.estado === "AC" ? "Falta confirmar el arribo" : x.estado === "CF" ? "Falta la confirmación definitiva" : ESTADOS_CPE[x.estado] ?? x.estado}</span>
                </div>
                <span className="cartas-porte-item__detalle">
                  Salió {fechaHora(x.fechaPartida)} · a {x.razonSocial}, planta {x.planta}
                  {c && <> · de {nombre(c.origen.cuit)}{c.carga.codGrano ? ` · ${granos[String(c.carga.codGrano)] ?? `grano ${c.carga.codGrano}`}` : ""} · neto {kg(c.carga.neto)}{c.transporte.dominios.length ? ` · ${c.transporte.dominios.join(" / ")}` : ""}</>}
                </span>
                <span className="cartas-porte-item__enlaces">
                  <a className="cartas-porte-item__enlace" href={`/api/arca/cpe-pdf-ctg/${x.ctg}`} target="_blank" rel="noreferrer">Ver PDF</a>
                  {x.ingreso ? <Link className="cartas-porte-item__enlace" href={`/planta/${x.ingreso.id}`}>Ingreso {numeroIngreso(x.ingreso.numero)} ({kg(x.ingreso.kg)} netos en planta)</Link>
                    : <span className="cartas-porte-ayuda">Sin ingreso cargado con este CTG</span>}
                </span>
                {puedeEditar && x.estado === "AC" && (
                  // FB-474: el arribo se confirma con lo que pesó y midió la planta (las mermas, del cereal, se pueden cambiar)
                  <FormArribo accion={confirmarArriboCtgAccion.bind(null, x.ctg, volver)} reglas={cereales.get(x.ctg)?.reglas ?? null} cereal={cereales.get(x.ctg)?.nombre ?? null} />
                )}
                {puedeEditar && x.estado === "CF" && (
                  <form action={confirmarDefinitivaCtgAccion.bind(null, x.ctg, volver)} className="cartas-porte-form">
                    <label><span className="etiqueta">Peso bruto descarga (kg)</span><input name="pesoBruto" defaultValue={recep.get(x.ctg)?.bruto ?? ""} inputMode="numeric" className="input" required /></label>
                    <label><span className="etiqueta">Tara descarga (kg)</span><input name="pesoTara" defaultValue={recep.get(x.ctg)?.tara ?? ""} inputMode="numeric" className="input" required /></label>
                    {recep.get(x.ctg) && <span className="cartas-porte-ayuda">Al arribo: humedad {String(recep.get(x.ctg)!.humedad).replace(".", ",")} % · mermas {(recep.get(x.ctg)!.kgHumedad + recep.get(x.ctg)!.kgVolatil + recep.get(x.ctg)!.kgManipuleo + recep.get(x.ctg)!.kgZaranda).toLocaleString("es-AR")} kg · neto {recep.get(x.ctg)!.neto.toLocaleString("es-AR")} kg (va al certificado; a ARCA van el bruto y la tara)</span>}
                    <label><span className="etiqueta">CUIT representante recibidor (opcional)</span><input name="cuitRecibidor" inputMode="numeric" className="input" /></label>
                    <button className="btn-primario">Confirmación definitiva en ARCA</button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
