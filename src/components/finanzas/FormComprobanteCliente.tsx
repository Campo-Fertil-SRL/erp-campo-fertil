"use client";
import { startTransition, useActionState, useEffect, useState } from "react";
import { Combo, type OpcionCombo } from "@/components/Combo";
import { parsearNumero } from "@/lib/validaciones";
import { pesos, fecha as fmtFecha } from "@/lib/formato";
import type { EstadoFin } from "@/app/(app)/finanzas-acciones";
import type { Pendiente } from "./FormCobroPago";
import { CampoMonto } from "@/components/CampoMonto";

type ViajeFacturable = { id: number; numero: string; descripcion: string; importe: string; fecha: string; ctg: string; recorrido: string; descarga: string; tarifa: string };
type Datos = { letra: string; viajes: ViajeFacturable[]; pendientes: Pendiente[] };
type Linea = { clave: number; descripcion: string; cantidad: string; precio: string; iva: string };
const n = (s: string) => { const p = parsearNumero(s ?? ""); return p && p !== "NaN" ? Number(p) : 0; };
const r2 = (x: number) => Math.round(x * 100) / 100;
const masDias = (iso: string, dias: number) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(new Date(`${iso}T00:00:00Z`).getTime() + dias * 86400000).toISOString().slice(0, 10) : "");

