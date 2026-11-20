"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { iniciarSesion, cerrarSesionToken } from "@/lib/auth-core";
import { COOKIE_SESION } from "@/lib/auth";

export async function login(_prev: { error?: string; email?: string } | undefined, form: FormData) {
  const email = String(form.get("email") ?? "");
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { error: "Completá el email o usuario y la contraseña", email };
  const h = await headers();
  const r = await iniciarSesion(email, password, {
    ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    userAgent: h.get("user-agent"),
  });
  if (!r.ok) return { error: r.error, email };
  (await cookies()).set(COOKIE_SESION, r.token, {
    httpOnly: true,
    // Secure solo cuando la conexión es HTTPS (VPS detrás de Caddy). En la red local se accede por http.
    secure: h.get("x-forwarded-proto") === "https" || ["1", "true"].includes(process.env.COOKIE_SECURE ?? ""),
    sameSite: "lax",
    path: "/",
    expires: r.expiraEn,
  });
  redirect("/");
}

export async function logout() {
  const store = await cookies();
  await cerrarSesionToken(store.get(COOKIE_SESION)?.value);
  store.delete(COOKIE_SESION);
  redirect("/login");
}
