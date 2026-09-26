import Link from "next/link";
import { tienePermiso } from "@/lib/auth-core";
import { SOLAPAS_FLOTA_TODAS } from "@/lib/nav";

/** Solapas de Flota en dos filas: vehículos y máquinas arriba; su control (combustible, mantenimiento…) abajo. */
export function SolapasFlota({ permisos, actual }: { permisos: string[]; actual: string }) {
  const visibles = SOLAPAS_FLOTA_TODAS.filter((s) => tienePermiso({ permisos }, s.permiso));
  const fila = (n: 1 | 2) => visibles.filter((s) => s.fila === n);
  const Tab = ({ href, etiqueta, chica }: { href: string; etiqueta: string; chica?: boolean }) => (
    <Link
      href={href}
      className={`-mb-px border-b-2 px-3 py-2 font-titulo font-semibold uppercase tracking-wide ${chica ? "text-xs" : "text-sm"} ${href === actual ? "border-acento-500 text-marca-900" : "border-transparent text-gray-500 hover:text-marca-700"}`}
    >
      {etiqueta}
    </Link>
  );
  return (
    <nav className="mb-5" aria-label="Solapas de flota">
      <div className="flex flex-wrap gap-1 border-b border-gray-200">{fila(1).map((s) => <Tab key={s.href} href={s.href} etiqueta={s.etiqueta} />)}</div>
      {fila(2).length > 0 && <div className="flex flex-wrap gap-1 border-b border-gray-100 bg-marca-50/40">{fila(2).map((s) => <Tab key={s.href} href={s.href} etiqueta={s.etiqueta} chica />)}</div>}
    </nav>
  );
}
