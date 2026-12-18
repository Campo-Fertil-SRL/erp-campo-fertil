"use client";
// FB-360: adelantos de sueldo de varios empleados a la vez: fecha, mes, caja y concepto una sola vez; un importe por empleado.
import { useMemo, useState } from "react";

type Emp = { id: number; nombre: string; legajo: string; empresaId: number; empresa: string; recibos: { periodo: string; neto: number; plus: number }[] }; // recibos: del más nuevo al más viejo
const num = (s: string) => { const t = s.trim().replace(/\./g, "").replace(",", "."); const n = Number(t); return t && Number.isFinite(n) ? n : 0; };
const pesos = (n: number) => n.toLocaleString("es-AR", { style: "currency", currency: "ARS" });

export function FormAdelantos({ accion, empleados, cuentas, hoy }: { accion: (f: FormData) => void; empleados: Emp[]; cuentas: { valor: string; etiqueta: string }[]; hoy: string }) {
  const empresas = useMemo(() => [...new Map(empleados.map((e) => [e.empresaId, e.empresa])).entries()], [empleados]);
  const [empresa, setEmpresa] = useState(String(empresas[0]?.[0] ?? ""));
  const [imp, setImp] = useState<Record<number, string>>({});
  const [todos, setTodos] = useState("");
  const [buscar, setBuscar] = useState("");
  const [periodo, setPeriodo] = useState(hoy.slice(0, 7));
  const [pct, setPct] = useState("");
  const [avisoPct, setAvisoPct] = useState("");
  // FB-419: sobre qué va el adelanto; el % y la columna de referencia salen de eso (recibo, Plus o el total del mes)
  const [sobre, setSobre] = useState<"AMBOS" | "RECIBO" | "PLUS">("AMBOS");
  const baseDe = (r: { neto: number; plus: number }) => (sobre === "RECIBO" ? r.neto : sobre === "PLUS" ? r.plus : r.neto + r.plus);
  const nombreBase = sobre === "RECIBO" ? "del neto del recibo" : sobre === "PLUS" ? "del Plus" : "del total del mes (recibo + Plus)";
  // Recibo del mes elegido; si todavía no está importado, el último anterior
  const reciboDe = (e: Emp) => e.recibos.find((r) => r.periodo <= periodo);
  const visibles = empleados.filter((e) => (!empresa || String(e.empresaId) === empresa) && (!buscar.trim() || `${e.nombre} ${e.legajo}`.toLowerCase().includes(buscar.trim().toLowerCase())));
  const cargados = empleados.filter((e) => num(imp[e.id] ?? "") > 0);
  const total = cargados.reduce((s, e) => s + num(imp[e.id] ?? ""), 0);
  return (
    <form action={accion} className="tarjeta mb-5 p-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="block"><span className="etiqueta">Fecha</span><input type="date" name="fecha" defaultValue={hoy} required className="input" /></label>
        <label className="block"><span className="etiqueta">Se descuenta del sueldo de</span><input type="month" name="periodo" value={periodo} onChange={(e) => setPeriodo(e.target.value)} required className="input" /></label>
        <label className="block"><span className="etiqueta">Desde (caja o banco)</span><select name="cuentaId" className="input" defaultValue="" title="Opcional: sin caja, no se registra en tesorería"><option value="">Sin caja (no va a tesorería)</option>{cuentas.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Se descuenta del</span><select name="sobre" className="input" value={sobre} onChange={(e) => setSobre(e.target.value as typeof sobre)}><option value="AMBOS">Total del mes (recibo + Plus)</option><option value="RECIBO">Recibo</option><option value="PLUS">Plus</option></select></label>
        <label className="block"><span className="etiqueta">Concepto (opcional)</span><input name="concepto" className="input" placeholder="Ej. vale" /></label>
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-2 text-sm">
        <label className="block"><span className="etiqueta">Empresa</span><select value={empresa} onChange={(e) => setEmpresa(e.target.value)} className="input"><option value="">Todas</option>{empresas.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Buscar</span><input value={buscar} onChange={(e) => setBuscar(e.target.value)} className="input" placeholder="Nombre o legajo" /></label>
        <label className="block"><span className="etiqueta">Mismo importe a todos los de la lista</span><input value={todos} onChange={(e) => setTodos(e.target.value)} inputMode="decimal" className="input w-40" /></label>
        <button type="button" className="btn-secundario" onClick={() => setImp((p) => ({ ...p, ...Object.fromEntries(visibles.map((e) => [e.id, todos])) }))}>Aplicar</button>
        <label className="block"><span className="etiqueta">o un % {nombreBase}</span><input value={pct} onChange={(e) => setPct(e.target.value)} inputMode="decimal" className="input w-28" placeholder="Ej. 30" /></label>
        <button type="button" className="btn-secundario" onClick={() => {
          const p = num(pct);
          if (p <= 0) return setAvisoPct("Poné el %");
          const sin = visibles.filter((e) => !reciboDe(e)).map((e) => e.nombre);
          setImp((prev) => ({ ...prev, ...Object.fromEntries(visibles.filter((e) => reciboDe(e)).map((e) => [e.id, String(Math.round((baseDe(reciboDe(e)!) * p) / 100))])) }));
          setAvisoPct(sin.length ? `Sin recibo importado (no se completaron): ${sin.join(", ")}` : "");
        }}>Aplicar %</button>
        <button type="button" className="btn-secundario" onClick={() => setImp((p) => ({ ...p, ...Object.fromEntries(visibles.map((e) => [e.id, ""])) }))}>Borrar importes</button>
      </div>
      {avisoPct && <p className="mt-2 text-sm text-red-700">{avisoPct}</p>}
      <div className="mt-3 max-h-[28rem] overflow-y-auto">
        <table className="tabla text-sm">
          <thead><tr><th>Legajo</th><th>Empleado</th><th>Empresa</th><th className="text-right">{sobre === "RECIBO" ? "Neto del recibo" : sobre === "PLUS" ? "Plus" : "Total del mes (recibo + Plus)"}</th><th className="w-40">Importe</th></tr></thead>
          <tbody>{visibles.map((e) => (
            <tr key={e.id}>
              <td>{e.legajo}</td><td>{e.nombre}</td><td className="text-xs">{e.empresa}</td>
              <td className="text-right text-xs">{(() => { const r = reciboDe(e); return r ? <>{pesos(baseDe(r))}{r.periodo !== periodo && <span className="block text-gray-500">de {r.periodo.slice(5)}/{r.periodo.slice(0, 4)}</span>}</> : <span className="text-gray-400">—</span>; })()}</td>
              <td><input aria-label={`Importe ${e.nombre}`} inputMode="decimal" className="input !py-1" value={imp[e.id] ?? ""} onChange={(ev) => setImp((p) => ({ ...p, [e.id]: ev.target.value }))} /></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {/* Los importes de los empleados que quedaron fuera del filtro también se envían */}
      {cargados.filter((e) => !visibles.includes(e)).map((e) => <input key={e.id} type="hidden" name={`imp_${e.id}`} value={imp[e.id]} />)}
      {visibles.filter((e) => (imp[e.id] ?? "").trim()).map((e) => <input key={e.id} type="hidden" name={`imp_${e.id}`} value={imp[e.id]} />)}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-gray-600">{cargados.length} adelanto(s) · total <b>{pesos(total)}</b>. Los empleados sin importe no se registran. Si alguno no se puede, no se registra ninguno.</span>
        <button className="btn-primario" disabled={!cargados.length}>Registrar adelantos</button>
      </div>
    </form>
  );
}
