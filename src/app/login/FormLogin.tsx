"use client";
import { useActionState } from "react";
import { login } from "./acciones";
import { CampoClave } from "@/components/CampoClave";

export function FormLogin() {
  const [estado, accion, pendiente] = useActionState(login, undefined);
  return (
    <form action={accion} className="space-y-4">
      <div>
        <label className="etiqueta" htmlFor="email">Email o usuario</label>
        <input id="email" name="email" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" required className="input" defaultValue={estado?.email} />
      </div>
      <div>
        <label className="etiqueta" htmlFor="password">Contraseña</label>
        <CampoClave id="password" name="password" autoComplete="current-password" required />
      </div>
      {estado?.error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{estado.error}</p>}
      <button className="btn-primario w-full" disabled={pendiente}>{pendiente ? "Ingresando…" : "Ingresar"}</button>
    </form>
  );
}
