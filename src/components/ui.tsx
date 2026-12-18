import Link from "next/link";

export function Encabezado({ titulo, subtitulo, children, volver }: { titulo: string; subtitulo?: string; children?: React.ReactNode; volver?: string }) {
  return (
    // FB-447: el texto se achica para que los botones queden arriba a la derecha (aunque el subtítulo sea largo)
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 flex-1 basis-80">
        {volver && <Link href={volver} className="mb-1 inline-block text-xs text-marca-600 hover:underline">← Volver</Link>}
        <h1 className="text-2xl font-semibold text-marca-900">{titulo}</h1>
        <div className="mt-1 h-0.5 w-10 rounded bg-acento-500" />
        {subtitulo && <p className="mt-1 text-sm text-gray-600">{subtitulo}</p>}
      </div>
      {children && <div className="ml-auto flex flex-wrap justify-end gap-2">{children}</div>}
    </div>
  );
}

const COLORES: Record<string, string> = {
  gray: "bg-gray-100 text-gray-700",
  green: "bg-green-100 text-green-800",
  blue: "bg-blue-100 text-blue-800",
  amber: "bg-amber-100 text-amber-800",
  orange: "bg-orange-100 text-orange-800",
  red: "bg-red-100 text-red-800",
  purple: "bg-purple-100 text-purple-800",
};

export function Insignia({ color = "gray", children }: { color?: string; children: React.ReactNode }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${COLORES[color] ?? COLORES.gray}`}>{children}</span>;
}

export function Kpi({ titulo, valor, detalle, href }: { titulo: string; valor: React.ReactNode; detalle?: React.ReactNode; href?: string }) {
  const cuerpo = (
    <div className="tarjeta h-full min-w-0 p-4 transition hover:border-marca-500">
      <p className="text-xs font-medium text-gray-600">{titulo}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-gray-900 break-words sm:text-3xl">{valor}</p>
      {detalle && <div className="mt-1 text-xs text-gray-600">{detalle}</div>}
    </div>
  );
  return href ? <Link href={href}>{cuerpo}</Link> : cuerpo;
}

export function Aviso({ tipo = "ok", children }: { tipo?: "ok" | "error" | "info"; children: React.ReactNode }) {
  const c = tipo === "ok" ? "bg-green-50 text-green-800 border-green-200" : tipo === "error" ? "bg-red-50 text-red-800 border-red-200" : "bg-blue-50 text-blue-800 border-blue-200";
  return <div className={`mb-4 rounded-md border px-3 py-2 text-sm ${c}`}>{children}</div>;
}

export function Vacio({ children }: { children: React.ReactNode }) {
  return <div className="py-10 text-center text-sm text-gray-600">{children}</div>;
}
