"use client";
import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { crearLaborAccion } from "./acciones";

type Op = { valor: string; etiqueta: string };
interface Props {
  campanias: Op[];
  lotes: (Op & { superficie: string })[];
  siembras: (Op & { campaniaId: string; loteId: string; superficie: string })[];
  tipos: Op[];
  equipos: Op[];
  contratistas: Op[];
  insumos: (Op & { unidad: string })[];
  depositos: Op[];
  stock: Record<string, string>; // "articulo-deposito" → cantidad
  inicial: Record<string, string>;
}

export function FormLabor(p: Props) {
  const [estado, enviar, pendiente] = useActionState(crearLaborAccion, undefined);
  const [v, setV] = useState<Record<string, string>>({ fecha: new Date().toISOString().slice(0, 10), ...p.inicial });
  const [lineas, setLineas] = useState<number[]>([0]);
  const [ins, setIns] = useState<Record<string, string>>({});
  const e = estado?.errores ?? {};
  const set = (k: string, val: string) =>
    setV((prev) => {
      const n = { ...prev, [k]: val };
      if (k === "loteId" || k === "campaniaId") {
        const s = p.siembras.filter((x) => x.campaniaId === n.campaniaId && x.loteId === n.loteId);
        n.siembraId = s.length === 1 ? s[0].valor : "";
        if (!prev.hectareas) n.hectareas = s[0]?.superficie ?? p.lotes.find((l) => l.valor === n.loteId)?.superficie ?? "";
      }
      return n;
    });
  const siembrasFiltradas = useMemo(() => p.siembras.filter((x) => x.campaniaId === v.campaniaId && x.loteId === v.loteId), [p.siembras, v.campaniaId, v.loteId]);
  const Sel = ({ k, label, lista, req, ayuda }: { k: string; label: string; lista: Op[]; req?: boolean; ayuda?: string }) => (
    <div>
      <label className="etiqueta">{label} {req && <span className="text-red-500">*</span>}</label>
      <select name={k} value={v[k] ?? ""} onChange={(ev) => set(k, ev.target.value)} className={`input ${e[k] ? "!border-red-400" : ""}`}>
        <option value="">{req ? "Seleccionar…" : "— Ninguno —"}</option>
        {lista.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
      </select>
      {e[k] ? <p className="mt-1 text-xs text-red-600">{e[k]}</p> : <Ayuda t={ayuda} />}
    </div>
  );
  const Ayuda = ({ t }: { t?: string }) => (t ? <p className="mt-1 text-xs text-gray-500">{t}</p> : null);
  const Inp = ({ k, label, req, tipo = "text", modo, ayuda }: { k: string; label: string; req?: boolean; tipo?: string; modo?: "decimal"; ayuda?: string }) => (
    <div>
      <label className="etiqueta">{label} {req && <span className="text-red-500">*</span>}</label>
      <input name={k} type={tipo} inputMode={modo} value={v[k] ?? ""} onChange={(ev) => set(k, ev.target.value)} className={`input ${e[k] ? "!border-red-400" : ""}`} />
      {e[k] ? <p className="mt-1 text-xs text-red-600">{e[k]}</p> : <Ayuda t={ayuda} />}
    </div>
  );
  return (
    <form action={enviar} className="space-y-5">
      {estado?.mensaje && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</div>}
      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 text-sm font-semibold text-gray-700">Dónde y qué</legend>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Inp({ k: "fecha", label: "Fecha", tipo: "date", req: true })}
          {Sel({ k: "campaniaId", label: "Campaña", lista: p.campanias, req: true })}
          {Sel({ k: "loteId", label: "Lote", lista: p.lotes, req: true })}
          <div>
            <label className="etiqueta">Siembra / cultivo</label>
            <select name="siembraId" value={v.siembraId ?? ""} onChange={(ev) => set("siembraId", ev.target.value)} className="input">
              <option value="">— Sin cultivo (ej. barbecho) —</option>
              {siembrasFiltradas.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
            </select>
            <p className="mt-1 text-xs text-gray-500">Sin siembra, el costo queda en el lote/campaña (se puede prorratear como gasto).</p>
          </div>
          {Sel({ k: "tipoLaborId", label: "Tipo de labor", lista: p.tipos, req: true, ayuda: "Siembra, pulverización, fertilización, cosecha, labranza…" })}
          {Inp({ k: "hectareas", label: "Hectáreas", req: true, modo: "decimal", ayuda: "Las trabajadas; se propone la superficie sembrada o del lote." })}
        </div>
      </fieldset>
      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 text-sm font-semibold text-gray-700">Quién y con qué</legend>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Sel({ k: "equipoId", label: "Equipo propio", lista: p.equipos, ayuda: "Si la hizo la empresa: tractor, pulverizadora, sembradora…" })}
          {Inp({ k: "operador", label: "Operador" })}
          {Sel({ k: "contratistaId", label: "Contratista", lista: p.contratistas, ayuda: "Si la hizo un tercero." })}
          {Inp({ k: "horas", label: "Horas", modo: "decimal" })}
          {Inp({ k: "costoServicio", label: "Costo del servicio / labor ($)", modo: "decimal", ayuda: "Lo que cobró el contratista o el costo propio (sin los insumos)." })}
          {Inp({ k: "combustibleLitros", label: "Combustible (litros)", modo: "decimal" })}
        </div>
        <p className="mt-2 text-xs text-gray-500">El costo del combustible se integra desde el módulo de Combustible (Etapa 5); acá se registran los litros.</p>
      </fieldset>
      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 text-sm font-semibold text-gray-700">Insumos aplicados (se descuentan del stock)</legend>
        <div className="space-y-2">
          {lineas.map((i) => {
            const k = `${ins[`art_${i}`] ?? ""}-${ins[`dep_${i}`] ?? ""}`;
            const disp = p.stock[k];
            const unidad = p.insumos.find((x) => x.valor === ins[`art_${i}`])?.unidad ?? "";
            return (
              <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1.3fr_1fr_1fr_auto]">
                <select name={`ins_art_${i}`} className="input" value={ins[`art_${i}`] ?? ""} onChange={(ev) => setIns({ ...ins, [`art_${i}`]: ev.target.value })}>
                  <option value="">Insumo…</option>
                  {p.insumos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
                </select>
                <select name={`ins_dep_${i}`} className="input" value={ins[`dep_${i}`] ?? (p.depositos[0]?.valor ?? "")} onChange={(ev) => setIns({ ...ins, [`dep_${i}`]: ev.target.value })}>
                  {p.depositos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
                </select>
                <input name={`ins_dosis_${i}`} inputMode="decimal" placeholder={`Dosis/ha ${unidad}`} className="input" />
                <input name={`ins_cant_${i}`} inputMode="decimal" placeholder={`o cantidad total ${unidad}`} className="input" />
                <button type="button" className="btn-secundario" aria-label="Quitar línea" onClick={() => setLineas(lineas.filter((x) => x !== i))}>✕</button>
                {disp !== undefined && <p className="text-xs text-gray-500 sm:col-span-5">Disponible en ese depósito: {disp} {unidad}</p>}
                {e[`insumo${lineas.indexOf(i)}`] && <p className="text-xs text-red-600 sm:col-span-5">{e[`insumo${lineas.indexOf(i)}`]}</p>}
              </div>
            );
          })}
        </div>
        {lineas.length < 12 && <button type="button" className="btn-secundario mt-2" onClick={() => setLineas([...lineas, Math.max(-1, ...lineas) + 1])}>+ Agregar insumo</button>}
        <p className="mt-2 text-xs text-gray-500">Con dosis/ha se calcula dosis × hectáreas. El costo sale del costo promedio del stock: no hace falta cargarlo.</p>
      </fieldset>
      <div>
        <label className="etiqueta">Observaciones</label>
        <textarea name="observaciones" rows={2} value={v.observaciones ?? ""} onChange={(ev) => set("observaciones", ev.target.value)} className="input" />
      </div>
      <div className="barra-guardar">
        <button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : "Guardar labor"}</button>
        <Link href="/labores" className="btn-secundario">Cancelar</Link>
      </div>
    </form>
  );
}
