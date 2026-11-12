import Link from "next/link";
import type { RazonSocialDTO } from "@/lib/razonesSociales";

/** FB-179: filtro por razón social (solo si hay más de una). `link` arma la URL con el parámetro «rs». */
export function FiltroRazonSocial({ lista, actual, link }: { lista: RazonSocialDTO[]; actual: number | null; link: (rs: string | null) => string }) {
  if (lista.length < 2) return null;
  const pill = (activo: boolean) => `rounded-full px-2.5 py-0.5 ${activo ? "bg-marca-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-marca-50"}`;
  return (
    <div className="flex flex-wrap items-center gap-1"><span className="text-gray-500">Razón social:</span>
      <Link href={link(null)} className={pill(actual === null)}>Todas</Link>
      {lista.map((r) => <Link key={r.id} href={link(String(r.id))} className={pill(actual === r.id)}>{r.nombre}</Link>)}
    </div>
  );
}
