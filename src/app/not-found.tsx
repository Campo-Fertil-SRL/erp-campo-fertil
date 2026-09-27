import Link from "next/link";

export default function NoEncontrado() {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="tarjeta max-w-md p-8 text-center">
        <h1 className="mb-2 text-lg font-semibold">No encontramos esta página</h1>
        <p className="mb-6 text-sm text-gray-600">Puede que el enlace esté mal escrito o que el registro ya no exista.</p>
        <Link href="/" className="btn-primario">Volver al inicio</Link>
      </div>
    </main>
  );
}
