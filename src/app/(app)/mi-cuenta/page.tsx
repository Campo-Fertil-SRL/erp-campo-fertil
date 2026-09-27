import { cookies } from "next/headers";
import { requerirUsuario, COOKIE_SESION } from "@/lib/auth";
import { hashToken } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { fechaHora } from "@/lib/formato";
import { Encabezado, Insignia } from "@/components/ui";
import { FormClave } from "./FormClave";
import { cerrarOtrasSesionesAccion } from "./acciones";

export const metadata = { title: "Mi cuenta" };

/** Navegador y sistema en palabras simples a partir del user-agent. */
function dispositivo(ua: string | null) {
  if (!ua) return "Dispositivo desconocido";
  const nav = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Navegador";
  const so = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  return so ? `${nav} en ${so}` : nav;
}

export default async function MiCuenta() {
  const u = await requerirUsuario();
  const actual = hashToken((await cookies()).get(COOKIE_SESION)?.value ?? "");
  const [datos, sesiones] = await Promise.all([
    prisma.usuario.findUniqueOrThrow({ where: { id: u.id }, select: { email: true, ultimoAcceso: true, creadoEn: true } }),
    prisma.sesion.findMany({ where: { usuarioId: u.id, expiraEn: { gt: new Date() } }, orderBy: { creadoEn: "desc" } }),
  ]);
  const otras = sesiones.filter((s) => s.tokenHash !== actual).length;
  return (
    <>
      <Encabezado titulo="Mi cuenta" subtitulo={`${u.nombre} · ${datos.email} · ${u.rolNombre}`} />
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="tarjeta p-4">
          <h2 className="mb-3 font-semibold text-gray-800">Cambiar mi contraseña</h2>
          <FormClave />
        </section>
        <section className="tarjeta p-4">
          <h2 className="mb-1 font-semibold text-gray-800">Sesiones abiertas</h2>
          <p className="mb-3 text-xs text-gray-500">Cada sesión dura 12 horas. Si ves un dispositivo que no reconocés, cerralas y cambiá tu contraseña.</p>
          <ul className="divide-y divide-gray-100 text-sm">
            {sesiones.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{dispositivo(s.userAgent)}{s.ip ? ` · ${s.ip}` : ""}<br /><span className="text-xs text-gray-500">Inició {fechaHora(s.creadoEn)} · vence {fechaHora(s.expiraEn)}</span></span>
                {s.tokenHash === actual && <Insignia color="green">Esta sesión</Insignia>}
              </li>
            ))}
          </ul>
          {otras > 0 && <form action={cerrarOtrasSesionesAccion} className="mt-3"><button className="btn-secundario">Cerrar las otras {otras} sesión(es)</button></form>}
        </section>
      </div>
    </>
  );
}
