"use client";
// FB-486/487: al importar el mensual, un popup pregunta si hubo desvinculaciones en el mes. Con «Sí» se arma la lista de
// los que se fueron: no entran en el mes, quedan de baja y pasan a la liquidación final del mes («NOV26 LF»), pendiente.
// FB-493: después, la lista de a quiénes no se les aplica la variación del Plus del mes (de entrada, los vendedores de los
// convenios cargados «sin los vendedores»): se pueden quitar (reciben el % del mes) o agregar otros (no lo reciben).
import { useRef, useState } from "react";
import "./Desvinculaciones.css";

export type Candidato = { clave: string; nombre: string; legajo: string; cuil?: string; empleadoId?: number; enArchivo: boolean };
type Paso = "desv" | "lista" | "variacion";

const nombre = (c: Candidato) => `${c.legajo ? `${c.legajo} · ` : ""}${c.nombre}`;

const normalizar = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** FB-494: lista con buscador (se escribe y aparecen los que coinciden; clic o Enter agrega) y «Quitar». */
function Lista({ todos, elegidos, poner, vacio, etiqueta }: { todos: Candidato[]; elegidos: string[]; poner: (l: string[]) => void; vacio: string; etiqueta: string }) {
  const [texto, setTexto] = useState("");
  const lista = elegidos.map((k) => todos.find((c) => c.clave === k)).filter((c): c is Candidato => !!c);
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean);
  const coinciden = palabras.length ? todos.filter((c) => !elegidos.includes(c.clave) && palabras.every((p) => normalizar(nombre(c)).includes(p))).slice(0, 8) : [];
  const agregar = (c: Candidato) => { poner([...elegidos, c.clave]); setTexto(""); };
  return (
    <>
      <div className="desvinculaciones__buscar">
        <input className="input" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escribí el nombre o el legajo…" aria-label={etiqueta} autoComplete="off"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (coinciden[0]) agregar(coinciden[0]); } else if (e.key === "Escape" && texto) { e.preventDefault(); setTexto(""); } }} />
        {palabras.length > 0 && (
          <ul className="desvinculaciones__opciones-buscar" role="listbox" aria-label={etiqueta}>
            {coinciden.length ? coinciden.map((c) => (
              <li key={c.clave} role="option" aria-selected={false}>
                <button type="button" className="desvinculaciones__opcion" onClick={() => agregar(c)}>{nombre(c)}{!c.enArchivo && <span className="desvinculaciones__nota"> (no viene en el archivo)</span>}</button>
              </li>
            )) : <li className="desvinculaciones__sin-resultados">Nadie con «{texto.trim()}».</li>}
          </ul>
        )}
      </div>
      {lista.length ? (
        <ul className="desvinculaciones__lista">
          {lista.map((c) => (
            <li key={c.clave} className="desvinculaciones__item">
              <span>{nombre(c)}</span>
              <button type="button" className="desvinculaciones__quitar" onClick={() => poner(elegidos.filter((k) => k !== c.clave))} aria-label={`Quitar a ${c.nombre}`}>Quitar</button>
            </li>
          ))}
        </ul>
      ) : <p className="desvinculaciones__vacio">{vacio}</p>}
    </>
  );
}

/** El botón «Importar» del mensual: abre el popup; el último botón del popup envía el formulario que lo contiene. */
export function Desvinculaciones({ candidatos, sinVariacionInicial, etiquetaLf, enArchivo, deshabilitado, etiquetaBoton }: { candidatos: Candidato[]; sinVariacionInicial: string[]; etiquetaLf: string; enArchivo: number; deshabilitado: boolean; etiquetaBoton: string }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [paso, setPaso] = useState<Paso>("desv");
  const [desv, setDesv] = useState<string[]>([]);
  const [sinVar, setSinVar] = useState<string[]>(sinVariacionInicial);
  const datos = (claves: string[]) => JSON.stringify(claves.map((k) => candidatos.find((c) => c.clave === k)).filter((c): c is Candidato => !!c).map((c) => ({ cuil: c.cuil, empleadoId: c.empleadoId })));
  const quedan = candidatos.filter((c) => !desv.includes(c.clave));
  const importan = enArchivo - candidatos.filter((c) => c.enArchivo && desv.includes(c.clave)).length;
  const sinVarFinal = sinVar.filter((k) => !desv.includes(k));
  const abrir = () => { setPaso("desv"); setDesv([]); setSinVar(sinVariacionInicial); dialogo.current?.showModal(); };
  const cerrar = () => dialogo.current?.close();
  return (
    <>
      <input type="hidden" name="desvinculados" value={datos(desv)} />
      <input type="hidden" name="sinVariacion" value={datos(sinVarFinal)} />
      <button type="button" className="btn-primario" disabled={deshabilitado} onClick={abrir}>{etiquetaBoton}</button>
      <dialog ref={dialogo} className="desvinculaciones" aria-labelledby="desvinculaciones-titulo">
        {paso === "desv" && (
          <>
            <h2 id="desvinculaciones-titulo" className="desvinculaciones__titulo">¿Hubo desvinculaciones en el mes?</h2>
            <div className="desvinculaciones__acciones">
              <button type="button" className="btn-secundario" onClick={() => { setDesv([]); setPaso("variacion"); }}>No</button>
              <button type="button" className="btn-primario" onClick={() => setPaso("lista")}>Sí</button>
            </div>
          </>
        )}
        {paso === "lista" && (
          <>
            <h2 id="desvinculaciones-titulo" className="desvinculaciones__titulo">¿Hubo desvinculaciones en el mes?</h2>
            <p className="desvinculaciones__ayuda">Agregá a los que se desvincularon: no entran en este mes, quedan dados de baja y pasan a <b>{etiquetaLf}</b>, pendiente de la liquidación final del contador.</p>
            <Lista todos={candidatos} elegidos={desv} poner={setDesv} vacio="Todavía no agregaste a nadie." etiqueta="Empleado que se desvinculó" />
            <div className="desvinculaciones__acciones">
              <button type="button" className="btn-secundario" onClick={() => { setDesv([]); setPaso("desv"); }}>Volver</button>
              <button type="button" className="btn-primario" disabled={!desv.length} onClick={() => setPaso("variacion")}>Siguiente</button>
            </div>
          </>
        )}
        {paso === "variacion" && (
          <>
            <h2 id="desvinculaciones-titulo" className="desvinculaciones__titulo">¿A quiénes no se les aplica la variación del Plus?</h2>
            <p className="desvinculaciones__ayuda">De entrada están los vendedores de los convenios cargados «sin los vendedores». <b>Quitá</b> a los que sí reciben el % del mes y <b>agregá</b> a los que no lo reciben.</p>
            <Lista todos={quedan} elegidos={sinVarFinal} poner={setSinVar} vacio="Todos reciben la variación del Plus del mes." etiqueta="Empleado sin la variación del Plus" />
            <div className="desvinculaciones__acciones">
              <button type="button" className="btn-secundario" onClick={() => setPaso(desv.length ? "lista" : "desv")}>Volver</button>
              <button type="submit" className="btn-primario" onClick={cerrar}>Importar {importan} empleado{importan === 1 ? "" : "s"}{desv.length ? ` · ${desv.length} a la LF` : ""}</button>
            </div>
          </>
        )}
        <button type="button" className="desvinculaciones__cerrar" onClick={cerrar} aria-label="Cerrar">×</button>
      </dialog>
    </>
  );
}
