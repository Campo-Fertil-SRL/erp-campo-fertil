"use client";
// FB-486/487: al importar el mensual, un popup pregunta si hubo desvinculaciones en el mes. Con «Sí» se arma la lista de
// los que se fueron: no entran en el mes, quedan de baja y pasan a la liquidación final del mes («NOV26 LF»), pendiente.
import { useRef, useState } from "react";
import "./Desvinculaciones.css";

export type Candidato = { clave: string; nombre: string; legajo: string; cuil?: string; empleadoId?: number; enArchivo: boolean };

/** El botón «Importar» del mensual: abre el popup; los botones del popup envían el formulario que lo contiene. */
export function Desvinculaciones({ candidatos, etiquetaLf, enArchivo, deshabilitado, etiquetaBoton }: { candidatos: Candidato[]; etiquetaLf: string; enArchivo: number; deshabilitado: boolean; etiquetaBoton: string }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [hubo, setHubo] = useState(false);
  const [lista, setLista] = useState<string[]>([]);
  const [elegido, setElegido] = useState("");
  const elegidos = lista.map((k) => candidatos.find((c) => c.clave === k)!).filter(Boolean);
  const quedan = candidatos.filter((c) => !lista.includes(c.clave));
  const valor = hubo ? elegidos.map((c) => ({ cuil: c.cuil, empleadoId: c.empleadoId })) : [];
  const importan = enArchivo - (hubo ? elegidos.filter((c) => c.enArchivo).length : 0);
  const abrir = () => { setHubo(false); setLista([]); setElegido(""); dialogo.current?.showModal(); };
  const cerrar = () => dialogo.current?.close();
  const agregar = () => { if (elegido) { setLista([...lista, elegido]); setElegido(""); } };
  return (
    <>
      <input type="hidden" name="desvinculados" value={JSON.stringify(valor)} />
      <button type="button" className="btn-primario" disabled={deshabilitado} onClick={abrir}>{etiquetaBoton}</button>
      <dialog ref={dialogo} className="desvinculaciones" aria-labelledby="desvinculaciones-titulo">
        <h2 id="desvinculaciones-titulo" className="desvinculaciones__titulo">¿Hubo desvinculaciones en el mes?</h2>
        {!hubo ? (
          <div className="desvinculaciones__acciones">
            <button type="submit" className="btn-secundario" onClick={cerrar}>No, importar el mes</button>
            <button type="button" className="btn-primario" onClick={() => setHubo(true)}>Sí</button>
          </div>
        ) : (
          <>
            <p className="desvinculaciones__ayuda">Agregá a los que se desvincularon: no entran en este mes, quedan dados de baja y pasan a <b>{etiquetaLf}</b>, pendiente de la liquidación final del contador.</p>
            <div className="desvinculaciones__agregar">
              <select className="input desvinculaciones__select" value={elegido} onChange={(e) => setElegido(e.target.value)} aria-label="Empleado que se desvinculó">
                <option value="">Elegí el empleado…</option>
                {quedan.map((c) => <option key={c.clave} value={c.clave}>{c.legajo ? `${c.legajo} · ` : ""}{c.nombre}{c.enArchivo ? "" : " (no viene en el archivo)"}</option>)}
              </select>
              <button type="button" className="btn-secundario" disabled={!elegido} onClick={agregar}>Agregar</button>
            </div>
            {elegidos.length ? (
              <ul className="desvinculaciones__lista">
                {elegidos.map((c) => (
                  <li key={c.clave} className="desvinculaciones__item">
                    <span>{c.legajo ? `${c.legajo} · ` : ""}{c.nombre}</span>
                    <button type="button" className="desvinculaciones__quitar" onClick={() => setLista(lista.filter((k) => k !== c.clave))} aria-label={`Quitar a ${c.nombre}`}>Quitar</button>
                  </li>
                ))}
              </ul>
            ) : <p className="desvinculaciones__vacio">Todavía no agregaste a nadie.</p>}
            <div className="desvinculaciones__acciones">
              <button type="button" className="btn-secundario" onClick={() => { setHubo(false); setLista([]); }}>Volver</button>
              <button type="submit" className="btn-primario" disabled={!elegidos.length} onClick={cerrar}>Importar {importan} empleado{importan === 1 ? "" : "s"} · {elegidos.length} a la LF</button>
            </div>
          </>
        )}
        <button type="button" className="desvinculaciones__cerrar" onClick={cerrar} aria-label="Cerrar">×</button>
      </dialog>
    </>
  );
}
