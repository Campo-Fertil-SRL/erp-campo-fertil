"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { iniciarSesion, cerrarSesionToken } from "@/lib/auth-core";
import { COOKIE_SESION } from "@/lib/auth";

export async function login(_prev: { error?: string; email?: string } | undefined, form: FormData) {
  const email = String(form.get("email") ?? "");
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { error: "Completá email y contraseña", email };
  const h = await headers();
  const r = await iniciarSesion(email, password, {
    ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    userAgent: h.get("user-agent"),
  });
  if (!r.ok) return { error: r.error, email };
  (await cookies()).set(COOKIE_SESION, r.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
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
