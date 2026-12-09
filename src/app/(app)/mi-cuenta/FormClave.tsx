"use client";
import { useActionState, useEffect, useRef } from "react";
import { cambiarClaveAccion, type EstadoCuenta } from "./acciones";
import { CampoClave } from "@/components/CampoClave";

const CAMPOS = [["actual", "Contraseña actual", "current-password"], ["nueva", "Contraseña nueva", "new-password"], ["repetida", "Repetir la nueva", "new-password"]] as const;

export function FormClave() {
  const [estado, enviar, pendiente] = useActionState<EstadoCuenta, FormData>(cambiarClaveAccion, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (estado?.ok) ref.current?.reset(); }, [estado]);
  const err = estado?.errores ?? {};
  return (
    <form ref={ref} action={enviar} className="space-y-3">
      {CAMPOS.map(([n, e, ac]) => (
        <label key={n} className="block max-w-sm">
          <span className="etiqueta">{e}</span>
          <CampoClave name={n} autoComplete={ac} required className={`input ${err[n] ? "!border-red-400" : ""}`} />
          {err[n] && <span className="text-xs text-red-700">{err[n]}</span>}
        </label>
      ))}
      <p className="text-xs text-gray-500">Mínimo 8 caracteres, con letras y números.</p>
      <button className="btn-primario" disabled={pendiente}>{pendiente ? "Guardando…" : "Cambiar contraseña"}</button>
      {estado?.mensaje && !Object.keys(err).some((k) => k !== "_") && <p className={`text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`}>{estado.mensaje}</p>}
    </form>
  );
}
