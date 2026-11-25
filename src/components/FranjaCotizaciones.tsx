import Link from "next/link";
import { prisma } from "@/lib/db";
import { fecha } from "@/lib/formato";

type Tipo = [tipo: string, nombre: string, unidad: string];
const DOLAR: Tipo[] = [["DOLAR", "Dólar billete", "venta BNA"], ["DOLAR_DIVISA", "Dólar divisa", "venta BNA"]];
const PIZARRA: Tipo[] = [["SOJA", "Soja", "$/t"], ["MAIZ", "Maíz", "$/t"], ["TRIGO", "Trigo", "$/t"], ["GIRASOL", "Girasol", "$/t"], ["SORGO", "Sorgo", "$/t"]];
const NOVILLO: Tipo[] = [["CARNE", "Índice del mes", "$/kg · mes cerrado"], ["CARNE_DIA", "Del día", "$/kg"]];
const nf = (v: number, dec: number) => v.toLocaleString("es-AR", { minimumFractionDigits: dec, maximumFractionDigits: dec });

/** Último día del mes anterior (UTC): el índice del novillo que vale es el del último mes cerrado. */
export function finMesAnterior(hoy = new Date()) {
  return new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 0));
}

/**
 * FB-237 / FB-263: últimas cotizaciones arriba del inicio, en tres grupos (dólar, pizarras, novillo), con su fecha y la
 * variación contra la anterior. Solo pizarras (los precios manuales de cereal no). El índice del novillo es el del último mes cerrado (el del mes en curso no cuenta).
 * FB-284: cereales y novillo muestran también su valor en dólares, al dólar divisa venta (BNA) del día de esa cotización
 * (o el último anterior; si no hay divisa, el billete).
 */
export async function FranjaCotizaciones({ hoy = new Date() }: { hoy?: Date } = {}) {
  const leer = (ts: Tipo[]) => Promise.all(ts.map(async ([tipo, nombre, unidad]) => {
    const [a, b] = await prisma.cotizacion.findMany({ where: { tipo, ...(tipo === "CARNE" ? { fecha: { lte: finMesAnterior(hoy) } } : {}) }, orderBy: { fecha: "desc" }, take: 2, select: { fecha: true, valor: true } });
    return a ? { tipo, nombre, unidad, fecha: a.fecha, valor: Number(a.valor), ant: b ? Number(b.valor) : null } : null;
  })).then((xs) => xs.filter((x): x is NonNullable<typeof x> => x !== null));
  const [dolar, granos, novillo] = await Promise.all([leer(DOLAR), leer(PIZARRA), leer(NOVILLO)]);
  const enDolares = new Map<string, { usd: number; dolar: number; tipo: string; fecha: Date }>();
  await Promise.all([...granos, ...novillo].map(async (c) => {
    for (const tipo of ["DOLAR_DIVISA", "DOLAR"]) {
      const d = await prisma.cotizacion.findFirst({ where: { tipo, fecha: { lte: c.fecha } }, orderBy: { fecha: "desc" }, select: { fecha: true, valor: true } });
      if (d && Number(d.valor) > 0) { enDolares.set(c.tipo, { usd: c.valor / Number(d.valor), dolar: Number(d.valor), tipo, fecha: d.fecha }); return; }
    }
  }));
  if (!dolar.length && !granos.length && !novillo.length) return null;
  const grupo = (titulo: string, xs: typeof dolar) => !xs.length ? null : (
    <Link href="/cotizaciones" className="tarjeta block px-4 py-3 hover:border-marca-500" title="Ver todas las cotizaciones">
      <p className="mb-2 font-titulo text-xs font-semibold uppercase tracking-wide text-marca-900">{titulo}</p>
      <div className="flex flex-wrap gap-x-7 gap-y-3">
        {xs.map((c) => {
          const dec = c.tipo.startsWith("DOLAR") || c.tipo.startsWith("CARNE") ? 2 : 0;
          const dif = c.ant !== null && c.ant !== 0 ? ((c.valor - c.ant) / c.ant) * 100 : null;
          return (
            <div key={c.tipo} className="min-w-0">
              <p className="text-sm font-medium text-gray-600">{c.nombre} <span className="text-xs font-normal text-gray-500">· {c.unidad}</span></p>
              <p className="whitespace-nowrap text-2xl font-semibold tabular-nums text-gray-900">$ {nf(c.valor, dec)}
                {dif !== null && Math.abs(dif) >= 0.05 && <span className={`ml-1.5 text-sm font-medium ${dif > 0 ? "text-green-700" : "text-red-700"}`}>{dif > 0 ? "▲" : "▼"} {nf(Math.abs(dif), 1)} %</span>}
              </p>
              {enDolares.has(c.tipo) && (() => {
                const u = enDolares.get(c.tipo)!;
                return <p className="whitespace-nowrap text-sm font-medium tabular-nums text-marca-800" title={`Al dólar ${u.tipo === "DOLAR_DIVISA" ? "divisa" : "billete"} $ ${nf(u.dolar, 2)} del ${fecha(u.fecha)}`}>US$ {nf(u.usd, 2)}<span className="text-xs font-normal text-gray-500">{c.tipo.startsWith("CARNE") ? "/kg" : "/t"}</span></p>;
              })()}
              <p className="text-xs text-gray-500">{fecha(c.fecha)}</p>
            </div>
          );
        })}
      </div>
    </Link>
  );
  return (
    <div className="mb-5 grid gap-3 xl:grid-cols-[auto_1fr_auto]">
      {grupo("Dólar", dolar)}
      {grupo("Pizarra Rosario", granos)}
      {grupo("Novillo (MAG)", novillo)}
    </div>
  );
}
