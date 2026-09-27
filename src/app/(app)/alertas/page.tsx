import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { CATEGORIAS, NIVELES, obtenerAlertas, type CategoriaAlerta, type NivelAlerta } from "@/lib/alertas";
import { Encabezado, Insignia, Kpi, Vacio } from "@/components/ui";

export const metadata = { title: "Alertas" };

export default async function Alertas({ searchParams }: { searchParams: Promise<{ categoria?: string; nivel?: string }> }) {
  const u = await requerirPermisoPagina("dashboard.ver");
  const sp = await searchParams;
  const todas = await obtenerAlertas(u);
  const lista = todas.filter((a) => (!sp.categoria || a.categoria === sp.categoria) && (!sp.nivel || a.nivel === sp.nivel));
  const porNivel = (n: NivelAlerta) => todas.filter((a) => a.nivel === n).length;
  const categorias = (Object.keys(CATEGORIAS) as CategoriaAlerta[]).map((c) => ({ c, n: todas.filter((a) => a.categoria === c).length })).filter((x) => x.n > 0);
  const url = (o: Record<string, string | undefined>) => `/alertas?${new URLSearchParams(Object.entries({ categoria: sp.categoria, nivel: sp.nivel, ...o }).filter(([, v]) => v) as [string, string][])}`;
  return (
    <>
      <Encabezado titulo="Centro de alertas" subtitulo="Se actualizan solas: cuando se resuelve lo que las origina, desaparecen" />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(Object.keys(NIVELES) as NivelAlerta[]).map((n) => <Kpi key={n} titulo={NIVELES[n].nombre} valor={porNivel(n)} href={url({ nivel: sp.nivel === n ? undefined : n })} />)}
      </div>
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        <Link href={url({ categoria: undefined })} className={`rounded-full border px-3 py-1 ${!sp.categoria ? "border-marca-600 bg-marca-50 font-medium" : "border-gray-300 hover:bg-gray-50"}`}>Todas ({todas.length})</Link>
        {categorias.map(({ c, n }) => <Link key={c} href={url({ categoria: c })} className={`rounded-full border px-3 py-1 ${sp.categoria === c ? "border-marca-600 bg-marca-50 font-medium" : "border-gray-300 hover:bg-gray-50"}`}>{CATEGORIAS[c].nombre} ({n})</Link>)}
        {sp.nivel && <Link href={url({ nivel: undefined })} className="self-center text-marca-700 hover:underline">quitar filtro de nivel</Link>}
      </div>
      <section className="tarjeta divide-y divide-gray-100">
        {lista.length === 0 ? <Vacio>Sin alertas{sp.categoria || sp.nivel ? " con este filtro" : ""} ✔</Vacio> : lista.map((a, i) => (
          <Link key={i} href={a.href} className="flex items-start gap-3 px-4 py-3 text-sm hover:bg-gray-50">
            <span className="w-20 shrink-0"><Insignia color={NIVELES[a.nivel].color}>{NIVELES[a.nivel].nombre}</Insignia></span>
            <span className="flex-1">{a.texto}<span className="block text-xs text-gray-500">{CATEGORIAS[a.categoria].nombre}</span></span>
          </Link>
        ))}
      </section>
    </>
  );
}
