import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { Aviso, Encabezado } from "@/components/ui";
import { ciclosDisponibles } from "@/lib/agro/arrendamiento";
import { cicloActual } from "@/lib/agro/importarCampos";
import { razonesSociales } from "@/lib/razonesSociales";
import { GastosCampania } from "../../resultado-agricola/GastosCampania";
import { PestanasLabores } from "../PestanasLabores";

export const metadata = { title: "Labores · Gastos globales y manuales" };

/**
 * FB-273: gastos (e ingresos) de la campaña que no son de una labor: globales (sin campo, se reparten con el criterio de
 * cada uno) o de un campo. Son los mismos del Estado de resultados agrícola (Configuración).
 */
export default async function GastosLabores({ searchParams }: { searchParams: Promise<{ ciclo?: string }> }) {
  const u = await requerirPermisoPagina("labores.ver");
  const sp = await searchParams;
  const [ciclos, rss] = await Promise.all([ciclosDisponibles(), razonesSociales()]);
  const actual = cicloActual();
  const todos = [...new Set([actual, ...ciclos])].sort().reverse();
  const ciclo = sp.ciclo && /^\d{4}\/\d{4}$/.test(sp.ciclo) ? sp.ciclo : todos.includes(actual) ? actual : todos[0];
  return (
    <>
      <Encabezado titulo="Labores" subtitulo="Gastos globales (de toda la campaña, se reparten entre los campos) y gastos manuales de un campo">
        <Link href={`/resultado-agricola?ciclo=${encodeURIComponent(ciclo)}`} className="btn-secundario">Estado de resultados</Link>
      </Encabezado>
      <PestanasLabores activa="gastos" />
      {!tienePermiso(u, "gastos_agricolas.crear") && <Aviso tipo="info">Para cargar gastos hace falta el permiso «Gastos agrícolas · crear».</Aviso>}
      <div className="mb-3 flex flex-wrap items-center gap-1 text-sm"><span className="text-gray-600">Campaña:</span>
        {todos.map((c) => <Link key={c} href={`/labores/gastos?ciclo=${encodeURIComponent(c)}`} className={`rounded-full px-2.5 py-0.5 ${c === ciclo ? "bg-marca-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-marca-50"}`}>{c}</Link>)}
      </div>
      <GastosCampania ciclos={[ciclo]} todosCiclos={todos} rs={null} puede={tienePermiso(u, "gastos_agricolas.crear")} anular={tienePermiso(u, "gastos_agricolas.anular")} editar={tienePermiso(u, "gastos_agricolas.editar")} rss={rss} />
    </>
  );
}