/** Factura / nota de débito / nota de crédito a un cliente. Los viajes finalizados sin facturar se agregan tildándolos. */
export function FormComprobanteCliente({ accion, clientes, cargar, puntoVenta, diasVencimiento, ivaFletes, clienteInicial, tipoInicial }: {
  accion: (p: EstadoFin, f: FormData) => Promise<EstadoFin>;
  clientes: OpcionCombo[];
  cargar: (id: number) => Promise<Datos>;
  puntoVenta: number;
  diasVencimiento: number;
  ivaFletes: number;
  clienteInicial?: string;
  tipoInicial?: string;
}) {
  const [estado, enviar, enviando] = useActionState(accion, undefined);
  const hoy = new Date().toISOString().slice(0, 10);
  const [cliente, setCliente] = useState(clienteInicial ?? "");
  const [tipo, setTipo] = useState(tipoInicial ?? "FACTURA");
  const [letra, setLetra] = useState("A");
  const [fecha, setFecha] = useState(hoy);
  const [venc, setVenc] = useState(masDias(hoy, diasVencimiento));
  const [datos, setDatos] = useState<Datos | null>(null);
  const [elegidos, setElegidos] = useState<number[]>([]);
  const [alicViajes, setAlicViajes] = useState(String(ivaFletes));
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [otros, setOtros] = useState("");
  const err = estado?.errores ?? {};

  useEffect(() => {
    if (!cliente) { setDatos(null); return; }
    let vigente = true;
    cargar(Number(cliente)).then((d) => { if (!vigente) return; setDatos(d); setLetra(d.letra); setElegidos([]); });
    return () => { vigente = false; };
  }, [cliente, cargar]);
  useEffect(() => { if (tipo === "NOTA_CREDITO") setElegidos([]); }, [tipo]);

  const viajesSel = (datos?.viajes ?? []).filter((v) => elegidos.includes(v.id));
  const totales = [...viajesSel.map((v) => ({ s: r2(Number(v.importe)), a: n(alicViajes) })), ...lineas.map((l) => ({ s: r2(n(l.cantidad || "1") * n(l.precio)), a: n(l.iva) }))]
    .reduce((t, x) => ({ sub: t.sub + x.s, iva: t.iva + r2((x.s * x.a) / 100) }), { sub: 0, iva: 0 });
  const total = totales.sub + totales.iva + n(otros);
  const cambiar = (clave: number, c: Partial<Linea>) => setLineas((ls) => ls.map((l) => (l.clave === clave ? { ...l, ...c } : l)));
  const nuevaLinea = () => setLineas((ls) => [...ls, { clave: (ls.at(-1)?.clave ?? 0) + 1, descripcion: "", cantidad: "1", precio: "", iva: "21" }]);
  const E = ({ k }: { k: string }) => (err[k] ? <p className="mt-1 text-xs text-red-600">{err[k]}</p> : null);

  return (
    <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => enviar(f)); }} className="space-y-5">
      {estado?.mensaje && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{estado.mensaje}</p>}
      <section className="tarjeta grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div className="lg:col-span-3"><Combo id="clienteId" name="clienteId" label="Cliente" requerido opciones={clientes} valor={cliente} onChange={setCliente} error={err.clienteId} /></div>
        <div><label className="etiqueta" htmlFor="tipo">Comprobante *</label>
          <select id="tipo" name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className="input"><option value="FACTURA">Factura</option><option value="NOTA_DEBITO">Nota de débito</option><option value="NOTA_CREDITO">Nota de crédito</option></select></div>
        <div><label className="etiqueta" htmlFor="letra">Letra *</label>
          <select id="letra" name="letra" value={letra} onChange={(e) => setLetra(e.target.value)} className="input"><option value="A">A</option><option value="B">B</option><option value="C">C</option><option value="X">X (interno / ajuste)</option></select><E k="letra" /></div>
        <div><label className="etiqueta" htmlFor="puntoVenta">Punto de venta *</label><input id="puntoVenta" name="puntoVenta" inputMode="numeric" defaultValue={puntoVenta} className="input" /><E k="puntoVenta" /></div>
        <div><label className="etiqueta" htmlFor="numero">Número</label><input id="numero" name="numero" inputMode="numeric" placeholder="Automático" className="input" /><E k="numero" />
          <p className="mt-1 text-xs text-gray-500">Si facturás en ARCA, poné el número que te dio.</p></div>
        <div><label className="etiqueta" htmlFor="fecha">Fecha *</label><input id="fecha" type="date" name="fecha" value={fecha} onChange={(e) => { setFecha(e.target.value); setVenc(masDias(e.target.value, diasVencimiento)); }} className="input" /><E k="fecha" /></div>
        <div><label className="etiqueta" htmlFor="vencimiento">Vencimiento</label><input id="vencimiento" type="date" name="vencimiento" value={tipo === "NOTA_CREDITO" ? "" : venc} disabled={tipo === "NOTA_CREDITO"} onChange={(e) => setVenc(e.target.value)} className="input" /><E k="vencimiento" /></div>
        <div className="lg:col-span-2"><label className="etiqueta" htmlFor="concepto">Concepto</label><input id="concepto" name="concepto" placeholder="Ej. Fletes de septiembre" className="input" /></div>
        {tipo !== "FACTURA" && (
          <div className="lg:col-span-2"><label className="etiqueta" htmlFor="comprobanteAsociadoId">Se aplica a la factura</label>
            <select id="comprobanteAsociadoId" name="comprobanteAsociadoId" className="input" defaultValue=""><option value="">— Ninguna (a cuenta) —</option>
              {(datos?.pendientes ?? []).filter((p) => p.tipo === "FACTURA").map((p) => <option key={p.id} value={p.id}>{p.nombre} · pendiente {pesos(p.pendiente)}</option>)}</select><E k="comprobanteAsociadoId" /></div>
        )}
      </section>

      {tipo !== "NOTA_CREDITO" && (
        <section className="tarjeta overflow-x-auto p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">Viajes sin facturar</h2>
            {(datos?.viajes.length ?? 0) > 0 && (
              <div className="flex items-center gap-2 text-sm">
                <button type="button" className="btn-secundario" onClick={() => setElegidos(elegidos.length === datos!.viajes.length ? [] : datos!.viajes.map((v) => v.id))}>{elegidos.length === datos!.viajes.length ? "Destildar todos" : "Tildar todos"}</button>
                <label className="flex items-center gap-1">IVA % <input name="alicuotaViajes" value={alicViajes} onChange={(e) => setAlicViajes(e.target.value)} className="input w-20" /></label>
              </div>
            )}
          </div>
          {!cliente ? <p className="text-sm text-gray-500">Elegí el cliente para ver sus viajes finalizados sin facturar.</p>
            : !datos ? <p className="text-sm text-gray-500">Cargando…</p>
            : datos.viajes.length === 0 ? <p className="text-sm text-gray-500">No tiene viajes finalizados pendientes de facturar.</p> : (
              <table className="tabla">
                <thead><tr><th></th><th>Viaje</th><th>CTG / RTO</th><th>Origen / destino</th><th className="text-right">Cant. descarga</th><th className="text-right">Tarifa</th><th className="text-right">Importe sin IVA</th></tr></thead>
                <tbody>{datos.viajes.map((v) => (
                  <tr key={v.id}>
                    <td><input type="checkbox" name="viajeId" value={v.id} checked={elegidos.includes(v.id)} onChange={(e) => setElegidos((x) => (e.target.checked ? [...x, v.id] : x.filter((y) => y !== v.id)))} aria-label={`Facturar ${v.numero}`} /></td>
                    <td className="whitespace-nowrap text-sm">{v.numero}<span className="block text-xs text-gray-500">{v.fecha}</span></td>
                    <td className="text-sm">{v.ctg || "—"}</td><td className="text-sm">{v.recorrido}</td>
                    <td className="whitespace-nowrap text-right">{v.descarga ? `${v.descarga} t` : "—"}</td><td className="whitespace-nowrap text-right">{v.tarifa || "—"}</td>
                    <td className="whitespace-nowrap text-right">{pesos(v.importe)}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          <E k="viajes" />
        </section>
      )}

      <section className="tarjeta p-4">
        <h2 className="mb-2 font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">{tipo === "NOTA_CREDITO" ? "Conceptos a acreditar" : "Otros conceptos"}</h2>
        {lineas.map((l, i) => (
          <div key={l.clave} className="mb-2 grid items-end gap-2 md:grid-cols-[3fr_0.8fr_1.2fr_0.8fr_auto]">
            <label className="block"><span className="etiqueta">Descripción</span><input name="linDescripcion" value={l.descripcion} onChange={(e) => cambiar(l.clave, { descripcion: e.target.value })} className="input" /></label>
            <label className="block"><span className="etiqueta">Cantidad</span><input name="linCantidad" inputMode="decimal" value={l.cantidad} onChange={(e) => cambiar(l.clave, { cantidad: e.target.value })} className="input" /></label>
            <label className="block"><span className="etiqueta">Precio unit. (sin IVA)</span><CampoMonto name="linPrecio" value={l.precio} onValor={(valor) => cambiar(l.clave, { precio: valor })} className="input" /></label>
            <label className="block"><span className="etiqueta">IVA %</span><select name="linIva" value={l.iva} onChange={(e) => cambiar(l.clave, { iva: e.target.value })} className="input">{["21", "10.5", "27", "0"].map((x) => <option key={x} value={x}>{x.replace(".", ",")}</option>)}</select></label>
            <button type="button" className="pb-2 text-sm text-red-700 hover:underline" onClick={() => setLineas((ls) => ls.filter((x) => x.clave !== l.clave))}>Quitar</button>
            {err[`linea${i}`] && <p className="text-xs text-red-600 md:col-span-5">{err[`linea${i}`]}</p>}
          </div>
        ))}
        <button type="button" className="text-sm text-marca-700 hover:underline" onClick={nuevaLinea}>+ Agregar concepto</button>
        <E k="lineas" />
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <label className="block"><span className="etiqueta">Percepciones / otros impuestos</span><CampoMonto name="otrosImpuestos" value={otros} onValor={(valor) => setOtros(valor)} className="input w-44" /><E k="otrosImpuestos" /></label>
          <dl className="grid min-w-56 grid-cols-2 gap-1 text-sm">
            <dt className="text-gray-500">Neto</dt><dd className="text-right">{pesos(totales.sub)}</dd>
            <dt className="text-gray-500">IVA</dt><dd className="text-right">{pesos(totales.iva)}</dd>
            {n(otros) > 0 && <><dt className="text-gray-500">Otros</dt><dd className="text-right">{pesos(n(otros))}</dd></>}
            <dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{pesos(total)}</dd>
          </dl>
        </div>
      </section>
      {datos && datos.pendientes.length > 0 && <p className="text-xs text-gray-500">Saldo pendiente del cliente: {pesos(datos.pendientes.reduce((t, p) => t + Number(p.pendiente), 0))} en {datos.pendientes.length} comprobante(s); el más viejo vence el {fmtFecha(datos.pendientes[0].vencimiento)}.</p>}
      <div className="barra-guardar"><button className="btn-primario" disabled={enviando}>{enviando ? "Guardando…" : "Registrar comprobante"}</button></div>
    </form>
  );
}
