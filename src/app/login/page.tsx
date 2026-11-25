import { redirect } from "next/navigation";
import { obtenerUsuario } from "@/lib/auth";
import { etiquetaVersion } from "@/lib/version";
import { FormLogin } from "./FormLogin";

export const metadata = { title: "Ingresar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ actualizacion?: string }> }) {
  if (await obtenerUsuario()) redirect("/");
  const actualizacion = !!(await searchParams).actualizacion;
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-marca-900 via-marca-800 to-marca-600 p-4">
      <div className="w-full max-w-sm">
        <div className="tarjeta border-t-4 border-t-acento-500 p-7">
          <div className="mb-6 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/marca/logo.png?v=${process.env.NEXT_PUBLIC_APP_VERSION ?? ""}`} alt="Campo Fértil" className="mx-auto mb-4 h-auto w-44" />
            <h1 className="sr-only">Campo Fértil</h1>
            <p className="font-titulo text-sm uppercase tracking-[0.2em] text-gray-500">Sistema de gestión</p>
          </div>
          {/* FB-286: se cerró la sesión por una actualización del sistema */}
          {actualizacion && <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">Se cerró tu sesión porque el sistema se está actualizando. Esperá unos minutos y volvé a ingresar.</p>}
          <FormLogin />
        </div>
        <p className="mt-4 text-center text-xs text-white/70">{etiquetaVersion()}</p>
      </div>
    </main>
  );
}
