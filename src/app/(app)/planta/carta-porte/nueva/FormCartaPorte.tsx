"use client";
// FB-465: formulario de la carta de porte automotor, en los pasos de la página de ARCA: origen e intervinientes, carga,
// destino y transporte. Las plantas, localidades y granos se traen de ARCA en el momento.
import { useActionState, useCallback, useEffect, useRef, useState, useTransition } from "react";
import { emitirCartaPorteAccion, revisarCartaPorteAccion, type EstadoEmision, type EstadoRevisionCpe } from "../acciones";
import type { PrefillCpe } from "@/lib/arca/prefillCpe";
import "./FormCartaPorte.css";

type Item = { codigo: number; descripcion: string };
type Planta = { nroPlanta: number; codProvincia: number; codLocalidad: number; ubicacion: string | null };
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const kg = (n: number) => `${n.toLocaleString("es-AR")} kg`;
const ent = (t: string) => Number(t.replace(/\./g, "")) || 0;

function useArca(rep: string, amb: string) {
  return useCallback(async <T,>(consulta: string, params: Record<string, string> = {}): Promise<T> => {
    const r = await fetch(`/api/arca/cpe/${consulta}?${new URLSearchParams({ rep, amb, ...params })}`);
    const j = await r.json();
    if (!r.ok) throw new Error(j.error ?? "ARCA no respondió");
    return j as T;
  }, [rep, amb]);
}

