"use client";
import { SelectorLote } from "@/components/SelectorLote";
import type { LotesPorArticulo } from "@/lib/agro/lotesTipos";
import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { crearLaborAccion, editarLaborAccion } from "./acciones";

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
  stock: Record<string, { cantidad: string; costo: string }>; // "articulo-deposito" → saldo y costo vigente
  lotesStock?: LotesPorArticulo; // FB-320
  articulosManual?: { nombre: string; categoria: string; unidad: string; precio: string | null; moneda: string }[]; // FB-328: lotes con stock por "articulo-deposito"
  divisas: { fecha: string; valor: string }[]; // FB-272: dólar divisa venta por fecha
  /** FB-367: último valor por ha de cada contratista ("id" o "id-tipoLabor") */
  preciosContratista?: Record<string, { precioHa: string; moneda: string; fecha: string }>;
  inicial: Record<string, string>;
  /** FB-343: corregir una labor cargada */
  editarId?: number;
  inicialInsumos?: Record<string, string>;
  /** FB-366: modificar de una vez una labor repartida en varios campos / lotes */
  editarGrupo?: string;
  inicialPartes?: { campoId: string; loteId: string; siembraId: string; ha: string }[];
}

export function FormLabor(p: Props) {
  const [estado, enviar, pendiente] = useActionState(p.editarId ? editarLaborAccion : crearLaborAccion, undefined);
  const [v, setV] = useState<Record<string, string>>({ fecha: new Date().toISOString().slice(0, 10), ...p.inicial });
  const [lineas, setLineas] = useState<number[]>(() => { const n = Object.keys(p.inicialInsumos ?? {}).filter((k) => k.startsWith("origen_")).map((k) => Number(k.slice(7))).sort((a, b) => a - b); return n.length ? n : [0]; });
  // FB-342: labor repartida en varios campos / lotes (una fila por parte, con sus hectáreas)
  const [repartir, setRepartir] = useState(!!p.inicialPartes?.length);
  type Parte = { campoId: string; loteId: string; siembraId: string; ha: string };
  const [partes, setPartes] = useState<Parte[]>(p.inicialPartes?.length ? p.inicialPartes : [{ campoId: "", loteId: "", siembraId: "", ha: "" }, { campoId: "", loteId: "", siembraId: "", ha: "" }]);
  const haSugerida = (campaniaId: string | undefined, campoId: string, loteId: string) => {
    const s = p.siembras.filter((x) => x.campaniaId === campaniaId && x.campoId === campoId && (!loteId || x.loteId === loteId));
    if (loteId) return s[0]?.superficie || p.lotes.find((l) => l.valor === loteId)?.superficie || "";
    const sembradas = s.reduce((a, x) => a + (Number(x.superficie) || 0), 0);
    return sembradas > 0 ? String(Math.round(sembradas * 100) / 100) : "";
  };
  const cambiarParte = (i: number, k: keyof Parte, val: string) => setPartes((prev) => {
    const n = prev.map((x, j) => (j !== i ? x : { ...x, [k]: val }));
    const f = n[i];
    if (k === "campoId") { f.loteId = ""; f.siembraId = ""; }
    if (k === "campoId" || k === "loteId") {
      const s = p.siembras.filter((x) => x.campaniaId === v.campaniaId && x.campoId === f.campoId && (!f.loteId || x.loteId === f.loteId));
      f.siembraId = f.loteId && s.length === 1 ? s[0].valor : "";
      const h = haSugerida(v.campaniaId, f.campoId, f.loteId);
      if (h) f.ha = h;
    }
    const total = n.reduce((a, x) => a + (Number(String(x.ha).replace(",", ".")) || 0), 0);
    setV((pv) => ({ ...pv, hectareas: total ? String(Math.round(total * 100) / 100) : "" }));
    return n;
  });
  const [ins, setIns] = useState<Record<string, string>>(p.inicialInsumos ?? {});
  const e = estado?.errores ?? {};
  // FB-266: solo los campos que tienen siembras (ese cultivo) en la campaña elegida; si la campaña no tiene ninguna, todos
  const camposDe = (campaniaId: string | undefined) => {
    const ids = new Set(p.siembras.filter((x) => x.campaniaId === campaniaId).map((x) => x.campoId));
    return ids.size ? p.campos.filter((c) => ids.has(c.valor)) : p.campos;
  };
  const set = (k: string, val: string) =>
    setV((prev) => {
      const n = { ...prev, [k]: val };
      // FB-367: al elegir el contratista (o el tipo de labor), si el valor por ha está vacío se propone el último que se le cargó
      if ((k === "contratistaId" || k === "tipoLaborId") && n.servicio === "TERCERO" && n.contratistaId && (!prev.precioHa || prev.precioSugerido === prev.precioHa)) {
        const sug = p.preciosContratista?.[`${n.contratistaId}-${n.tipoLaborId}`] ?? p.preciosContratista?.[n.contratistaId];
        if (sug) { n.precioHa = sug.precioHa.replace(".", ","); n.monedaPrecio = sug.moneda; n.precioSugerido = n.precioHa; }
        else if (prev.precioSugerido === prev.precioHa) { n.precioHa = ""; n.precioSugerido = ""; }
      }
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
  const numero = (t: string | undefined) => { const x = (t ?? "").trim(); return Number(x.includes(",") ? x.replace(/\./g, "").replace(",", ".") : x) || 0; };
  /** El dólar divisa venta de la fecha (o el último anterior). */
  const divisaAl = (f: string | undefined) => { if (!f) return null; let r: { fecha: string; valor: number } | null = null; for (const x of p.divisas) { if (x.fecha <= f) r = { fecha: x.fecha, valor: Number(x.valor) }; else break; } return r; };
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
      {p.editarId && <input type="hidden" name="editarId" value={p.editarId} />}
      {p.editarGrupo && <input type="hidden" name="editarGrupo" value={p.editarGrupo} />}
      {estado?.mensaje && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</div>}
      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 text-sm font-semibold text-gray-700">Dónde y qué</legend>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Inp({ k: "fecha", label: "Fecha", tipo: "date", req: true })}
          {/* FB-471: el remito del contratista o del proveedor */}
          {Inp({ k: "remitoTercero", label: "N° de remito de terceros", ayuda: "El remito del contratista o del proveedor (opcional)." })}
          {Sel({ k: "campaniaId", label: "Campaña", lista: p.campanias, req: true })}
          {!repartir && (<>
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
          </>)}
          {Sel({ k: "tipoLaborId", label: "Tipo de labor", lista: p.tipos, req: true, ayuda: "Siembra, pulverización, fertilización, cosecha, labranza…" })}
          {!repartir ? Inp({ k: "hectareas", label: "Hectáreas", req: true, modo: "decimal", ayuda: "Las trabajadas; se proponen las ha sembradas de ese cultivo en el campo (o en el lote elegido)." })
            : <input type="hidden" name="hectareas" value={v.hectareas ?? ""} />}
        </div>
        {/* FB-342: repartir la labor en varios campos / lotes */}
        {!p.editarId && <label className="mt-4 flex items-center gap-2 text-sm font-medium text-gray-700"><input type="checkbox" checked={repartir} onChange={(ev) => setRepartir(ev.target.checked)} className="h-4 w-4 accent-marca-600" disabled={!v.campaniaId} /> Repartir en varios campos / lotes {!v.campaniaId && <span className="text-xs font-normal text-gray-500">(elegí primero la campaña)</span>}</label>}
        {repartir && (
          <div className="mt-3 space-y-2">
            {partes.map((pt, i) => {
              const lotesP = p.lotes.filter((l) => l.campoId === pt.campoId);
              const sP = p.siembras.filter((x) => x.campaniaId === v.campaniaId && x.campoId === pt.campoId && (!pt.loteId || x.loteId === pt.loteId));
              return (
                <div key={i} className="grid gap-2 rounded-md border border-gray-200 p-2 sm:grid-cols-[2fr_1.5fr_1.8fr_1fr_auto]">
                  <select name={`rep_campo_${i}`} value={pt.campoId} onChange={(ev) => cambiarParte(i, "campoId", ev.target.value)} className="input" aria-label="Campo"><option value="">Campo…</option>{camposDe(v.campaniaId).map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
                  <select name={`rep_lote_${i}`} value={pt.loteId} onChange={(ev) => cambiarParte(i, "loteId", ev.target.value)} className="input" disabled={!pt.campoId} aria-label="Lote"><option value="">— Todo el campo —</option>{lotesP.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
                  <select name={`rep_siembra_${i}`} value={pt.siembraId} onChange={(ev) => cambiarParte(i, "siembraId", ev.target.value)} className="input" disabled={!pt.campoId} aria-label="Cultivo"><option value="">— Cultivo de la campaña / sin cultivo —</option>{sP.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select>
                  <input name={`rep_ha_${i}`} value={pt.ha} onChange={(ev) => cambiarParte(i, "ha", ev.target.value)} inputMode="decimal" placeholder="Hectáreas" className="input" aria-label="Hectáreas" />
                  <button type="button" className="btn-secundario" aria-label="Quitar" disabled={partes.length <= 2} onClick={() => setPartes(partes.filter((_, j) => j !== i))}>✕</button>
                  {e[`parte${i}`] && <p className="text-xs text-red-600 sm:col-span-5">{e[`parte${i}`]}</p>}
                </div>
              );
            })}
            <div className="flex flex-wrap items-center gap-3">
              {partes.length < 20 && <button type="button" className="btn-secundario" onClick={() => setPartes([...partes, { campoId: "", loteId: "", siembraId: "", ha: "" }])}>+ Agregar campo / lote</button>}
              <span className="text-sm text-gray-700">Total: <b>{v.hectareas || "0"} ha</b></span>
            </div>
            <p className="text-xs text-gray-500">Queda como una sola labor (se ve y se modifica de una vez); el costo va a cada campo / lote. Los insumos, el costo del servicio, las horas y el combustible cargados abajo son el total: se reparten en proporción a las hectáreas de cada uno (las dosis y el valor por ha se aplican a las ha de cada uno).</p>
          </div>
        )}
      </fieldset>
      {/* FB-272: insumos: cada uno sale del stock o se carga a mano */}
      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 text-sm font-semibold text-gray-700">Insumos</legend>
        <datalist id="articulos-manual">{(p.articulosManual ?? []).map((a) => <option key={a.nombre} value={a.nombre} />)}</datalist>
        <div className="space-y-3">
          {lineas.map((i) => {
            const origen = ins[`origen_${i}`];
            const nStock = lineas.filter((x) => x < i && ins[`origen_${x}`] === "STOCK").length;
            const nMan = lineas.filter((x) => x < i && ins[`origen_${x}`] === "MANUAL").length;
            const quitar = <button type="button" className="btn-secundario" aria-label="Quitar insumo" onClick={() => setLineas(lineas.filter((x) => x !== i))}>✕</button>;
            if (!origen) return (
              <div key={i} className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-gray-300 p-2">
                <span className="text-sm font-medium text-gray-700">¿De dónde sale el insumo?</span>
                <button type="button" className="btn-secundario" onClick={() => setIns({ ...ins, [`origen_${i}`]: "STOCK" })}>Del stock</button>
                <button type="button" className="btn-secundario" onClick={() => setIns({ ...ins, [`origen_${i}`]: "MANUAL" })}>Ingreso manual</button>
                <span className="flex-1" />{quitar}
              </div>
            );
            if (origen === "STOCK") {
              const dep = ins[`dep_${i}`] ?? p.depositos[0]?.valor ?? "";
              const st = p.stock[`${ins[`art_${i}`] ?? ""}-${dep}`];
              const unidad = p.insumos.find((x) => x.valor === ins[`art_${i}`])?.unidad ?? "";
              const cant = numero(ins[`cant_${i}`]);
              return (
                <div key={i} className="grid gap-2 rounded-md border border-gray-200 p-2 sm:grid-cols-[auto_2fr_1.3fr_1fr_auto]">
                  <span className="self-center rounded bg-marca-50 px-2 py-1 text-xs font-medium text-marca-800">Del stock</span>
                  <select name={`ins_art_${i}`} className="input" value={ins[`art_${i}`] ?? ""} onChange={(ev) => setIns({ ...ins, [`art_${i}`]: ev.target.value })}>
                    <option value="">Insumo…</option>
                    {p.insumos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
                  </select>
                  <select name={`ins_dep_${i}`} className="input" value={dep} onChange={(ev) => setIns({ ...ins, [`dep_${i}`]: ev.target.value })}>
                    {p.depositos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
                  </select>
                  <input name={`ins_cant_${i}`} inputMode="decimal" placeholder={`Cantidad aplicada ${unidad}`} className="input" value={ins[`cant_${i}`] ?? ""} onChange={(ev) => setIns({ ...ins, [`cant_${i}`]: ev.target.value })} />
                  {quitar}
                  {/* FB-320: de qué lote sale (obligatorio si hay varios) */}
                  {ins[`art_${i}`] && (p.lotesStock?.[`${ins[`art_${i}`]}-${dep}`]?.some((l) => l.lote) ?? false) && <div className="sm:col-span-5"><SelectorLote key={`${ins[`art_${i}`]}-${dep}`} lotes={p.lotesStock ?? {}} articuloId={ins[`art_${i}`] ?? ""} depositoId={dep} name={`ins_lote_${i}`} valor={ins[`lote_${i}`]} /></div>}
                  {ins[`art_${i}`] && <p className="text-xs text-gray-500 sm:col-span-5">{st ? <>Hay {Number(st.cantidad).toLocaleString("es-AR")} {unidad} en ese depósito · valorizado a $ {Number(st.costo).toLocaleString("es-AR", { maximumFractionDigits: 2 })} por {unidad || "unidad"}{cant ? <> · total $ {(cant * Number(st.costo)).toLocaleString("es-AR", { maximumFractionDigits: 0 })}</> : null}</> : "No hay stock de ese insumo en ese depósito."}</p>}
                  {e[`insumo${nStock}`] && <p className="text-xs text-red-600 sm:col-span-5">{e[`insumo${nStock}`]}</p>}
                </div>
              );
            }
            const mon = ins[`mon_${i}`] ?? "USD";
            const fc = ins[`fecha_${i}`] ?? v.fecha ?? "";
            const dol = divisaAl(fc);
            const cant = numero(ins[`mcant_${i}`]), val = numero(ins[`val_${i}`]);
            const total = cant && val ? cant * val : 0;
            return (
              <div key={i} className="grid gap-2 rounded-md border border-gray-200 p-2 sm:grid-cols-2 lg:grid-cols-[auto_2fr_1.4fr_0.8fr_0.8fr]">
                <span className="self-center rounded bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">Manual</span>
                {/* FB-328: se elige un artículo ya creado (trae grupo, unidad y valor) o se escribe uno nuevo */}
                <div>
                  <input name={`man_desc_${i}`} list="articulos-manual" placeholder="Insumo: elegí uno cargado o escribí uno nuevo" className="input" autoComplete="off" value={ins[`desc_${i}`] ?? ""}
                    onChange={(ev) => {
                      const t = ev.target.value, a = (p.articulosManual ?? []).find((x) => x.nombre.toLowerCase() === t.trim().toLowerCase());
                      setIns({ ...ins, [`desc_${i}`]: t, ...(a ? { [`cat_${i}`]: a.categoria, [`uni_${i}`]: a.unidad, ...(a.precio ? { [`val_${i}`]: a.precio.replace(".", ","), [`mon_${i}`]: a.moneda } : {}) } : {}) });
                    }} />
                  {(() => {
                    const t = (ins[`desc_${i}`] ?? "").trim();
                    if (!t) return null;
                    const a = (p.articulosManual ?? []).find((x) => x.nombre.toLowerCase() === t.toLowerCase());
                    return a ? <span className="text-xs text-gray-500">Artículo cargado{a.precio ? ` · valor de lista ${a.moneda === "USD" ? "US$" : "$"} ${Number(a.precio).toLocaleString("es-AR", { maximumFractionDigits: 2 })}` : " · sin valor de lista"}</span>
                      : <label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" name={`man_nuevo_${i}`} defaultChecked={!p.editarId} /> Nuevo: guardarlo como artículo (insumos)</label>;
                  })()}
                </div>
                <select name={`man_cat_${i}`} className="input" value={ins[`cat_${i}`] ?? "HERBICIDA"} onChange={(ev) => setIns({ ...ins, [`cat_${i}`]: ev.target.value })}>
                  <option value="SEMILLA">Semilla</option><option value="FERTILIZANTE">Fertilizante</option><option value="HERBICIDA">Herbicida / fitosanitario</option><option value="OTRO">Otro</option>
                </select>
                <input name={`man_cant_${i}`} inputMode="decimal" placeholder="Cantidad" className="input" value={ins[`mcant_${i}`] ?? ""} onChange={(ev) => setIns({ ...ins, [`mcant_${i}`]: ev.target.value })} />
                <input name={`man_uni_${i}`} placeholder="Unidad (l, kg…)" className="input" value={ins[`uni_${i}`] ?? ""} onChange={(ev) => setIns({ ...ins, [`uni_${i}`]: ev.target.value })} />
                <span className="hidden lg:block" />
                <input name={`man_val_${i}`} inputMode="decimal" placeholder="Valor por unidad" className="input" value={ins[`val_${i}`] ?? ""} onChange={(ev) => setIns({ ...ins, [`val_${i}`]: ev.target.value })} />
                <select name={`man_mon_${i}`} className="input" value={mon} onChange={(ev) => setIns({ ...ins, [`mon_${i}`]: ev.target.value })}><option value="USD">US$</option><option value="ARS">$</option></select>
                <label className="flex items-center gap-2 text-xs text-gray-600 lg:col-span-2">Fecha de compra
                  <input name={`man_fecha_${i}`} type="date" className="input" value={fc} onChange={(ev) => setIns({ ...ins, [`fecha_${i}`]: ev.target.value })} />
                </label>
                <div className="flex items-center justify-between gap-2 sm:col-span-2 lg:col-span-5">
                  <p className="text-xs text-gray-500">{total ? `${cant.toLocaleString("es-AR")} × ${mon === "USD" ? "US$" : "$"} ${val.toLocaleString("es-AR")} = ${mon === "USD" ? "US$" : "$"} ${total.toLocaleString("es-AR", { maximumFractionDigits: 2 })}` : "Total = cantidad × valor por unidad"}{dol ? ` · dólar divisa $ ${dol.valor.toLocaleString("es-AR")} (${dol.fecha.split("-").reverse().join("/")})${total ? ` → ${mon === "USD" ? `$ ${(total * dol.valor).toLocaleString("es-AR", { maximumFractionDigits: 0 })}` : `US$ ${(total / dol.valor).toLocaleString("es-AR", { maximumFractionDigits: 2 })}`}` : ""}` : " · sin dólar divisa cargado a esa fecha"}</p>
                  {quitar}
                </div>
                {e[`manual${nMan}`] && <p className="text-xs text-red-600 sm:col-span-2 lg:col-span-5">{e[`manual${nMan}`]}</p>}
              </div>
            );
          })}
        </div>
        {lineas.length < 20 && <button type="button" className="btn-secundario mt-2" onClick={() => setLineas([...lineas, Math.max(-1, ...lineas) + 1])}>+ Agregar insumo</button>}
        <p className="mt-2 text-xs text-gray-500">Del stock: se descuenta del depósito al valor al que está valorizado. Manual: no toca el stock; el total en pesos o dólares sale del dólar divisa de la fecha de compra.</p>
      </fieldset>

      {/* FB-272: servicio propio (costo pendiente) o de tercero (valor por ha, moneda y cotización del día) */}
      <fieldset className="tarjeta p-4 md:p-5">
        <legend className="px-1 text-sm font-semibold text-gray-700">Servicio</legend>
        <input type="hidden" name="servicio" value={v.servicio ?? ""} />
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-gray-700">¿Quién hizo la labor?</span>
          {([["PROPIO", "Propio"], ["TERCERO", "Tercero (contratista)"]] as const).map(([k, n]) => (
            <button key={k} type="button" onClick={() => set("servicio", k)} className={v.servicio === k ? "btn-primario" : "btn-secundario"}>{n}</button>
          ))}
        </div>
        {v.servicio === "PROPIO" && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Sel({ k: "equipoId", label: "Equipo propio", lista: p.equipos, ayuda: "Tractor, pulverizadora, sembradora…" })}
            {Inp({ k: "operador", label: "Operador" })}
            {Inp({ k: "horas", label: "Horas", modo: "decimal" })}
            {Inp({ k: "combustibleLitros", label: "Combustible (litros)", modo: "decimal" })}
            <p className="text-xs text-amber-700 sm:col-span-2 lg:col-span-4">El costo del servicio propio queda pendiente: se va a calcular cuando esté armado el costo de la maquinaria propia.</p>
          </div>
        )}
        {v.servicio === "TERCERO" && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Sel({ k: "contratistaId", label: "Contratista", lista: p.contratistas, req: true })}
            <div>
              <label className="etiqueta">Valor por ha</label>
              <div className="flex gap-2">
                <input name="precioHa" inputMode="decimal" value={v.precioHa ?? ""} onChange={(ev) => set("precioHa", ev.target.value)} className={`input ${e.precioHa ? "!border-red-400" : ""}`} placeholder="ej. 25" />
                <select name="monedaPrecio" value={v.monedaPrecio ?? "USD"} onChange={(ev) => set("monedaPrecio", ev.target.value)} className="input w-24"><option value="USD">US$</option><option value="ARS">$</option></select>
              </div>
              {e.precioHa ? <p className="mt-1 text-xs text-red-600">{e.precioHa}</p>
                : v.precioSugerido && v.precioSugerido === v.precioHa ? (() => { const sug = p.preciosContratista?.[`${v.contratistaId}-${v.tipoLaborId}`] ?? p.preciosContratista?.[v.contratistaId ?? ""]; return sug ? <p className="mt-1 text-xs text-gray-500">Sugerido: el último que se le cargó a este contratista ({sug.fecha.split("-").reverse().join("/")}). Se puede cambiar.</p> : null; })()
                : !v.precioHa ? <p className="mt-1 text-xs text-gray-500">Si todavía no lo tenés, dejalo vacío y cargalo después con «Modificar».</p> : null}
            </div>
            <div>
              <label className="etiqueta">Cotización (dólar divisa venta)</label>
              <input name="cotizacion" inputMode="decimal" value={v.cotizacion ?? divisaAl(v.fecha)?.valor.toString() ?? ""} onChange={(ev) => set("cotizacion", ev.target.value)} className={`input ${e.cotizacion ? "!border-red-400" : ""}`} />
              {e.cotizacion ? <p className="mt-1 text-xs text-red-600">{e.cotizacion}</p> : <p className="mt-1 text-xs text-gray-500">{divisaAl(v.fecha) ? `La del ${divisaAl(v.fecha)!.fecha.split("-").reverse().join("/")} (día de la labor o el anterior). Se puede cambiar.` : "No hay dólar divisa cargado a esa fecha: cargala a mano."}</p>}
            </div>
            <div className="self-end text-sm">
              {(() => { const pr = numero(v.precioHa), h = numero(v.hectareas), c = numero(v.cotizacion ?? divisaAl(v.fecha)?.valor.toString()); if (!pr || !h) return null; const t = pr * h; const usd = (v.monedaPrecio ?? "USD") === "USD"; return <p className="font-medium">{h.toLocaleString("es-AR")} ha × {usd ? "US$" : "$"} {pr.toLocaleString("es-AR")} = {usd ? "US$" : "$"} {t.toLocaleString("es-AR", { maximumFractionDigits: 2 })}{c ? <span className="block text-xs font-normal text-gray-600">{usd ? `$ ${(t * c).toLocaleString("es-AR", { maximumFractionDigits: 0 })}` : `US$ ${(t / c).toLocaleString("es-AR", { maximumFractionDigits: 2 })}`}</span> : null}</p>; })()}
            </div>
          </div>
        )}
        {!v.servicio && <p className="text-xs text-gray-500">Elegí si la hizo la empresa o un contratista.</p>}
        {!v.servicio && v.costoServicio && <input type="hidden" name="costoServicio" value={v.costoServicio} />}
      </fieldset>
      <div>
        <label className="etiqueta">Observaciones</label>
        <textarea name="observaciones" rows={2} value={v.observaciones ?? ""} onChange={(ev) => set("observaciones", ev.target.value)} className="input" />
      </div>
      <div className="barra-guardar">
        <button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : p.editarId ? "Guardar cambios" : "Guardar labor"}</button>
        <Link href={p.editarId ? `/labores/${p.editarId}` : "/labores"} className="btn-secundario">Cancelar</Link>
      </div>
    </form>
  );
}
