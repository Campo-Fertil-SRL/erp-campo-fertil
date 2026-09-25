import { redirect } from "next/navigation";
import { obtenerUsuario } from "@/lib/auth";
import { etiquetaVersion } from "@/lib/version";
import { FormLogin } from "./FormLogin";

export const metadata = { title: "Ingresar" };

export default async function LoginPage() {
  if (await obtenerUsuario()) redirect("/");
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-marca-900 to-marca-700 p-4">
      <div className="w-full max-w-sm">
        <div className="tarjeta p-7">
          <div className="mb-6 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-marca-100 text-2xl">🌾</div>
            <h1 className="text-xl font-semibold">ERP Agro-Transporte</h1>
            <p className="text-sm text-gray-500">Ingresá con tu usuario</p>
          </div>
          <FormLogin />
        </div>
        <p className="mt-4 text-center text-xs text-white/70">{etiquetaVersion()}</p>
      </div>
    </main>
  );
}
