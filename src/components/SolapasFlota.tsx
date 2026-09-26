import Link from "next/link";
import { tienePermiso } from "@/lib/auth-core";
import { SOLAPAS_FLOTA_TODAS } from "@/lib/nav";

/** Barra de solapas de la pantalla única de Flota. */
export function SolapasFlota({ permisos, actual }: { permisos: string[]; actual: string }) {
  const visibles = SOLAPAS_FLOTA_TODAS.filter((s) => tienePermiso({ permisos }, s.permiso));
  return (
    <nav className="mb-5 flex flex-wrap gap-1 border-b border-gray-200" aria-label="Solapas de flota">
      {visibles.map((s) => (
        <Link
          key={s.href}
          href={s.href}
          className={`-mb-px border-b-2 px-3 py-2 font-titulo text-sm font-semibold uppercase tracking-wide ${s.href === actual ? "border-acento-500 text-marca-900" : "border-transparent text-gray-500 hover:text-marca-700"}`}
        >
          {s.etiqueta}
        </Link>
      ))}
    </nav>
  );
}
