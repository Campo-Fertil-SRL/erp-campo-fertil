"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { crearCargaAccion } from "./acciones";
import { pesos } from "@/lib/formato";
import { CampoMonto } from "@/components/CampoMonto";

type Op = { valor: string; etiqueta: string };
export interface OpcionesCarga {
  equipos: (Op & { categoria: string; km: number | null; horas: number | null })[];
  choferes: Op[];
  proveedores: Op[];
  viajes: (Op & { equipo: string })[];
  labores: (Op & { equipo: string })[];
}

const n = (x: string) => { const v = Number((x ?? "").includes(",") ? x.replace(/\./g, "").replace(",", ".") : x); return Number.isFinite(v) ? v : null; };

/** Carga de combustible (pantalla de flota y app del chofer). */
export function FormCarga({ opciones, fijo, compacto }: { opciones: OpcionesCarga; fijo?: { equipoId: string; viajeId: string }; compacto?: boolean }) {
  const [estado, enviar, pendiente] = useActionState(crearCargaAccion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const [equipo, setEquipo] = useState(fijo?.equipoId ?? "");
  const [litros, setLitros] = useState("");
  const [precio, setPrecio] = useState("");
  useEffect(() => { if (estado?.ok) { ref.current?.reset(); setLitros(""); if (!fijo) setEquipo(""); } }, [estado, fijo]);
  const err = estado?.errores ?? {};
  const eq = opciones.equipos.find((e) => e.valor === equipo);
  const importe = n(litros) !== null && n(precio) !== null ? n(litros)! * n(precio)! : null;
  const hoy = new Date().toISOString().slice(0, 10);
  const Campo = ({ k, label, children }: { k: string; label: string; children: React.ReactNode }) => (
    <label className="block"><span className="etiqueta">{label}</span>{children}{err[k] && <span className="text-xs text-red-600">{err[k]}</span>}</label>
  );
  return (
    <form ref={ref} onSubmit={(e) => { e.preventDefault(); const datos = new FormData(e.currentTarget); startTransition(() => enviar(datos)); }} className={compacto ? "space-y-3" : "tarjeta space-y-3 p-4"}>
      {!compacto && <p className="font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">Nueva carga de combustible</p>}
      {fijo ? (
        <><input type="hidden" name="equipoId" value={fijo.equipoId} /><input type="hidden" name="viajeId" value={fijo.viajeId} /></>
      ) : null}
      <div className={`grid gap-3 ${compacto ? "grid-cols-2" : "sm:grid-cols-3 lg:grid-cols-6"}`}>
        {Campo({ k: "fecha", label: "Fecha *", children: <input type="date" name="fecha" defaultValue={hoy} className="input" /> })}
        {!fijo && Campo({ k: "equipoId", label: "Vehículo / máquina *", children: (
          <select name="equipoId" value={equipo} onChange={(e) => setEquipo(e.target.value)} className="input">
            <option value="">Seleccionar…</option>
            {opciones.equipos.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
          </select>
        ) })}
        {Campo({ k: "litros", label: "Litros *", children: <input name="litros" inputMode="decimal" value={litros} onChange={(e) => setLitros(e.target.value)} className="input" /> })}
        {Campo({ k: "precioLitro", label: "Precio por litro *", children: <CampoMonto name="precioLitro" value={precio} onValor={(valor) => setPrecio(valor)} className="input" /> })}
        <div><span className="etiqueta">Importe</span><p className="rounded-md bg-gray-50 px-3 py-2 text-sm font-medium">{importe === null ? "—" : pesos(importe)}</p></div>
        {(!eq || eq.categoria !== "OTRO") && Campo({ k: "odometro", label: `Km del odómetro${eq?.km ? ` (último ${eq.km.toLocaleString("es-AR")})` : ""}`, children: <input name="odometro" inputMode="numeric" className="input" /> })}
        {eq?.categoria === "OTRO" && Campo({ k: "horometro", label: `Horas${eq.horas ? ` (último ${eq.horas})` : ""}`, children: <input name="horometro" inputMode="decimal" className="input" /> })}
      </div>
      {!compacto && (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {Campo({ k: "choferId", label: "Chofer / operador", children: <select name="choferId" className="input"><option value="">—</option>{opciones.choferes.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select> })}
          {Campo({ k: "proveedorId", label: "Estación / proveedor", children: <select name="proveedorId" className="input"><option value="">—</option>{opciones.proveedores.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select> })}
          {eq?.categoria !== "OTRO"
            ? Campo({ k: "viajeId", label: "Viaje (opcional)", children: <select name="viajeId" className="input"><option value="">—</option>{opciones.viajes.filter((v) => v.equipo === equipo).map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select> })
            : Campo({ k: "laborId", label: "Labor (opcional)", children: <select name="laborId" className="input"><option value="">—</option>{opciones.labores.filter((v) => v.equipo === equipo).map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}</select> })}
          {Campo({ k: "comprobante", label: "Comprobante", children: <input name="comprobante" className="input" placeholder="Ticket / remito" /> })}
          <div className="sm:col-span-2">{Campo({ k: "observaciones", label: "Observaciones", children: <input name="observaciones" className="input" /> })}</div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="tanqueLleno" defaultChecked className="h-4 w-4 accent-marca-600" /> Tanque lleno</label>
        <button className={compacto ? "btn-primario w-full !py-3" : "btn-primario"} disabled={pendiente}>{pendiente ? "Guardando…" : "Registrar carga"}</button>
        {estado?.mensaje && <p className={`text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`}>{estado.mensaje}</p>}
      </div>
      {!compacto && <p className="text-xs text-gray-500">El consumo se calcula de tanque lleno a tanque lleno. El costo va al viaje o a la labor que indiques y siempre al costo del equipo.</p>}
    </form>
  );
}
