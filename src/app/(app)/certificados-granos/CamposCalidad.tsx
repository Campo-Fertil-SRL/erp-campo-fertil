// FB-469/475: los datos de calidad del certificado de depósito (como en el certificado de ARCA): análisis, boletín,
// grado, factor, proteína y los rubros del análisis (peso hectolítrico, proteínas…) con bonificación o rebaja.
import { GRADOS } from "@/lib/arca/certificacion";

const RUBROS = ["Ej. Peso hectolítrico", "Ej. Proteínas", "", ""];

export function CamposCalidad({ requerido = false }: { requerido?: boolean }) {
  return (
    <>
      <div className="certificados-grilla">
        <label><span className="etiqueta">N° de análisis de la muestra</span><input name="cal_analisis" inputMode="numeric" className="input" required={requerido} /></label>
        <label><span className="etiqueta">N° de boletín</span><input name="cal_boletin" inputMode="numeric" className="input" required={requerido} /></label>
        <label><span className="etiqueta">Grado</span><select name="cal_grado" className="input" defaultValue=""><option value="">—</option>{GRADOS.map((g) => <option key={g} value={g}>{g}</option>)}</select></label>
        <label><span className="etiqueta">Valor de grado (con FG, F1, F2, F3)</span><input name="cal_valorGrado" inputMode="decimal" className="input" /></label>
        <label><span className="etiqueta">Factor</span><input name="cal_factor" inputMode="decimal" className="input" /></label>
        <label><span className="etiqueta">Contenido proteico</span><input name="cal_proteina" inputMode="decimal" className="input" /></label>
      </div>
      <p className="certificados-ayuda">Rubros del análisis (opcional): cada uno con su %, si es bonificación o rebaja, y el importe.</p>
      {RUBROS.map((ej, i) => (
        <div key={i} className="certificados-grilla">
          <label><span className="etiqueta">Rubro</span><input name={`cal_rubro_${i}_desc`} placeholder={ej} maxLength={400} className="input" /></label>
          <label><span className="etiqueta">%</span><input name={`cal_rubro_${i}_pct`} inputMode="decimal" className="input" /></label>
          <label><span className="etiqueta">Bonificación o rebaja</span><select name={`cal_rubro_${i}_tipo`} className="input" defaultValue="B"><option value="B">Bonificación</option><option value="R">Rebaja</option></select></label>
          <label><span className="etiqueta">Importe $</span><input name={`cal_rubro_${i}_valor`} inputMode="decimal" className="input" /></label>
        </div>
      ))}
    </>
  );
}
