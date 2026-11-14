import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado, Vacio } from "@/components/ui";
import { stockConEgresos } from "@/lib/planta/egresos";

export const metadata = { title: "Planta · Stock de cereal" };

/** Stock de la planta (FB-160, FB-184) por cereal, silo y dueño (propio o cada tercero en acopio): ingresos − egresos. */
export default async function StockPlanta() {
  await requerirPermisoPagina("planta.ver");
  const filas = await stockConEgresos();
  const cereales = [...new Set(filas.map((f) => f.cereal))].sort();
  // FB-196: el stock se muestra en toneladas
  const tn = (k: number) => (k / 1000).toLocaleString("es-AR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  const kgTxt = (k: number) => <span className={k < 0 ? "text-red-700" : ""}>{tn(k)}</span>;
  return (
    <>
      <Encabezado titulo="Planta · Stock de cereal" subtitulo="Toneladas (con merma) que entraron a planta menos las que salieron (sin los «directo» ni los anulados), por cereal, silo y dueño" volver="/planta">
        <Link href="/planta" className="btn-secundario">Ingresos</Link>
        <Link href="/planta/egresos" className="btn-secundario">Egresos</Link>
      </Encabezado>
      {!filas.length ? <Vacio>Todavía no hay ingresos a planta.</Vacio> : cereales.map((c) => {
        const del = filas.filter((f) => f.cereal === c);
        const total = del.reduce((a, f) => a + f.kg, 0);
        const duenios = [...new Set(del.map((f) => f.duenio))].sort((a, b) => (a === "Propio" ? -1 : b === "Propio" ? 1 : a.localeCompare(b)));
        const silos = [...new Set(del.map((f) => f.silo))].sort();
        const suma = (f: (x: (typeof del)[number]) => boolean, k: "kg" | "ingresado" | "egresado" = "kg") => del.filter(f).reduce((a, x) => a + x[k], 0);
        return (
          <section key={c} className="tarjeta mb-5 overflow-x-auto p-4">
            <h2 className="mb-2 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">{c} · {tn(total)} t</h2>
            <table className="tabla text-sm">
              <thead><tr><th>Dueño</th>{silos.map((s) => <th key={s} className="text-right">{s} (t)</th>)}<th className="text-right">Entró (t)</th><th className="text-right">Salió (t)</th><th className="text-right">Stock (t)</th></tr></thead>
              <tbody>
                {duenios.map((d) => (
                  <tr key={d} className={d === "Propio" ? "font-semibold" : ""}>
                    <td>{d === "Propio" ? "Propio (incluye compras y canjes)" : `${d} (acopio)`}</td>
                    {silos.map((s) => { const k = suma((f) => f.duenio === d && f.silo === s); return <td key={s} className="text-right">{k ? kgTxt(k) : "—"}</td>; })}
                    <td className="text-right text-gray-600">{tn(suma((f) => f.duenio === d, "ingresado"))}</td>
                    <td className="text-right text-gray-600">{tn(suma((f) => f.duenio === d, "egresado"))}</td>
                    <td className="text-right font-medium">{kgTxt(suma((f) => f.duenio === d))}</td>
                  </tr>
                ))}
                <tr className="border-t-2 font-semibold"><td>Total</td>{silos.map((s) => <td key={s} className="text-right">{kgTxt(suma((f) => f.silo === s))}</td>)}<td className="text-right">{tn(suma(() => true, "ingresado"))}</td><td className="text-right">{tn(suma(() => true, "egresado"))}</td><td className="text-right">{kgTxt(total)}</td></tr>
              </tbody>
            </table>
          </section>
        );
      })}
    </>
  );
}
