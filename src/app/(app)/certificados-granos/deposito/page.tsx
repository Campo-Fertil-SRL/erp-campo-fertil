// FB-469: certificado de depósito (primaria): las cartas de porte con confirmación definitiva que ARCA deja
// certificar, con las mermas y los servicios, completados con lo cargado en el ingreso de la planta.
import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { Aviso, Encabezado } from "@/components/ui";
import { ctgsParaCertificar, GRADOS, type CtgParaCertificar } from "@/lib/arca/certificacion";
import { numeroIngreso } from "@/lib/planta/servicio";
import { PestanasCertificados } from "../Pestanas";
import { FiltroCertificado } from "../Filtro";
import { FormEmitir } from "../FormEmitir";
import { datosFiltro, nombreDe, type Filtro } from "../datos";

export const metadata = { title: "Certificado de depósito" };

const coma = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));
const kg = (n: number) => `${n.toLocaleString("es-AR")} kg`;

export default async function CertificadoDeposito({ searchParams }: { searchParams: Promise<Partial<Filtro> & { desde?: string; hasta?: string }> }) {
  await requerirPermisoPagina("planta.editar");
  const sp = await searchParams;
  const { deps, rs, conocidos, granos, f, listo } = await datosFiltro(sp);
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(sp.desde ?? "") ? sp.desde! : "", hasta = /^\d{4}-\d{2}-\d{2}$/.test(sp.hasta ?? "") ? sp.hasta! : "";
  let lista: CtgParaCertificar[] = [], fallo = "";
  if (listo && rs) {
    try { lista = await ctgsParaCertificar(rs.cuit, { cuitDepositante: f.dep, codGrano: Number(f.grano), campania: Number(f.campania), desde: desde || null, hasta: hasta || null }); } catch (e) { fallo = (e as Error).message; }
  }
  const grano = granos.find((g) => g.codigo === f.grano)?.descripcion ?? "";
  // FB-474: la merma volátil y de manipuleo medida al confirmar el arribo (de las que se van a certificar)
  const volatilArribo = lista.filter((c) => !c.certificado).reduce((a, c) => a + (c.arribo?.kgVolatil ?? 0), 0);
  return (
    <>
      <Encabezado titulo="Certificados de granos" subtitulo="Certificado de depósito (formulario 1116/A electrónico) sobre las cartas de porte con confirmación definitiva" />
      <PestanasCertificados activa="deposito" />
      {!deps.length && <Aviso tipo="info">Para certificar, conectá una razón social con ARCA en <Link className="underline" href="/configuracion/arca">Configuración → ARCA</Link>.</Aviso>}
      {deps.length > 0 && <FiltroCertificado f={f} deps={deps} conocidos={conocidos} granos={granos} boton="Buscar cartas de porte para certificar" accion="/certificados-granos/deposito" />}
      {fallo && <Aviso tipo="error">{fallo}</Aviso>}
      {listo && !fallo && lista.length === 0 && <p className="certificados-vacio tarjeta">ARCA no tiene cartas de porte con confirmación definitiva de {nombreDe(conocidos, f.dep)} para certificar con ese grano y campaña.</p>}
      {lista.length > 0 && rs && (
        <FormEmitir boton="Emitir certificado de depósito en ARCA" confirmar="Se emite el certificado de depósito en ARCA. ¿Emitir?">
          <input type="hidden" name="tipo" value="P" /><input type="hidden" name="razonSocialId" value={rs.id} />
          <input type="hidden" name="cuitDepositante" value={f.dep} /><input type="hidden" name="codGrano" value={f.grano} /><input type="hidden" name="campania" value={f.campania} />
          <input type="hidden" name="descripcionGrano" value={grano} />
          <section className="certificados-bloque tarjeta">
            <h2 className="certificados-bloque__titulo">Cartas de porte de {nombreDe(conocidos, f.dep)}{grano && ` · ${grano}`} · campaña {f.campania}</h2>
            <p className="certificados-ayuda">Marcá las que entran en este certificado. Los kilos son los de la confirmación definitiva; la humedad y las mermas vienen de la confirmación del arribo o del ingreso de la planta (se pueden cambiar). Importes en pesos y mermas en kg.</p>
            <div className="certificados-tabla-caja">
              <table className="certificados-tabla">
                <thead><tr><th>Va</th><th>CTG / carta de porte</th><th>Ingreso</th><th className="certificados-tabla__numero">Kg confirmados</th><th className="certificados-tabla__numero">Humedad %</th><th className="certificados-tabla__numero">Merma secado kg</th><th className="certificados-tabla__numero">Tarifa secado</th><th className="certificados-tabla__numero">Importe secado</th><th className="certificados-tabla__numero">Merma zarandeo kg</th><th className="certificados-tabla__numero">Tarifa zarandeo</th><th className="certificados-tabla__numero">Importe zarandeo</th></tr></thead>
                <tbody>
                  {lista.map((c, i) => {
                    const p = (k: string) => `ctg_${i}_${k}`;
                    const num = (k: string, v: string) => <td><input name={p(k)} defaultValue={v} inputMode="decimal" className="input certificados-tabla__numero" /></td>;
                    return (
                      <tr key={c.ctg} className={c.certificado ? "certificados-tabla__fila--hecha" : ""}>
                        <td>{c.certificado ? <span title="Ya certificada">✓</span> : <input type="checkbox" name={p("incluir")} value="1" defaultChecked />}</td>
                        <td><input type="hidden" name={p("ctg")} value={c.ctg} /><input type="hidden" name={p("cp")} value={c.nroCartaPorte} /><b>{c.ctg}</b>{c.fecha && <> · {c.fecha.slice(8, 10)}/{c.fecha.slice(5, 7)}</>}{c.certificado && <div className="certificados-ayuda">Ya en el certificado {c.certificado}</div>}</td>
                        <td>{c.ingreso ? <Link className="certificados-item__enlace" href={`/planta/${c.ingreso.id}`}>{numeroIngreso(c.ingreso.numero)}</Link> : <span className="certificados-ayuda">Sin ingreso</span>}</td>
                        {num("peso", String(c.kilos))}{num("humedad", coma(c.arribo?.humedad ?? c.ingreso?.humedad))}{num("mermaSecado", c.arribo ? String(c.arribo.kgHumedad) : c.ingreso?.mermaKg ? String(c.ingreso.mermaKg) : "")}
                        {num("tarSecado", "")}{num("impSecado", "")}{num("mermaZarandeo", c.arribo?.kgZaranda ? String(c.arribo.kgZaranda) : "")}{num("tarZarandeo", "")}{num("impZarandeo", "")}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="certificados-ayuda">Total confirmado: {kg(lista.filter((c) => !c.certificado).reduce((a, c) => a + c.kilos, 0))} (sin las ya certificadas).</p>
          </section>
          <section className="certificados-bloque tarjeta">
            <h2 className="certificados-bloque__titulo">Servicios y mermas del certificado</h2>
            <div className="certificados-grilla">
              {[["montoAlmacenaje", "Almacenaje $"], ["montoAcarreo", "Acarreo $"], ["montoGastosGenerales", "Gastos generales $"], ["montoZarandeo", "Zarandeo $"], ["secadoDe", "Secado: humedad de %"], ["secadoA", "Secado: humedad a %"], ["montoSecado", "Secado $"], ["montoPuntoExceso", "$ por cada punto de exceso"], ["montoOtros", "Otros $"], ["mermaVolatil", "Merma volátil kg"], ["formaDePago", "Forma de pago de los servicios"]].map(([n, t]) => (
                <label key={n}><span className="etiqueta">{t}</span><input name={n} defaultValue={n === "mermaVolatil" && volatilArribo ? String(volatilArribo) : undefined} inputMode={n === "formaDePago" ? "text" : "decimal"} maxLength={n === "formaDePago" ? 20 : undefined} className="input" /></label>
              ))}
            </div>
          </section>
          <section className="certificados-bloque tarjeta">
            <h2 className="certificados-bloque__titulo">Otros datos (opcionales)</h2>
            <div className="certificados-grilla">
              <label><span className="etiqueta">N° de ingresos brutos del depositante</span><input name="iibbDepositante" inputMode="numeric" className="input" /></label>
              <label><span className="etiqueta">CUIT del corredor</span><input name="cuitCorredor" inputMode="numeric" className="input" /></label>
              <label><span className="etiqueta">Datos adicionales</span><input name="datosAdicionales" maxLength={400} className="input" /></label>
            </div>
            <details><summary className="certificados-item__enlace">Calidad (también se puede informar después)</summary>
              <div className="certificados-grilla">
                <label><span className="etiqueta">N° de análisis de la muestra</span><input name="cal_analisis" inputMode="numeric" className="input" /></label>
                <label><span className="etiqueta">N° de boletín</span><input name="cal_boletin" inputMode="numeric" className="input" /></label>
                <label><span className="etiqueta">Grado</span><select name="cal_grado" className="input" defaultValue=""><option value="">—</option>{GRADOS.map((g) => <option key={g} value={g}>{g}</option>)}</select></label>
                <label><span className="etiqueta">Valor de grado (con FG, F1, F2, F3)</span><input name="cal_valorGrado" inputMode="decimal" className="input" /></label>
                <label><span className="etiqueta">Factor</span><input name="cal_factor" inputMode="decimal" className="input" /></label>
                <label><span className="etiqueta">Contenido proteico %</span><input name="cal_proteina" inputMode="decimal" className="input" /></label>
              </div>
            </details>
          </section>
        </FormEmitir>
      )}
    </>
  );
}
