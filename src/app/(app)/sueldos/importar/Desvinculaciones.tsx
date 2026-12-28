"use client";
// FB-486: al subir el mensual, ¿hubo desvinculaciones en el mes? Los elegidos no entran en el mes: quedan de baja y en la
// liquidación final del mes («NOV26 LF»), pendiente del archivo del contador.
import { useState } from "react";
import "./Desvinculaciones.css";

export type Candidato = { clave: string; nombre: string; legajo: string; cuil?: string; empleadoId?: number; enArchivo: boolean };

export function Desvinculaciones({ candidatos, etiquetaLf, alCambiar }: { candidatos: Candidato[]; etiquetaLf: string; alCambiar: (cantidad: number) => void }) {
  const [hubo, setHubo] = useState<"" | "si" | "no">("");
  const [elegidos, setElegidos] = useState<Set<string>>(new Set());
  const poner = (s: Set<string>) => { setElegidos(s); alCambiar(s.size); };
  const valor = hubo === "si" ? candidatos.filter((c) => elegidos.has(c.clave)).map((c) => ({ cuil: c.cuil, empleadoId: c.empleadoId })) : [];
  return (
    <fieldset className="desvinculaciones">
      <legend className="desvinculaciones__pregunta">¿Hubo desvinculaciones en el mes?</legend>
      <div className="desvinculaciones__opciones">
        <label><input type="radio" name="hubo" value="no" required checked={hubo === "no"} onChange={() => { setHubo("no"); poner(new Set()); }} /> No</label>
        <label><input type="radio" name="hubo" value="si" required checked={hubo === "si"} onChange={() => setHubo("si")} /> Sí</label>
      </div>
      <input type="hidden" name="desvinculados" value={JSON.stringify(valor)} />
      {hubo === "si" && (
        <>
          <p className="desvinculaciones__ayuda">Tildá quiénes se desvincularon: no entran en este mes, quedan dados de baja y pasan a <b>{etiquetaLf}</b>, pendiente de la liquidación final del contador.</p>
          <ul className="desvinculaciones__lista">
            {candidatos.map((c) => (
              <li key={c.clave}>
                <label className="desvinculaciones__nombre">
                  <input type="checkbox" checked={elegidos.has(c.clave)} onChange={(e) => { const n = new Set(elegidos); if (e.target.checked) n.add(c.clave); else n.delete(c.clave); poner(n); }} />
                  {c.legajo ? `${c.legajo} · ` : ""}{c.nombre}{!c.enArchivo && <span className="desvinculaciones__nota">no viene en el archivo</span>}
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
    </fieldset>
  );
}
