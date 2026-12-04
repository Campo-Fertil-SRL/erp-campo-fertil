"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { crearLiquidacionAccion, vistaPreviaLiquidacion } from "./acciones";
import { tn, pesos, num } from "@/lib/formato";

type Previa = Awaited<ReturnType<typeof vistaPreviaLiquidacion>>;

export function FormNueva({ choferes, desde, hasta }: { choferes: { valor: string; etiqueta: string }[]; desde: string; hasta: string }) {
  const [estado, enviar, pend] = useActionState(crearLiquidacionAccion, undefined);
  const [v, setV] = useState({ choferId: "", desde, hasta });
  const [prev, setPrev] = useState<Previa>(null);
  const [, iniciar] = useTransition();
  useEffect(() => { iniciar(async () => setPrev(await vistaPreviaLiquidacion(v.choferId, v.desde, v.hasta))); }, [v]);
  const comision = prev?.viajes.reduce((a, x) => a + Number(x.comision), 0) ?? 0;
  const viaticos = prev?.viajes.reduce((a, x) => a + x.viaticos, 0) ?? 0;
  const adelantos = prev?.adelantos.reduce((a, x) => a + Number(x.importe), 0) ?? 0;
  const sueldo = Number(prev?.sueldo ?? 0);
  return (
    <form action={enviar} className="space-y-4">
      {estado?.error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{estado.error}</p>}
      <div className="tarjeta grid gap-3 p-4 sm:grid-cols-3">
        <div><label className="etiqueta">Chofer *</label><select name="choferId" value={v.choferId} onChange={(e) => setV({ ...v, choferId: e.target.value })} className="input"><option value="">Seleccionar…</option>{choferes.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></div>
        <div><label className="etiqueta">Desde *</label><input type="date" name="desde" value={v.desde} onChange={(e) => setV({ ...v, desde: e.target.value })} className="input" /></div>
        <div><label className="etiqueta">Hasta *</label><input type="date" name="hasta" value={v.hasta} onChange={(e) => setV({ ...v, hasta: e.target.value })} className="input" /></div>
        <div className="sm:col-span-3"><label className="etiqueta">Observaciones</label><input name="observaciones" className="input" /></div>
      </div>
      {prev && (
        <div className="tarjeta overflow-x-auto p-4 text-sm">
          <p className="mb-2 font-semibold">Pendiente de liquidar: {prev.viajes.length} viajes finalizados</p>
          {prev.viajes.length > 0 && (
            <table className="tabla mb-3"><thead><tr><th>Fecha</th><th>Viaje</th><th>Recorrido</th><th>CTG</th><th className="text-right">t carga</th><th className="text-right">t descarga / aforo</th><th className="text-right">Facturación</th><th className="text-right">Comisión (estimada)</th><th className="text-right">Viáticos</th></tr></thead>
              <tbody>{prev.viajes.map((x) => <tr key={x.id}><td>{x.fecha}</td><td>{x.numero}</td><td>{x.recorrido}</td><td className="whitespace-nowrap">{x.ctg || "—"}</td><td className="text-right">{tn(x.toneladas)}</td><td className="whitespace-nowrap text-right">{x.descarga.t ? <>{tn(x.descarga.t)}{x.descarga.aforo && <span className="ml-1 text-xs text-gray-500">(aforo)</span>}</> : "—"}</td><td className="text-right">{pesos(x.importe)}</td><td className="text-right">{pesos(x.comision)}</td><td className="text-right">{pesos(x.viaticos)}</td></tr>)}</tbody></table>
          )}
          {sueldo > 0 && <p className="text-marca-800">Sueldo fijo del período: {pesos(sueldo)}</p>}
          <p className="mt-2 font-semibold">Total estimado: {pesos(sueldo + comision + viaticos)} <span className="font-normal text-gray-500">({sueldo > 0 ? `sueldo ${pesos(sueldo)} + ` : ""}comisión {pesos(comision)} + viáticos {pesos(viaticos)}; la comisión definitiva sale del % de la ficha al crearla; adicionales y descuentos se agregan después)</span></p>
          {prev.adelantos.length > 0 && <p className="mt-1 text-orange-700">El chofer tiene {prev.adelantos.length} adelanto(s) por {pesos(adelantos)}: no se descuentan acá, se descuentan en su cuenta corriente al pagarle.</p>}
        </div>
      )}
      <div className="barra-guardar">
        <button className="btn-primario" disabled={pend || !prev || (!prev.viajes.length && !sueldo)}>{pend ? "Creando…" : "Crear liquidación (Borrador)"}</button>
        <Link href="/liquidaciones" className="btn-secundario">Cancelar</Link>
      </div>
    </form>
  );
}
