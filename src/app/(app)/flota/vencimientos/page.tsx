import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { umbralesAviso, vencimientos } from "@/lib/flota/vencimientos";
import { COLOR_NIVEL } from "@/lib/flota/calculos";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { SolapasFlota } from "@/components/SolapasFlota";

export const metadata = { title: "Vencimientos" };
const NIVEL: Record<string, string> = { VENCIDO: "Vencido", URGENTE: "Urgente", PROXIMO: "Próximo", AVISO: "Aviso" };

export default async function Vencimientos({ searchParams }: { searchParams: Promise<{ origen?: string }> }) {
  const u = await requerirPermisoPagina("documentacion.ver");
  const sp = await searchParams;
  const [todos, umbrales] = await Promise.all([vencimientos(), umbralesAviso()]);
  const origenes = [...new Set(todos.map((v) => v.origen))];
  const lista = sp.origen ? todos.filter((v) => v.origen === sp.origen) : todos;
  const cuenta = (n: string) => todos.filter((v) => v.nivel === n).length;
  return (
    <>
      <SolapasFlota permisos={u.permisos} actual="/flota/vencimientos" />
      <Encabezado titulo="Flota · Vencimientos" subtitulo={`Avisos a ${umbrales.join(", ")} días (parámetro ALERTA_VENCIMIENTO_DIAS). Documentos, licencias, contratos de campos, services e insumos.`}>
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
      <div className="tarjeta overflow-x-auto">
        {lista.length === 0 ? <Vacio>No hay nada vencido ni por vencer.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Situación</th><th>Tipo</th><th>Qué vence</th><th>Detalle</th><th className="text-right">Días</th></tr></thead>
            <tbody>
              {lista.map((v, i) => (
                <tr key={i}>
                  <td><Insignia color={COLOR_NIVEL[v.nivel!]}>{NIVEL[v.nivel!]}</Insignia></td>
                  <td>{v.origen}</td>
                  <td className="font-medium"><Link className="text-marca-700 hover:underline" href={v.href}>{v.titulo}</Link></td>
                  <td className="text-sm text-gray-600">{v.detalle}</td>
                  <td className={`text-right ${v.dias !== null && v.dias < 0 ? "text-red-700" : ""}`}>{v.dias ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
