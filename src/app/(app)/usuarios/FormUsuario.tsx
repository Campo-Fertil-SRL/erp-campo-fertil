"use client";
import { useActionState } from "react";
import Link from "next/link";
import type { EstadoU } from "./acciones";
import { CampoClave } from "@/components/CampoClave";

interface Props {
  accion: (p: EstadoU, f: FormData) => Promise<EstadoU>;
  roles: { id: number; nombre: string }[];
  valores?: { nombre: string; email: string; rolId: number; activo: boolean };
}

export function FormUsuario({ accion, roles, valores }: Props) {
  const [e, enviar, pend] = useActionState(accion, undefined);
  const err = e?.errores ?? {};
  const edicion = !!valores;
  const v = e?.valores ? { ...e.valores, email: valores?.email ?? e.valores.email } : valores;
  const Err = ({ k }: { k: string }) => (err[k] ? <p className="mt-1 text-xs text-red-600">{err[k]}</p> : null);
  return (
    <form action={enviar} className="tarjeta max-w-2xl space-y-4 p-5">
      {e?.mensaje && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{e.mensaje}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label className="etiqueta">Nombre *</label><input name="nombre" defaultValue={v?.nombre} className="input" required /><Err k="nombre" /></div>
        <div><label className="etiqueta">Email o nombre de usuario *</label><input name="email" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="ej. ramon (si no tiene mail)" defaultValue={v?.email} className="input" disabled={edicion} required /><Err k="email" /></div>
        <div>
          <label className="etiqueta">Rol *</label>
          <select name="rolId" defaultValue={v?.rolId || ""} className="input" required>
            <option value="">Seleccionar…</option>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
          </select><Err k="rolId" />
        </div>
        <div>
          <label className="etiqueta">{edicion ? "Nueva contraseña (dejar vacío para no cambiarla)" : "Contraseña *"}</label>
          <CampoClave name="password" autoComplete="new-password" /><Err k="password" />
          <p className="mt-1 text-xs text-gray-500">Mínimo 8 caracteres, con letras y números.</p>
        </div>
        {edicion && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="activo" defaultChecked={v?.activo} className="h-4 w-4 accent-marca-600" /> Usuario activo<Err k="activo" /></label>
        )}
      </div>
      <div className="barra-guardar">
        <button className="btn-primario" disabled={pend}>{pend ? "Guardando…" : "Guardar"}</button>
        <Link href="/usuarios" className="btn-secundario">Cancelar</Link>
      </div>
    </form>
  );
}
