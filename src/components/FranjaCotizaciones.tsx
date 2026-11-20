import Link from "next/link";
import { prisma } from "@/lib/db";
import { fecha } from "@/lib/formato";
import { tiposPrecioManual } from "@/lib/cotizaciones";

const FIJAS: [string, string, string][] = [
  ["DOLAR", "Dólar billete", "venta BNA"], ["DOLAR_DIVISA", "Dólar divisa", "venta BNA"],
  ["SOJA", "Soja", "$/t pizarra"], ["MAIZ", "Maíz", "$/t pizarra"], ["TRIGO", "Trigo", "$/t pizarra"], ["GIRASOL", "Girasol", "$/t pizarra"], ["SORGO", "Sorgo", "$/t pizarra"],
  ["CARNE", "Novillo", "$/kg índice del mes"], ["CARNE_DIA", "Novillo del día", "$/kg"],
];
const nf = (v: number, dec: number) => v.toLocaleString("es-AR", { minimumFractionDigits: dec, maximumFractionDigits: dec });

/** FB-237: últimas cotizaciones arriba del inicio (dólar billete y divisa, pizarra de cada cereal, novillo), con su fecha y la variación contra la anterior. */
export async function FranjaCotizaciones() {
  const manuales = await tiposPrecioManual();
  const tipos: [string, string, string][] = [...FIJAS.slice(0, 7), ...manuales.map((m): [string, string, string] => [m.tipo, m.etiqueta.replace(" (precio manual)", ""), "$/t manual"]), ...FIJAS.slice(7)];
  const datos = await Promise.all(tipos.map(async ([tipo, nombre, unidad]) => {
    const [a, b] = await prisma.cotizacion.findMany({ where: { tipo }, orderBy: { fecha: "desc" }, take: 2, select: { fecha: true, valor: true } });
    return a ? { tipo, nombre, unidad, fecha: a.fecha, valor: Number(a.valor), ant: b ? Number(b.valor) : null } : null;
  }));
  const hay = datos.filter((x): x is NonNullable<typeof x> => x !== null);
  if (!hay.length) return null;
  return (
    <Link href="/cotizaciones" className="tarjeta mb-5 flex flex-wrap gap-x-6 gap-y-3 px-4 py-3 hover:border-marca-500" title="Ver todas las cotizaciones">
      {hay.map((c) => {
        const dec = c.tipo.startsWith("DOLAR") || c.tipo.startsWith("CARNE") ? 2 : 0;
        const dif = c.ant !== null && c.ant !== 0 ? ((c.valor - c.ant) / c.ant) * 100 : null;
        return (
          <div key={c.tipo} className="min-w-0">
            <p className="text-xs font-medium text-gray-500">{c.nombre} <span className="font-normal">· {c.unidad}</span></p>
            <p className="whitespace-nowrap text-lg font-semibold tabular-nums text-gray-900">$ {nf(c.valor, dec)}
              {dif !== null && Math.abs(dif) >= 0.05 && <span className={`ml-1 text-xs font-medium ${dif > 0 ? "text-green-700" : "text-red-700"}`}>{dif > 0 ? "▲" : "▼"} {nf(Math.abs(dif), 1)} %</span>}
            </p>
            <p className="text-xs text-gray-500">{fecha(c.fecha)}</p>
          </div>
        );
      })}
    </Link>
  );
}
