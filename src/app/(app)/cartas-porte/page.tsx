// FB-467: pestaña «Cartas de porte»: emitir una carta de porte nueva y la lista de las emitidas desde el ERP.
import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado } from "@/components/ui";
import { fecha } from "@/lib/formato";
import { ambienteArca, soloDigitos } from "@/lib/arca/config";
import { cuitsConArca } from "@/lib/arca/cartaPorte";
import { ESTADOS_CPE } from "@/lib/arca/wscpe";
import { MOTIVOS_ANULACION, type SolicitudCpe } from "@/lib/arca/wscpeEmision";
import { numeroEgreso } from "@/lib/planta/egresos";
import { numeroIngreso } from "@/lib/planta/servicio";
import { anularCartaPorteAccion } from "../planta/carta-porte/acciones";
import { PestanasCartasPorte } from "./Pestanas";

export const metadata = { title: "Cartas de porte" };

const ESTADO_PROPIO: Record<string, string> = { ENVIANDO: "Sin respuesta de ARCA (se revisa sola)", ERROR: "No se emitió" };
const kg = (n: number) => `${n.toLocaleString("es-AR")} kg`;

export default async function CartasPorte({ searchParams }: { searchParams: Promise<{ aviso?: string; error?: string }> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const sp = await searchParams;
  const amb = ambienteArca();
  const puedeEditar = tienePermiso(u, "planta.editar"), puedeAnular = tienePermiso(u, "planta.anular");
  const [lista, conArca, conPrueba] = await Promise.all([
    prisma.cartaPorteEmitida.findMany({ orderBy: { id: "desc" }, take: 200 }),
    cuitsConArca(),
    amb === "produccion" ? cuitsConArca("homologacion") : Promise.resolve([]),
  ]);
  const [egresos, ingresos, clientes, razones] = await Promise.all([
    prisma.egresoPlanta.findMany({ where: { id: { in: lista.flatMap((p) => (p.egresoId ? [p.egresoId] : [])) } }, select: { id: true, numero: true } }),
    prisma.ingresoPlanta.findMany({ where: { id: { in: lista.flatMap((p) => (p.ingresoId ? [p.ingresoId] : [])) } }, select: { id: true, numero: true } }),
    prisma.cliente.findMany({ where: { cuit: { not: null } }, select: { cuit: true, razonSocial: true } }),
    prisma.razonSocial.findMany({ select: { id: true, nombre: true } }),
  ]);
  const nroEgreso = new Map(egresos.map((e) => [e.id, e.numero])), nroIngreso = new Map(ingresos.map((i) => [i.id, i.numero]));
  const nombreCuit = new Map(clientes.map((c) => [soloDigitos(c.cuit), c.razonSocial]));
  const nombreRazon = new Map(razones.map((r) => [r.id, r.nombre]));
  return (
    <>
      <Encabezado titulo="Cartas de porte" subtitulo="Emitir cartas de porte en ARCA y confirmar las que nos emiten">
        {puedeEditar && conArca.length > 0 && <Link href="/cartas-porte/nueva" className="btn-primario">+ Nueva carta de porte</Link>}
        {puedeEditar && conPrueba.length > 0 && <Link href="/cartas-porte/nueva?prueba=1" className="btn-secundario">Nueva de prueba</Link>}
      </Encabezado>
      <PestanasCartasPorte activa="emitidas" />
      {sp.aviso && <Aviso>{sp.aviso}</Aviso>}
      {sp.error && <Aviso tipo="error">{sp.error}</Aviso>}
      {!conArca.length && <Aviso tipo="info">Para emitir, conectá una razón social con ARCA en <Link className="underline" href="/configuracion/arca">Configuración → ARCA</Link>.{amb === "produccion" && " Ahí también está el «Certificado de pruebas» para practicar sin validez."}</Aviso>}
      {lista.length === 0 ? <p className="cartas-porte-vacio tarjeta">Todavía no se emitió ninguna carta de porte desde el sistema.</p> : (
        <ul className="cartas-porte-lista">
          {lista.map((p) => {
            const d = p.datos as unknown as SolicitudCpe;
            const neto = (d?.carga?.pesoBruto ?? 0) - (d?.carga?.pesoTara ?? 0);
            const destino = d?.destino?.cuit ?? "";
            const inactiva = ["ERROR", "AN"].includes(p.estado);
            return (
              <li key={p.id} className={`cartas-porte-item${inactiva ? " cartas-porte-item--inactiva" : ""}`}>
                <div className="cartas-porte-item__cabecera">
                  <span className="cartas-porte-item__ctg">{p.ctg ? `CTG ${p.ctg}` : `N° ${p.sucursal}-${p.nroOrden}`}</span>
                  <span className="cartas-porte-item__estado">{ESTADO_PROPIO[p.estado] ?? ESTADOS_CPE[p.estado] ?? p.estado}</span>
                  {p.ambiente !== amb && <span className="cartas-porte-item__marca">DE PRUEBA · sin validez</span>}
                </div>
                <span className="cartas-porte-item__detalle">
                  {fecha(p.creadoEn)} · N° {p.sucursal}-{p.nroOrden} · emite {nombreRazon.get(p.razonSocialId) ?? p.cuitSolicitante} · sale de {p.origen === "CAMPO" ? "el campo" : "la planta"}
                  {destino && ` · destino ${nombreCuit.get(destino) ?? destino}`}{neto > 0 && ` · neto ${kg(neto)}`}
                  {d?.transporte?.dominios?.length ? ` · ${d.transporte.dominios.join(" / ")}` : ""}
                </span>
                {p.error && p.estado !== "AC" && <span className="cartas-porte-item__detalle">{p.error}</span>}
                {p.motivoAnulacion && <span className="cartas-porte-item__detalle">Anulada: {p.motivoAnulacion}</span>}
                <span className="cartas-porte-item__enlaces">
                  {p.ctg && <a className="cartas-porte-item__enlace" href={`/api/arca/cpe-pdf/${p.id}`} target="_blank" rel="noreferrer">Ver PDF</a>}
                  {p.egresoId && <Link className="cartas-porte-item__enlace" href={`/planta/egresos/${p.egresoId}`}>Egreso {nroEgreso.has(p.egresoId) ? numeroEgreso(nroEgreso.get(p.egresoId)!) : ""}</Link>}
                  {p.ingresoId && <Link className="cartas-porte-item__enlace" href={`/planta/${p.ingresoId}`}>Ingreso {nroIngreso.has(p.ingresoId) ? numeroIngreso(nroIngreso.get(p.ingresoId)!) : ""}</Link>}
                </span>
                {puedeAnular && ["AC", "CO"].includes(p.estado) && (
                  <details><summary className="cartas-porte-item__enlace">Anular en ARCA</summary>
                    <form action={anularCartaPorteAccion.bind(null, p.id, "/cartas-porte")} className="cartas-porte-form">
                      <select name="motivo" className="input" required defaultValue=""><option value="" disabled>Motivo</option>{Object.entries(MOTIVOS_ANULACION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                      <input name="observaciones" className="input" placeholder="Observaciones (obligatorias si es «Otro»)" />
                      <button className="btn-peligro">Anular</button>
                    </form>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
