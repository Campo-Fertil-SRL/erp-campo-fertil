"use client";
import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { crearLaborAccion } from "./acciones";

type Op = { valor: string; etiqueta: string };
interface Props {
  campanias: (Op & { cultivo: string })[];
  campos: (Op & { superficie: string })[];
  lotes: (Op & { campoId: string; superficie: string })[];
  siembras: (Op & { campaniaId: string; loteId: string; campoId: string; superficie: string })[];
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
  const [manuales, setManuales] = useState<number[]>([0]);
  const [ins, setIns] = useState<Record<string, string>>({});
  const e = estado?.errores ?? {};
  // FB-266: solo los campos que tienen siembras (ese cultivo) en la campaña elegida; si la campaña no tiene ninguna, todos
  const camposDe = (campaniaId: string | undefined) => {
    const ids = new Set(p.siembras.filter((x) => x.campaniaId === campaniaId).map((x) => x.campoId));
    return ids.size ? p.campos.filter((c) => ids.has(c.valor)) : p.campos;
  };
  const set = (k: string, val: string) =>
    setV((prev) => {
      const n = { ...prev, [k]: val };
      // FB-264: campo obligatorio; lote opcional (de ese campo); el cultivo, de las siembras del lote o del campo
      // FB-266: al cambiar la campaña, si el campo elegido no tiene siembras de esa campaña, se borra
      if (k === "campaniaId" && n.campoId && !camposDe(val).some((c) => c.valor === n.campoId)) { n.campoId = ""; n.loteId = ""; }
      if (k === "campoId" && p.lotes.find((l) => l.valor === n.loteId)?.campoId !== val) n.loteId = "";
      if (k === "campoId" || k === "loteId" || k === "campaniaId") {
        const s = p.siembras.filter((x) => x.campaniaId === n.campaniaId && x.campoId === n.campoId && (!n.loteId || x.loteId === n.loteId));
        // FB-267: el cultivo es el de la campaña: con lote, la siembra de ese lote se elige sola
        n.siembraId = n.loteId && s.length === 1 ? s[0].valor : "";
        // Se propone la superficie (sembrada, del lote o del campo); si no hay ninguna cargada, se deja lo que estaba
        // FB-269: sin lote, las ha sembradas de ese cultivo (la campaña) en el campo; si no hay siembras, las del campo
        const sembradas = s.reduce((a, x) => a + (Number(x.superficie) || 0), 0);
        const ha = (n.loteId ? s[0]?.superficie || p.lotes.find((l) => l.valor === n.loteId)?.superficie : sembradas > 0 ? String(Math.round(sembradas * 100) / 100) : p.campos.find((c) => c.valor === n.campoId)?.superficie) || "";
        if (ha && (!prev.hectareas || k !== "campaniaId")) n.hectareas = ha;
      }
      if (k === "siembraId" && val) { const s = p.siembras.find((x) => x.valor === val); if (s) n.hectareas = s.superficie; }
      return n;
    });
  const siembrasFiltradas = useMemo(() => p.siembras.filter((x) => x.campaniaId === v.campaniaId && x.campoId === v.campoId && (!v.loteId || x.loteId === v.loteId)), [p.siembras, v.campaniaId, v.campoId, v.loteId]);
  const totalServicio = (() => {
    const n = (t: string | undefined) => { const x = (t ?? "").trim(); return Number(x.includes(",") ? x.replace(/\./g, "").replace(",", ".") : x); };
    const p0 = n(v.precioHa), h = n(v.hectareas);
    if (!p0 || !h) return null;
    const m = (v.monedaPrecio ?? "USD") === "USD" ? "US$" : "$";
    return `${h.toLocaleString("es-AR")} ha × ${m} ${p0.toLocaleString("es-AR")} = ${m} ${(p0 * h).toLocaleString("es-AR", { maximumFractionDigits: 2 })} (al guardar se calcula con el dólar divisa)`;
  })();
  const totalInsumo = (i: number) => {
    const n = (t: string | undefined) => { const x = (t ?? "").trim(); return Number(x.includes(",") ? x.replace(/\./g, "").replace(",", ".") : x); };
    const val = n(ins[`val_${i}`]), modo = ins[`modo_${i}`] ?? "USD_HA", h = n(v.hectareas);
    if (!val) return "";
    const m = modo.startsWith("USD") ? "US$" : "$";
    if (!modo.endsWith("_HA")) return `Total ${m} ${val.toLocaleString("es-AR")}`;
    return h ? `${h.toLocaleString("es-AR")} ha × ${m} ${val.toLocaleString("es-AR")} = ${m} ${(val * h).toLocaleString("es-AR", { maximumFractionDigits: 2 })}` : "Cargá las hectáreas";
  };
  const cultivoCampania = p.campanias.find((c) => c.valor === v.campaniaId)?.cultivo ?? "";
  const lotesDelCampo = useMemo(() => p.lotes.filter((l) => l.campoId === v.campoId), [p.lotes, v.campoId]);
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
          <div>
            <label className="etiqueta">Campo <span className="text-red-500">*</span></label>
            <select name="campoId" value={v.campoId ?? ""} onChange={(ev) => set("campoId", ev.target.value)} className={`input ${e.campoId ? "!border-red-400" : ""}`} disabled={!v.campaniaId}>
              <option value="">Seleccionar…</option>
              {camposDe(v.campaniaId).map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
            </select>
            {e.campoId ? <p className="mt-1 text-xs text-red-600">{e.campoId}</p> : <p className="mt-1 text-xs text-gray-500">{!v.campaniaId ? "Elegí primero la campaña." : p.siembras.some((x) => x.campaniaId === v.campaniaId) ? "Solo los campos con siembras de esta campaña." : "Esta campaña no tiene siembras: se muestran todos los campos."}</p>}
          </div>
          <div>
            <label className="etiqueta">Lote</label>
            <select name="loteId" value={v.loteId ?? ""} onChange={(ev) => set("loteId", ev.target.value)} className={`input ${e.loteId ? "!border-red-400" : ""}`} disabled={!v.campoId}>
              <option value="">— Todo el campo / sin lote —</option>
              {lotesDelCampo.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
            </select>
            {e.loteId ? <p className="mt-1 text-xs text-red-600">{e.loteId}</p> : <p className="mt-1 text-xs text-gray-500">Opcional. {v.campoId ? "" : "Elegí primero el campo."}</p>}
          </div>
          {cultivoCampania ? (
          <div>
            <label className="etiqueta">Cultivo</label>
            <input type="hidden" name="siembraId" value={v.siembraId ?? ""} />
            <p className="input bg-gray-50">{cultivoCampania}{v.loteId ? (v.siembraId ? "" : " · este lote no está sembrado en la campaña") : ""}</p>
            <p className="mt-1 text-xs text-gray-500">{v.loteId ? "Es el de la campaña: la labor queda en el cultivo de ese lote." : "Es el de la campaña. Sin lote, el costo se reparte entre los lotes sembrados de este campo (por ha)."}</p>
          </div>
          ) : (
          <div>
            <label className="etiqueta">Siembra / cultivo</label>
            <select name="siembraId" value={v.siembraId ?? ""} onChange={(ev) => set("siembraId", ev.target.value)} className="input">
              <option value="">— Sin cultivo (ej. barbecho) —</option>
              {siembrasFiltradas.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
            </select>
            <p className="mt-1 text-xs text-gray-500">Si elegís el cultivo, la labor queda en su lote. Sin cultivo, el costo queda en el campo / lote de la campaña.</p>
          </div>
          )}
          {Sel({ k: "tipoLaborId", label: "Tipo de labor", lista: p.tipos, req: true, ayuda: "Siembra, pulverización, fertilización, cosecha, labranza…" })}
          {Inp({ k: "hectareas", label: "Hectáreas", req: true, modo: "decimal", ayuda: "Las trabajadas; se proponen las ha sembradas de ese cultivo en el campo (o en el lote elegido)." })}
        </div>
      </fieldset>
      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 text-sm font-semibold text-gray-700">Quién y con qué</legend>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Sel({ k: "equipoId", label: "Equipo propio", lista: p.equipos, ayuda: "Si la hizo la empresa: tractor, pulverizadora, sembradora…" })}
          {Inp({ k: "operador", label: "Operador" })}
          {Sel({ k: "contratistaId", label: "Contratista", lista: p.contratistas, ayuda: "Si la hizo un tercero." })}
          {Inp({ k: "horas", label: "Horas", modo: "decimal" })}
          {/* FB-270: valor por ha en pesos o dólares, con la fecha de compra (dólar divisa) */}
          <div>
            <label className="etiqueta">Valor por ha del servicio</label>
            <div className="flex gap-2">
              <input name="precioHa" inputMode="decimal" value={v.precioHa ?? ""} onChange={(ev) => set("precioHa", ev.target.value)} className={`input ${e.precioHa ? "!border-red-400" : ""}`} placeholder="ej. 25" />
              <select name="monedaPrecio" value={v.monedaPrecio ?? "USD"} onChange={(ev) => set("monedaPrecio", ev.target.value)} className="input w-28">
                <option value="USD">US$/ha</option><option value="ARS">$/ha</option>
              </select>
            </div>
            {e.precioHa ? <p className="mt-1 text-xs text-red-600">{e.precioHa}</p> : <p className="mt-1 text-xs text-gray-500">{totalServicio ?? "Lo que cobró el contratista por ha (sin los insumos)."}</p>}
          </div>
          <div>
            <label className="etiqueta">Fecha de compra</label>
            <input name="fechaPrecio" type="date" value={v.fechaPrecio ?? v.fecha ?? ""} onChange={(ev) => set("fechaPrecio", ev.target.value)} className={`input ${e.fechaPrecio ? "!border-red-400" : ""}`} />
            {e.fechaPrecio ? <p className="mt-1 text-xs text-red-600">{e.fechaPrecio}</p> : <p className="mt-1 text-xs text-gray-500">Con el dólar divisa de esa fecha se pasa a pesos (o a dólares, si el valor es en pesos).</p>}
          </div>
          {Inp({ k: "costoServicio", label: "O costo total del servicio ($)", modo: "decimal", ayuda: "Si no lo cargás por ha: el total en pesos (contratista o costo propio, sin los insumos)." })}
          {Inp({ k: "combustibleLitros", label: "Combustible (litros)", modo: "decimal" })}
        </div>
        <p className="mt-2 text-xs text-gray-500">El costo del combustible se integra desde el módulo de Combustible (Etapa 5); acá se registran los litros.</p>
      </fieldset>
      {/* FB-268: insumos cargados a mano (no tocan el stock ni otros módulos) */}
      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 text-sm font-semibold text-gray-700">Insumos usados (carga manual)</legend>
        <p className="mb-2 text-xs text-gray-500">Semilla, fertilizante, agroquímicos… con lo que costó: valor por ha o total, en pesos o dólares, y la fecha de compra (con el dólar divisa de esa fecha se pasa a pesos o a dólares). No descuenta nada del stock: solo suma al costo de la labor.</p>
        <div className="space-y-2">
          {manuales.map((i, n) => (
            <div key={i} className="grid gap-2 rounded-md border border-gray-200 p-2 sm:grid-cols-2 lg:grid-cols-[2fr_1.3fr_0.7fr_0.7fr]">
              <input name={`man_desc_${i}`} placeholder="Insumo (ej. Glifosato)" className="input" />
              <select name={`man_cat_${i}`} className="input" defaultValue="HERBICIDA">
                <option value="SEMILLA">Semilla</option><option value="FERTILIZANTE">Fertilizante</option><option value="HERBICIDA">Herbicida / fitosanitario</option><option value="OTRO">Otro</option>
              </select>
              <input name={`man_cant_${i}`} inputMode="decimal" placeholder="Cantidad" className="input" />
              <input name={`man_uni_${i}`} placeholder="Unidad (l, kg…)" className="input" />
              {/* FB-271: valor por ha o total, en pesos o dólares, con la fecha de compra */}
              <div className="flex gap-2 sm:col-span-2 lg:col-span-1">
                <input name={`man_val_${i}`} inputMode="decimal" placeholder="Valor" className="input" value={ins[`val_${i}`] ?? ""} onChange={(ev) => setIns({ ...ins, [`val_${i}`]: ev.target.value })} />
                <select name={`man_modo_${i}`} className="input w-32" value={ins[`modo_${i}`] ?? "USD_HA"} onChange={(ev) => setIns({ ...ins, [`modo_${i}`]: ev.target.value })}>
                  <option value="USD_HA">US$/ha</option><option value="ARS_HA">$/ha</option><option value="USD">US$ total</option><option value="ARS">$ total</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs text-gray-600">Fecha de compra
                <input name={`man_fecha_${i}`} type="date" className="input" value={ins[`fecha_${i}`] ?? v.fecha ?? ""} onChange={(ev) => setIns({ ...ins, [`fecha_${i}`]: ev.target.value })} />
              </label>
              <p className="self-center text-xs text-gray-500 lg:col-span-1">{totalInsumo(i)}</p>
              <button type="button" className="btn-secundario justify-self-end" aria-label="Quitar insumo" onClick={() => setManuales(manuales.filter((x) => x !== i))}>✕</button>
              {e[`manual${n}`] && <p className="text-xs text-red-600 sm:col-span-2 lg:col-span-4">{e[`manual${n}`]}</p>}
            </div>
          ))}
        </div>
        {manuales.length < 20 && <button type="button" className="btn-secundario mt-2" onClick={() => setManuales([...manuales, Math.max(-1, ...manuales) + 1])}>+ Agregar insumo</button>}
      </fieldset>
      <details className="tarjeta p-4 md:p-5">
        <summary className="cursor-pointer text-sm font-semibold text-gray-700">Insumos del depósito (se descuentan del stock) <span className="font-normal text-gray-500">· opcional, cuando el stock esté armado</span></summary>
        <div className="mt-3">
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
      </div>
      </details>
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
