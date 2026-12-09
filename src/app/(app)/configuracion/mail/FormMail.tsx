"use client";
import { useActionState } from "react";
import type { EstadoMail } from "./acciones";
import { CampoClave } from "@/components/CampoClave";

type Accion = (p: EstadoMail, f: FormData) => Promise<EstadoMail>;
type Actual = { configurado: boolean; host?: string; puerto?: number; seguro?: boolean; usuario?: string; remitente?: string };

/** FB-297: formulario de la cuenta que manda los recordatorios. */
export function FormMail({ accion, actual }: { accion: Accion; actual: Actual }) {
  const [estado, enviar, pend] = useActionState(accion, undefined);
  return (
    <div className="space-y-3">
      <form action={enviar} className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="etiqueta">Servidor de correo</span><input name="host" defaultValue={actual.host ?? "smtp.gmail.com"} className="input" required /></label>
        <div className="flex gap-2">
          <label className="block w-28"><span className="etiqueta">Puerto</span><input name="puerto" inputMode="numeric" defaultValue={actual.puerto ?? 465} className="input" /></label>
          <label className="block flex-1"><span className="etiqueta">Seguridad</span><select name="seguro" defaultValue={actual.configurado && actual.seguro === false ? "starttls" : "ssl"} className="input"><option value="ssl">SSL (puerto 465)</option><option value="starttls">STARTTLS (puerto 587)</option></select></label>
        </div>
        <label className="block"><span className="etiqueta">Mail que envía (usuario)</span><input name="usuario" type="email" defaultValue={actual.usuario ?? ""} className="input" placeholder="avisos@miempresa.com" required /></label>
        <label className="block"><span className="etiqueta">Contraseña{actual.configurado ? " (vacía = dejar la actual)" : ""}</span><CampoClave name="clave" autoComplete="new-password" placeholder={actual.configurado ? "••••••••" : "contraseña de aplicación"} /></label>
        <label className="block"><span className="etiqueta">Nombre que aparece como remitente</span><input name="remitente" defaultValue={actual.remitente ?? "ERP Campo Fértil"} className="input" /></label>
        <div className="flex items-end gap-2"><button name="op" value="guardar" className="btn-primario" disabled={pend}>{pend ? "Guardando…" : "Guardar"}</button></div>
      </form>
      {actual.configurado && <form action={enviar}><input type="hidden" name="op" value="probar" /><button className="btn-secundario" disabled={pend}>{pend ? "Enviando…" : "Mandar mail de prueba (a mi mail)"}</button></form>}
      {estado?.mensaje && <p className={`text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`}>{estado.mensaje}</p>}
    </div>
  );
}
