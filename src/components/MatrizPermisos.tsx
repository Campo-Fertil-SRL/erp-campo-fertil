"use client";
import { useMemo, useState } from "react";

export interface ItemPermiso {
  codigo: string;
  nombre: string;
  acciones: string[];
}
export interface ModuloPermisos {
  nombre: string;
  items: ItemPermiso[];
}

interface Props {
  modulos: ModuloPermisos[];
  acciones: Record<string, string>;
  seleccionados: string[];
  /** Permisos del rol: si se pasa, se marcan las diferencias (agregados / quitados) del usuario. */
  base?: string[];
  editable: boolean;
}

/** Matriz de permisos: módulo → ítem → acción, con marcado de módulo completo e ítem completo. */
export function MatrizPermisos({ modulos, acciones, seleccionados, base, editable }: Props) {
  const [sel, setSel] = useState(() => new Set(seleccionados));
  const baseSet = useMemo(() => (base ? new Set(base) : null), [base]);
  const cols = Object.keys(acciones);
  const codigosItem = (i: ItemPermiso) => i.acciones.map((a) => `${i.codigo}.${a}`);
  const codigosModulo = (m: ModuloPermisos) => m.items.flatMap(codigosItem);

  const alternar = (codigos: string[], valor: boolean) =>
    setSel((prev) => {
      const n = new Set(prev);
      for (const c of codigos) {
        if (valor) n.add(c);
        else n.delete(c);
      }
      return n;
    });

  const estado = (codigos: string[]) => {
    const marcados = codigos.filter((c) => sel.has(c)).length;
    return { todos: marcados === codigos.length && codigos.length > 0, algunos: marcados > 0 && marcados < codigos.length, marcados };
  };

  const Casilla = ({ codigos, titulo }: { codigos: string[]; titulo: string }) => {
    const e = estado(codigos);
    return (
      <input
        type="checkbox"
        title={titulo}
        className="h-4 w-4 accent-marca-600"
        checked={e.todos}
        ref={(el) => { if (el) el.indeterminate = e.algunos; }}
        disabled={!editable}
        onChange={(ev) => alternar(codigos, ev.target.checked)}
      />
    );
  };

  const cambios = baseSet ? { agregados: [...sel].filter((c) => !baseSet.has(c)).length, quitados: [...baseSet].filter((c) => !sel.has(c)).length } : null;

  return (
    <div className="space-y-3">
      {[...sel].map((c) => <input key={c} type="hidden" name="permiso" value={c} />)}
      {cambios && (
        <p className="text-sm text-gray-600">
          Diferencias con el rol: <span className="font-medium text-green-700">{cambios.agregados} agregado(s)</span> ·{" "}
          <span className="font-medium text-red-700">{cambios.quitados} quitado(s)</span>
          <span className="ml-2 text-xs text-gray-400">(verde = agregado a este usuario, rojo tachado = quitado)</span>
        </p>
      )}
      {modulos.map((m) => {
        const e = estado(codigosModulo(m));
        return (
          <details key={m.nombre} className="tarjeta overflow-hidden" open>
            <summary className="flex cursor-pointer items-center gap-3 bg-gray-50 px-4 py-2.5">
              <span onClick={(ev) => ev.stopPropagation()}><Casilla codigos={codigosModulo(m)} titulo={`Todo el módulo ${m.nombre}`} /></span>
              <span className="font-semibold">{m.nombre}</span>
              <span className="text-xs text-gray-500">{e.marcados} de {codigosModulo(m).length} permisos</span>
            </summary>
            <div className="overflow-x-auto">
              <table className="tabla">
                <thead>
                  <tr>
                    <th className="w-8"></th>
                    <th>Ítem</th>
                    {cols.map((a) => <th key={a} className="text-center">{acciones[a]}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {m.items.map((i) => (
                    <tr key={i.codigo}>
                      <td><Casilla codigos={codigosItem(i)} titulo={`Todo ${i.nombre}`} /></td>
                      <td className="font-medium">{i.nombre}</td>
                      {cols.map((a) => {
                        if (!i.acciones.includes(a)) return <td key={a} className="text-center text-gray-300">·</td>;
                        const c = `${i.codigo}.${a}`;
                        const agregado = baseSet && sel.has(c) && !baseSet.has(c);
                        const quitado = baseSet && !sel.has(c) && baseSet.has(c);
                        return (
                          <td key={a} className={`text-center ${agregado ? "bg-green-50" : quitado ? "bg-red-50" : ""}`}>
                            <input type="checkbox" className="h-4 w-4 accent-marca-600" checked={sel.has(c)} disabled={!editable} onChange={(ev) => alternar([c], ev.target.checked)} />
                            {quitado && <span className="ml-1 text-[10px] text-red-600 line-through">rol</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        );
      })}
    </div>
  );
}
