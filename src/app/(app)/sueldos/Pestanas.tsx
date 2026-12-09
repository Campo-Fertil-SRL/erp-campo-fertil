import Link from "next/link";

/** FB-350: pestañas de Sueldos. */
export function PestanasSueldos({ activa }: { activa: "meses" | "empleados" | "convenios" | "adelantos" }) {
  const t = (k: typeof activa, href: string, n: string) => (
    <Link href={href} className={`rounded-t-md border-b-2 px-4 py-2 text-sm font-medium ${activa === k ? "border-marca-600 text-marca-800" : "border-transparent text-gray-600 hover:text-marca-700"}`}>{n}</Link>
  );
  return <nav className="mb-4 flex flex-wrap gap-1 border-b border-gray-200">{t("meses", "/sueldos", "Sueldos por mes")}{t("adelantos", "/sueldos/adelantos", "Adelantos")}{t("empleados", "/sueldos/empleados", "Empleados")}{t("convenios", "/sueldos/convenios", "% de convenios (Plus)")}</nav>;
}
