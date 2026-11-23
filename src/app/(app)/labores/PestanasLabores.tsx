import Link from "next/link";

/** FB-273: pestañas de Labores: las labores y los gastos globales / manuales de la campaña. */
export function PestanasLabores({ activa }: { activa: "labores" | "gastos" }) {
  const t = (k: "labores" | "gastos", href: string, n: string) => (
    <Link href={href} className={`rounded-t-md border-b-2 px-4 py-2 text-sm font-medium ${activa === k ? "border-marca-600 text-marca-800" : "border-transparent text-gray-600 hover:text-marca-700"}`}>{n}</Link>
  );
  return <nav className="mb-4 flex gap-1 border-b border-gray-200">{t("labores", "/labores", "Labores")}{t("gastos", "/labores/gastos", "Gastos globales y manuales")}</nav>;
}