export function FormCartaPorte({ p, intervinientes }: { p: PrefillCpe; intervinientes: { clave: string; nombre: string }[] }) {
  const [estado, emitir, emitiendo] = useActionState<EstadoEmision, FormData>(emitirCartaPorteAccion, undefined);
  // FB-470: revisar sin emitir
  const [revision, revisar, revisando] = useActionState<EstadoRevisionCpe, FormData>(revisarCartaPorteAccion, undefined);
  const [, empezar] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const [razon, setRazon] = useState(p.razonSocialId);
  const rep = p.razones.find((r) => String(r.id) === razon)?.cuit ?? "";
  const prueba = p.ambiente === "homologacion";
  const arca = useArca(rep, p.ambiente);
  const [error, setError] = useState("");
  const [provincias, setProvincias] = useState<Item[]>([]);
  const [granos, setGranos] = useState<Item[]>([]), [sinGranos, setSinGranos] = useState(false);
  const [locs, setLocs] = useState<Record<number, Item[]>>({});
  const nombreLoc = (prov: number, loc: number) => locs[prov]?.find((l) => l.codigo === loc)?.descripcion ?? `localidad ${loc}`;
  const nombreProv = (prov: number) => provincias.find((x) => x.codigo === prov)?.descripcion ?? `provincia ${prov}`;
  const cargarLocs = useCallback(async (prov: number) => {
    if (!prov || locs[prov]) return;
    try { const l = await arca<Item[]>("localidades", { provincia: String(prov) }); setLocs((x) => ({ ...x, [prov]: l })); } catch { /* el nombre queda como código */ }
  }, [arca, locs]);

  // Origen
  const [origenTipo, setOrigenTipo] = useState<"PLANTA" | "CAMPO">(p.origenTipo);
  const [plantasOrigen, setPlantasOrigen] = useState<Planta[] | null>(null);
  const [plantaOrigen, setPlantaOrigen] = useState("");
  const [oProv, setOProv] = useState(""), [oLoc, setOLoc] = useState("");
  const [locsProductor, setLocsProductor] = useState<Item[] | null>(null);
  const [retiro, setRetiro] = useState(false);
  // Carga
  const [codGrano, setCodGrano] = useState(""), [bruto, setBruto] = useState(""), [tara, setTara] = useState("");
  // Destino
  const [destinoCuit, setDestinoCuit] = useState(p.destinoCuit), [destinatario, setDestinatario] = useState(p.destinatarioCuit);
  const [destinoCampo, setDestinoCampo] = useState(p.destinoCampo);
  const [plantasDestino, setPlantasDestino] = useState<Planta[] | null>(null);
  const [plantaDestino, setPlantaDestino] = useState("");
  const [dProv, setDProv] = useState(""), [dLoc, setDLoc] = useState("");
  const [locsDestinoCampo, setLocsDestinoCampo] = useState<Item[] | null>(null);

  useEffect(() => {
    if (!rep) return;
    setError("");
    arca<Item[]>("provincias").then(setProvincias).catch((e) => setError(e.message));
    arca<Item[]>("granos").then((g) => { setGranos(g); if (!p.producto) return; const m = g.find((x) => norm(x.descripcion) === norm(p.producto)) ?? g.find((x) => norm(x.descripcion).includes(norm(p.producto))); if (m) setCodGrano(String(m.codigo)); }).catch((e) => { setError(e.message); setGranos([]); setSinGranos(true); });
  }, [rep, arca, p.producto]);

  useEffect(() => {
    if (!rep) return;
    setPlantasOrigen(null); setLocsProductor(null);
    if (origenTipo === "PLANTA") arca<Planta[]>("plantas", { cuit: rep }).then((pl) => { setPlantasOrigen(pl); if (pl.length === 1) elegirPlantaOrigen(pl[0]); }).catch((e) => { setError(e.message); setPlantasOrigen([]); });
    else arca<Item[]>("localidades-productor", { cuit: rep }).then(setLocsProductor).catch((e) => { setError(e.message); setLocsProductor([]); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rep, origenTipo]);

  function elegirPlantaOrigen(pl: Planta | undefined) {
    setPlantaOrigen(pl ? String(pl.nroPlanta) : ""); setOProv(pl ? String(pl.codProvincia) : ""); setOLoc(pl ? String(pl.codLocalidad) : "");
    if (pl) cargarLocs(pl.codProvincia);
  }
  function elegirPlantaDestino(pl: Planta | undefined) {
    setPlantaDestino(pl ? String(pl.nroPlanta) : ""); setDProv(pl ? String(pl.codProvincia) : ""); setDLoc(pl ? String(pl.codLocalidad) : "");
    if (pl) cargarLocs(pl.codProvincia);
  }
  async function buscarDestino() {
    setPlantasDestino(null); setLocsDestinoCampo(null); setError("");
    try {
      if (destinoCampo) setLocsDestinoCampo(await arca<Item[]>("localidades-productor", { cuit: destinoCuit }));
      else { const pl = await arca<Planta[]>("plantas", { cuit: destinoCuit }); setPlantasDestino(pl); if (pl.length === 1) elegirPlantaDestino(pl[0]); }
    } catch (e) { setError((e as Error).message); if (destinoCampo) setLocsDestinoCampo([]); else setPlantasDestino([]); }
  }
  useEffect(() => { if (rep && destinoCuit.replace(/\D/g, "").length === 11) buscarDestino(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [rep, destinoCampo]);

  const neto = ent(bruto) - ent(tara);
  // FB-466: si ARCA no trae plantas (o no responde) se carga a mano el número, la provincia y la localidad
  const elegirProv = (set: (v: string) => void, setLoc: (v: string) => void) => (v: string) => { set(v); setLoc(""); cargarLocs(Number(v)); };
  const plantaManual = (nro: string, setNro: (v: string) => void, prov: string, setProv: (v: string) => void, loc: string, setLoc: (v: string) => void) => (<>
    <label className="carta-porte__campo"><span className="etiqueta">N° de planta (ARCA no trajo la lista: cargala a mano)</span><input value={nro} onChange={(e) => setNro(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="input carta-porte__numero" required /></label>
    <label className="carta-porte__campo"><span className="etiqueta">Provincia</span>
      <select value={prov} onChange={(e) => elegirProv(setProv, setLoc)(e.target.value)} className="input" required><option value="">Elegí</option>{provincias.map((x) => <option key={x.codigo} value={x.codigo}>{x.descripcion}</option>)}</select></label>
    <label className="carta-porte__campo"><span className="etiqueta">Localidad</span>
      <select value={loc} onChange={(e) => setLoc(e.target.value)} className="input" required><option value="">{prov && !locs[Number(prov)] ? "Buscando en ARCA…" : "Elegí"}</option>{(locs[Number(prov)] ?? []).map((l) => <option key={l.codigo} value={l.codigo}>{l.descripcion}</option>)}</select></label>
  </>);
  const etiquetaPlanta = (pl: Planta) => `Planta ${pl.nroPlanta} · ${nombreLoc(pl.codProvincia, pl.codLocalidad)} (${nombreProv(pl.codProvincia)})`;

  return (
    <form ref={formRef} action={emitir} className="carta-porte" onSubmit={(e) => { if (!window.confirm(prueba ? "Se emite una carta de porte DE PRUEBA en el ambiente de pruebas de ARCA (sin validez). ¿Emitir?" : "Se emite la carta de porte en ARCA. Después solo se puede anular. ¿Emitir?")) e.preventDefault(); }}>
      <input type="hidden" name="volver" value={p.volver} />
      <input type="hidden" name="ambiente" value={p.ambiente} />
      {p.egresoId && <input type="hidden" name="egresoId" value={p.egresoId} />}
      {p.ingresoId && <input type="hidden" name="ingresoId" value={p.ingresoId} />}
      <input type="hidden" name="origenTipo" value={origenTipo} />
      <input type="hidden" name="origenProvincia" value={oProv} /><input type="hidden" name="origenLocalidad" value={oLoc} /><input type="hidden" name="origenPlanta" value={origenTipo === "PLANTA" ? plantaOrigen : ""} />
      <input type="hidden" name="destinoProvincia" value={dProv} /><input type="hidden" name="destinoLocalidad" value={dLoc} /><input type="hidden" name="destinoPlanta" value={destinoCampo ? "" : plantaDestino} />
      {(error || estado?.error) && <p className="carta-porte__error">{estado?.error ?? error}</p>}

      <section className="carta-porte__paso">
        <h2 className="carta-porte__titulo">1. Origen e intervinientes</h2>
        <div className="carta-porte__grilla">
          <label className="carta-porte__campo"><span className="etiqueta">Emite (titular de la carta de porte)</span>
            <select name="razonSocialId" value={razon} onChange={(e) => setRazon(e.target.value)} className="input">{p.razones.map((r) => <option key={r.id} value={r.id}>{r.nombre} · {r.cuit}</option>)}</select></label>
          <fieldset className="carta-porte__campo"><span className="etiqueta">Sale desde</span>
            <span className="carta-porte__opciones">
              <label><input type="radio" checked={origenTipo === "PLANTA"} onChange={() => setOrigenTipo("PLANTA")} /> Una planta (Libro de Stock)</label>
              <label><input type="radio" checked={origenTipo === "CAMPO"} onChange={() => setOrigenTipo("CAMPO")} /> El campo, como productor (SISA)</label>
            </span></fieldset>
          {origenTipo === "PLANTA" && plantasOrigen?.length !== 0 ? (
            <label className="carta-porte__campo carta-porte__campo--ancho"><span className="etiqueta">Planta de origen</span>
              <select value={plantaOrigen} onChange={(e) => elegirPlantaOrigen(plantasOrigen?.find((x) => String(x.nroPlanta) === e.target.value))} className="input" required>
                <option value="">{plantasOrigen === null ? "Buscando en ARCA…" : plantasOrigen.length ? "Elegí la planta" : (error ? "No se pudieron traer de ARCA" : "ARCA no tiene plantas de este CUIT")}</option>
                {plantasOrigen?.map((pl) => <option key={pl.nroPlanta} value={pl.nroPlanta}>{etiquetaPlanta(pl)}</option>)}
              </select></label>
          ) : null}
          {origenTipo === "PLANTA" && plantasOrigen?.length === 0 && plantaManual(plantaOrigen, setPlantaOrigen, oProv, setOProv, oLoc, setOLoc)}
          {origenTipo === "CAMPO" && (<>
            <label className="carta-porte__campo"><span className="etiqueta">Provincia</span>
              <select value={oProv} onChange={(e) => setOProv(e.target.value)} className="input" required><option value="">Elegí</option>{provincias.map((x) => <option key={x.codigo} value={x.codigo}>{x.descripcion}</option>)}</select></label>
            <label className="carta-porte__campo"><span className="etiqueta">Localidad del campo (SISA)</span>
              <select value={oLoc} onChange={(e) => setOLoc(e.target.value)} className="input" required>
                <option value="">{locsProductor === null ? "Buscando en ARCA…" : locsProductor.length ? "Elegí" : "Sin localidades en SISA"}</option>
                {locsProductor?.map((l) => <option key={l.codigo} value={l.codigo}>{l.descripcion}</option>)}
              </select></label>
          </>)}
          <label className="carta-porte__check"><input type="checkbox" name="retiroProductor" value="1" checked={retiro} onChange={(e) => setRetiro(e.target.checked)} /> Corresponde a un retiro del productor</label>
          {retiro && <label className="carta-porte__campo"><span className="etiqueta">CUIT remitente comercial productor</span><input name="cuitRemitenteComercialProductor" inputMode="numeric" className="input" required /></label>}
        </div>
        <details className="carta-porte__mas"><summary>Intervinientes (remitente comercial, corredor, entregador…)</summary>
          <div className="carta-porte__grilla">
            {intervinientes.map((i) => <label key={i.clave} className="carta-porte__campo"><span className="etiqueta">CUIT {i.nombre.toLowerCase()}</span><input name={`itv__${i.clave}`} defaultValue={p.intervinientes[i.clave] ?? ""} inputMode="numeric" className="input" /></label>)}
          </div>
        </details>
      </section>

      <section className="carta-porte__paso">
        <h2 className="carta-porte__titulo">2. Carga</h2>
        <div className="carta-porte__grilla">
          <label className="carta-porte__campo"><span className="etiqueta">Grano</span>
            <select name="codGrano" value={codGrano} onChange={(e) => setCodGrano(e.target.value)} className="input" required><option value="">{granos.length ? "Elegí" : sinGranos ? "ARCA no respondió" : "Buscando en ARCA…"}</option>{granos.map((x) => <option key={x.codigo} value={x.codigo}>{x.descripcion}</option>)}</select></label>
          <label className="carta-porte__campo"><span className="etiqueta">Cosecha (ej. 2526)</span><input name="cosecha" defaultValue={p.cosecha} inputMode="numeric" maxLength={4} className="input" required /></label>
          <label className="carta-porte__campo"><span className="etiqueta">Peso bruto (kg)</span><input name="pesoBruto" value={bruto} onChange={(e) => setBruto(e.target.value)} inputMode="numeric" className="input carta-porte__numero" required /></label>
          <label className="carta-porte__campo"><span className="etiqueta">Tara (kg)</span><input name="pesoTara" value={tara} onChange={(e) => setTara(e.target.value)} inputMode="numeric" className="input carta-porte__numero" required /></label>
        </div>
        <p className="carta-porte__ayuda">Neto: <b>{neto > 0 ? kg(neto) : "—"}</b>{p.kgNetos ? ` · en el ${p.titulo.toLowerCase()}: ${kg(p.kgNetos)}` : ""}{neto > 0 && p.kgNetos && Math.abs(neto - p.kgNetos) > 0 ? " (no coincide)" : ""}</p>
      </section>

      <section className="carta-porte__paso">
        <h2 className="carta-porte__titulo">3. Destino</h2>
        <div className="carta-porte__grilla">
          <label className="carta-porte__campo"><span className="etiqueta">CUIT destino</span>
            <span className="carta-porte__fila"><input name="destinoCuit" value={destinoCuit} onChange={(e) => setDestinoCuit(e.target.value)} onBlur={() => destinoCuit.replace(/\D/g, "").length === 11 && buscarDestino()} inputMode="numeric" className="input" required />
              <button type="button" className="btn-secundario" onClick={buscarDestino}>Buscar</button></span></label>
          <label className="carta-porte__check"><input type="checkbox" name="destinoCampo" value="1" checked={destinoCampo} onChange={(e) => setDestinoCampo(e.target.checked)} /> El destino es un campo</label>
          {!destinoCampo && plantasDestino?.length !== 0 ? (
            <label className="carta-porte__campo carta-porte__campo--ancho"><span className="etiqueta">Planta de destino</span>
              <select value={plantaDestino} onChange={(e) => elegirPlantaDestino(plantasDestino?.find((x) => String(x.nroPlanta) === e.target.value))} className="input" required>
                <option value="">{plantasDestino === null ? "Escribí el CUIT y tocá «Buscar»" : plantasDestino.length ? "Elegí la planta" : error ? "No se pudieron traer de ARCA" : "ARCA no tiene plantas de este CUIT"}</option>
                {plantasDestino?.map((pl) => <option key={pl.nroPlanta} value={pl.nroPlanta}>{etiquetaPlanta(pl)}</option>)}
              </select></label>
          ) : null}
          {!destinoCampo && plantasDestino?.length === 0 && plantaManual(plantaDestino, setPlantaDestino, dProv, setDProv, dLoc, setDLoc)}
          {destinoCampo && (<>
            <label className="carta-porte__campo"><span className="etiqueta">Provincia</span>
              <select value={dProv} onChange={(e) => setDProv(e.target.value)} className="input" required><option value="">Elegí</option>{provincias.map((x) => <option key={x.codigo} value={x.codigo}>{x.descripcion}</option>)}</select></label>
            <label className="carta-porte__campo"><span className="etiqueta">Localidad del campo (SISA)</span>
              <select value={dLoc} onChange={(e) => setDLoc(e.target.value)} className="input" required>
                <option value="">{locsDestinoCampo === null ? "Tocá «Buscar»" : locsDestinoCampo.length ? "Elegí" : "Sin localidades en SISA"}</option>
                {locsDestinoCampo?.map((l) => <option key={l.codigo} value={l.codigo}>{l.descripcion}</option>)}
              </select></label>
          </>)}
          <label className="carta-porte__campo"><span className="etiqueta">CUIT destinatario</span><input name="destinatarioCuit" value={destinatario} onChange={(e) => setDestinatario(e.target.value)} inputMode="numeric" className="input" required /></label>
        </div>
      </section>

      <section className="carta-porte__paso">
        <h2 className="carta-porte__titulo">4. Transporte</h2>
        <div className="carta-porte__grilla">
          <label className="carta-porte__campo"><span className="etiqueta">CUIT transportista</span><input name="cuitTransportista" defaultValue={p.cuitTransportista} inputMode="numeric" className="input" required /></label>
          <label className="carta-porte__campo"><span className="etiqueta">CUIT chofer</span><input name="cuitChofer" defaultValue={p.cuitChofer} inputMode="numeric" className="input" required /></label>
          {[0, 1, 2].map((i) => <label key={i} className="carta-porte__campo"><span className="etiqueta">{i === 0 ? "Patente camión" : i === 1 ? "Patente acoplado" : "Otra patente"}</span><input name={`dominio${i + 1}`} defaultValue={p.dominios[i] ?? ""} className="input carta-porte__patente" maxLength={9} required={i === 0} /></label>)}
          <label className="carta-porte__campo"><span className="etiqueta">Fecha y hora de partida</span><input type="datetime-local" name="fechaPartida" defaultValue={p.fechaPartida} className="input" required /></label>
          <label className="carta-porte__campo"><span className="etiqueta">Km a recorrer</span><input name="km" defaultValue={p.km} inputMode="numeric" className="input carta-porte__numero" required /></label>
          <label className="carta-porte__campo"><span className="etiqueta">Turno / cupo (si la planta lo pide)</span><input name="turno" className="input" /></label>
          <label className="carta-porte__campo"><span className="etiqueta">Tarifa $ por t (opcional)</span><input name="tarifa" inputMode="decimal" className="input carta-porte__numero" /></label>
          <label className="carta-porte__campo"><span className="etiqueta">CUIT pagador del flete</span><input name="cuitPagadorFlete" defaultValue={p.cuitPagadorFlete} inputMode="numeric" className="input" required /></label>
          <label className="carta-porte__campo"><span className="etiqueta">CUIT intermediario del flete (opcional)</span><input name="cuitIntermediarioFlete" inputMode="numeric" className="input" /></label>
        </div>
        <label className="carta-porte__check carta-porte__declaracion"><input type="checkbox" name="noFumigada" value="1" defaultChecked /> Declaro bajo juramento que la carga <b>no</b> fue tratada con ningún plaguicida fumigante durante su carga ni en tránsito.</label>
        <label className="carta-porte__campo"><span className="etiqueta">Observaciones (opcional)</span><input name="observaciones" defaultValue={p.observaciones} className="input" /></label>
      </section>

      {revision?.error && <p className="carta-porte__error">{revision.error}</p>}
      {revision?.resumen && <div className="carta-porte__revision"><b>Así se mandaría a ARCA (todavía no se emitió nada):</b><ul>{revision.resumen.map((l, i) => <li key={i}>{l}</li>)}</ul></div>}
      <div className="carta-porte__acciones">
        <button type="button" className="btn-secundario" disabled={revisando || emitiendo} onClick={() => { if (formRef.current) { const fd = new FormData(formRef.current); empezar(() => revisar(fd)); } }}>{revisando ? "Revisando…" : "Revisar sin emitir"}</button>
        <button className="btn-primario" disabled={emitiendo}>{emitiendo ? "Emitiendo en ARCA…" : prueba ? "Emitir carta de porte DE PRUEBA" : "Emitir carta de porte en ARCA"}</button>
        <a href={p.volver} className="btn-secundario">Cancelar</a>
      </div>
    </form>
  );
}
