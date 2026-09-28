import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { umbralesAviso, vencimientos } from "@/lib/flota/vencimientos";
import { COLOR_NIVEL } from "@/lib/flota/calculos";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Vencimientos" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "situacion", titulo: "Situación" }, { clave: "tipo", titulo: "Tipo" }, { clave: "que", titulo: "Qué vence", fija: true }, { clave: "detalle", titulo: "Detalle" }, { clave: "dias", titulo: "Días", numerica: true },
];
const NIVEL: Record<string, string> = { VENCIDO: "Vencido", URGENTE: "Urgente", PROXIMO: "Próximo", AVISO: "Aviso" };

export default async function Vencimientos({ searchParams }: { searchParams: Promise<{ origen?: string; vista?: string }> }) {
  const u = await requerirPermisoPagina("documentacion.ver");
  const sp = await searchParams;
  const vistas = await vistasPantalla(u, "vencimientos", sp, "/flota/vencimientos");
  const [todos, umbrales] = await Promise.all([vencimientos(), umbralesAviso()]);
  const origenes = [...new Set(todos.map((v) => v.origen))];
  const lista = sp.origen ? todos.filter((v) => v.origen === sp.origen) : todos;
  const cuenta = (n: string) => todos.filter((v) => v.nivel === n).length;
  return (
    <>
      <Encabezado titulo="Vencimientos" subtitulo={`Avisos a ${umbrales.join(", ")} días (parámetro ALERTA_VENCIMIENTO_DIAS). Documentos, licencias, contratos de campos, services e insumos.`}>
        {tienePermiso(u, "documentacion.crear") && <Link href="/documentos/nuevo" className="btn-primario">+ Cargar documento</Link>}
      </Encabezado>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Object.keys(NIVEL).map((n) => (
          <div key={n} className="tarjeta p-3"><p className="text-xs uppercase text-gray-500">{NIVEL[n]}</p><p className="text-2xl font-semibold"><Insignia color={COLOR_NIVEL[n]}>{cuenta(n)}</Insignia></p></div>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap gap-1 text-sm">
        <Link href="/flota/vencimientos" className={`rounded-full px-2.5 py-0.5 ${!sp.origen ? "bg-marca-600 text-white" : "bg-gray-100"}`}>Todos ({todos.length})</Link>
        {origenes.map((o) => <Link key={o} href={`/flota/vencimientos?origen=${encodeURIComponent(o)}`} className={`rounded-full px-2.5 py-0.5 ${sp.origen === o ? "bg-marca-600 text-white" : "bg-gray-100"}`}>{o} ({todos.filter((v) => v.origen === o).length})</Link>)}
      </div>
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>No hay nada vencido ni por vencer.</Vacio>}
        filas={lista.map((v, i) => ({
          id: i,
          celdas: {
            situacion: cel(<Insignia color={COLOR_NIVEL[v.nivel!]}>{NIVEL[v.nivel!]}</Insignia>, v.dias),
            tipo: cel(v.origen),
            que: cel(<Link className="font-medium text-marca-700 hover:underline" href={v.href}>{v.titulo}</Link>, v.titulo),
            detalle: cel(<span className="text-sm text-gray-600">{v.detalle}</span>, v.detalle),
            dias: cel(<span className={v.dias !== null && v.dias < 0 ? "text-red-700" : ""}>{v.dias ?? "—"}</span>, v.dias),
          },
        }))}
      />
    </>
  );
}
