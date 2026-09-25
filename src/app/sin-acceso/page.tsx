import Link from "next/link";

export default function SinAcceso() {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="tarjeta max-w-md p-8 text-center">
        <h1 className="mb-2 text-lg font-semibold">Sin acceso</h1>
        <p className="mb-6 text-sm text-gray-600">Tu usuario no tiene permiso para ver esta sección. Si lo necesitás, pedíselo a un administrador.</p>
        <Link href="/" className="btn-primario">Volver al inicio</Link>
      </div>
    </main>
  );
}
