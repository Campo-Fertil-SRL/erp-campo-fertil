// FB-465: en la ficha del egreso o del ingreso: las cartas de porte emitidas desde el ERP (PDF, anular), el botón para
// emitir una y, en los ingresos, la confirmación de arribo y la definitiva de lo que se recibe.
import Link from "next/link";
import { prisma } from "@/lib/db";
import { fecha } from "@/lib/formato";
import { ESTADOS_CPE } from "@/lib/arca/wscpe";
import { ambienteArca } from "@/lib/arca/config";
import { cuitsConArca } from "@/lib/arca/cartaPorte";
import { MOTIVOS_ANULACION } from "@/lib/arca/wscpeEmision";
import { anularCartaPorteAccion, confirmarArriboAccion, confirmarDefinitivaAccion } from "./acciones";
import { reglasMermaCereal } from "@/lib/planta/consultas";
import { FormArribo } from "./FormArribo";
import "./SeccionCartaPorte.css";

const ESTADO_PROPIO: Record<string, string> = { ENVIANDO: "Sin respuesta de ARCA (se revisa sola)", ERROR: "No se emitió" };

export async function SeccionCartaPorte({ egresoId, ctgEgreso, ingreso, puedeEditar, puedeAnular }: {
  egresoId?: number; ctgEgreso?: string | null; ingreso?: { id: number; ctg: string | null; kgSinMerma: number; humedad?: string | number | null; productoId?: number; producto?: { nombre: string }; cpeArriboEn: Date | null; cpeDefinitivaEn: Date | null; cpeBrutoDescarga: number | null; cpeTaraDescarga: number | null };
  puedeEditar: boolean; puedeAnular: boolean;
}) {
  const lista = await prisma.cartaPorteEmitida.findMany({ where: egresoId ? { egresoId } : { ingresoId: ingreso?.id ?? -1 }, orderBy: { id: "desc" } });
  // FB-466: las de prueba (ambiente de pruebas de ARCA) no cuentan como la carta de porte de la carga
  const amb = ambienteArca();
  // FB-474: las mermas del cereal del ingreso y lo que se cargó al confirmar el arribo
  const reglas = ingreso?.productoId && ingreso.ctg && !ingreso.cpeArriboEn ? await reglasMermaCereal(ingreso.productoId) : null;
  const recep = ingreso?.ctg ? await prisma.recepcionCpe.findUnique({ where: { ctg: ingreso.ctg } }) : null;
  const vigente = lista.find((p) => p.ambiente === amb && !["ERROR", "AN"].includes(p.estado));
  const hayPrueba = puedeEditar && amb === "produccion" && (await cuitsConArca("homologacion")).length > 0;
  const volver = egresoId ? `/planta/egresos/${egresoId}` : `/planta/${ingreso!.id}`;
  return (
    <section id="carta-porte" className="seccion-cpe tarjeta">
      <h2 className="seccion-cpe__titulo">Carta de porte en ARCA</h2>
      {lista.length > 0 && (
        <ul className="seccion-cpe__lista">
          {lista.map((p) => (
            <li key={p.id} className={`seccion-cpe__item${["ERROR", "AN"].includes(p.estado) ? " seccion-cpe__item--inactiva" : ""}`}>
              <span><b>{p.sucursal}-{p.nroOrden}</b>{p.ctg && <> · CTG <b>{p.ctg}</b></>} · {ESTADO_PROPIO[p.estado] ?? ESTADOS_CPE[p.estado] ?? p.estado} · {fecha(p.creadoEn)}</span>
              {p.ambiente !== amb && <span className="seccion-cpe__prueba">DE PRUEBA · sin validez</span>}
              {p.error && p.estado !== "AC" && <span className="seccion-cpe__detalle">{p.error}</span>}
              {p.motivoAnulacion && <span className="seccion-cpe__detalle">Anulada: {p.motivoAnulacion}</span>}
              {p.ctg && <a className="seccion-cpe__enlace" href={`/api/arca/cpe-pdf/${p.id}`} target="_blank" rel="noreferrer">Ver PDF</a>}
              {puedeAnular && ["AC", "CO"].includes(p.estado) && (
                <details className="seccion-cpe__anular"><summary>Anular en ARCA</summary>
                  <form action={anularCartaPorteAccion.bind(null, p.id, volver)} className="seccion-cpe__form">
                    <select name="motivo" className="input" required defaultValue=""><option value="" disabled>Motivo</option>{Object.entries(MOTIVOS_ANULACION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                    <input name="observaciones" className="input" placeholder="Observaciones (obligatorias si es «Otro»)" />
                    <button className="btn-peligro">Anular</button>
                  </form>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {/* si ya tiene CTG (emitida en la página de ARCA o por otro), no se ofrece emitir otra */}
      {!vigente && !(egresoId ? ctgEgreso : ingreso?.ctg) && puedeEditar && (
        <p className="seccion-cpe__accion">
          <Link className="btn-primario" href={`/planta/carta-porte/nueva?${egresoId ? `egreso=${egresoId}` : `ingreso=${ingreso!.id}`}`}>Emitir carta de porte en ARCA</Link>
          <span className="seccion-cpe__ayuda">{egresoId ? "Sale de la planta (o del campo, si es un egreso directo) hacia el comprador." : "Sale del campo hacia la planta."} Se completa con lo cargado acá; se puede cambiar antes de emitir.</span>
        </p>
      )}
      {/* FB-466: por qué no aparece «Emitir» cuando ya tiene CTG */}
      {!vigente && (egresoId ? ctgEgreso : ingreso?.ctg) && (
        <p className="seccion-cpe__ayuda">Ya tiene el CTG {egresoId ? ctgEgreso : ingreso?.ctg} (cargado a mano o traído de ARCA), por eso no se ofrece emitir otra. Si hay que hacerla de nuevo, borrá el CTG de la ficha y guardá.</p>
      )}
      {hayPrueba && (
        <p className="seccion-cpe__accion">
          <Link className="btn-secundario" href={`/planta/carta-porte/nueva?prueba=1&${egresoId ? `egreso=${egresoId}` : `ingreso=${ingreso!.id}`}`}>Emitir una de prueba</Link>
          <span className="seccion-cpe__ayuda">En el ambiente de pruebas de ARCA: sirve para practicar, no tiene validez y no se carga en esta ficha.</span>
        </p>
      )}
      {ingreso?.ctg && (
        <div className="seccion-cpe__recibida">
          <h3 className="seccion-cpe__subtitulo">Lo que recibe la planta (CTG {ingreso.ctg})</h3>
          <p className="seccion-cpe__ayuda">Las confirma el destinatario de la carta de porte (la razón social de la planta, conectada con ARCA).</p>
          {ingreso.cpeArriboEn ? <p>✓ Arribo confirmado el {fecha(ingreso.cpeArriboEn)}{recep && <> · bruto {recep.bruto.toLocaleString("es-AR")} − tara {recep.tara.toLocaleString("es-AR")} kg · humedad {String(recep.humedad).replace(".", ",")} % · mermas {(recep.kgHumedad + recep.kgVolatil + recep.kgManipuleo + recep.kgZaranda).toLocaleString("es-AR")} kg · <b>neto {recep.neto.toLocaleString("es-AR")} kg</b></>}</p>
            : puedeEditar && (
              // FB-474: el arribo se confirma con lo que pesó y midió la planta (bruto, tara, humedad, volátil y manipuleo)
              <FormArribo accion={confirmarArriboAccion.bind(null, ingreso.id)} reglas={reglas} cereal={ingreso.producto?.nombre ?? null} humedad={ingreso.humedad ? String(ingreso.humedad) : ""} />
            )}
          {ingreso.cpeDefinitivaEn ? <p>✓ Confirmación definitiva el {fecha(ingreso.cpeDefinitivaEn)}: bruto {ingreso.cpeBrutoDescarga?.toLocaleString("es-AR")} kg − tara {ingreso.cpeTaraDescarga?.toLocaleString("es-AR")} kg</p>
            : puedeEditar && ingreso.cpeArriboEn && (
              <form action={confirmarDefinitivaAccion.bind(null, ingreso.id)} className="seccion-cpe__form">
                <label className="seccion-cpe__campo"><span className="etiqueta">Peso bruto descarga (kg)</span><input name="pesoBruto" defaultValue={ingreso.cpeBrutoDescarga ?? ""} inputMode="numeric" className="input" required /></label>
                <label className="seccion-cpe__campo"><span className="etiqueta">Tara descarga (kg)</span><input name="pesoTara" defaultValue={ingreso.cpeTaraDescarga ?? ""} inputMode="numeric" className="input" required /></label>
                <label className="seccion-cpe__campo"><span className="etiqueta">CUIT representante recibidor (opcional)</span><input name="cuitRecibidor" inputMode="numeric" className="input" /></label>
                <button className="btn-primario">Confirmación definitiva en ARCA</button>
                <span className="seccion-cpe__ayuda">Neto pesado en la planta: {ingreso.kgSinMerma.toLocaleString("es-AR")} kg.</span>
              </form>
            )}
        </div>
      )}
    </section>
  );
}
