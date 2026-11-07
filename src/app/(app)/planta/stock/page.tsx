import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado, Vacio } from "@/components/ui";
import { num } from "@/lib/formato";
import { stockPlanta } from "@/lib/planta/servicio";

export const metadata = { title: "Planta · Stock de cereal" };

/** Stock de la planta (FB-160) por cereal, silo y dueño (propio o cada tercero en acopio). */
export default async function StockPlanta() {
  await requerirPermisoPagina("planta.ver");
  const filas = await stockPlanta();
  const cereales = [...new Set(filas.map((f) => f.cereal))].sort();
  return (
    <>
      <Encabezado titulo="Planta · Stock de cereal" subtitulo="Kilos con merma que entraron a planta (sin los «directo» ni los anulados), por cereal, silo y dueño. Los egresos se restarán cuando se carguen." volver="/planta" />
      {!filas.length ? <Vacio>Todavía no hay ingresos a planta.</Vacio> : cereales.map((c) => {
        const del = filas.filter((f) => f.cereal === c);
        const total = del.reduce((a, f) => a + f.kg, 0);
        const duenios = [...new Set(del.map((f) => f.duenio))].sort((a, b) => (a === "Propio" ? -1 : b === "Propio" ? 1 : a.localeCompare(b)));
        const silos = [...new Set(del.map((f) => f.silo))].sort();
        return (
          <section key={c} className="tarjeta mb-5 overflow-x-auto p-4">
            <h2 className="mb-2 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">{c} · {num(total)} kg</h2>
            <table className="tabla text-sm">
              <thead><tr><th>Dueño</th>{silos.map((s) => <th key={s} className="text-right">{s}</th>)}<th className="text-right">Total</th></tr></thead>
              <tbody>
                {duenios.map((d) => (
                  <tr key={d} className={d === "Propio" ? "font-semibold" : ""}>
                    <td>{d === "Propio" ? "Propio (incluye compras y canjes)" : `${d} (acopio)`}</td>
                    {silos.map((s) => { const k = del.filter((f) => f.duenio === d && f.silo === s).reduce((a, f) => a + f.kg, 0); return <td key={s} className="text-right">{k ? num(k) : "—"}</td>; })}
                    <td className="text-right font-medium">{num(del.filter((f) => f.duenio === d).reduce((a, f) => a + f.kg, 0))}</td>
                  </tr>
                ))}
                <tr className="border-t-2 font-semibold"><td>Total</td>{silos.map((s) => <td key={s} className="text-right">{num(del.filter((f) => f.silo === s).reduce((a, f) => a + f.kg, 0))}</td>)}<td className="text-right">{num(total)}</td></tr>
              </tbody>
            </table>
          </section>
        );
      })}
    </>
  );
}
