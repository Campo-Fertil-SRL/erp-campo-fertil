import { redirect } from "next/navigation";
import { requerirUsuario, tienePermiso } from "@/lib/auth";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { SOLAPAS_FLOTA_TODAS } from "@/lib/nav";
import { ListadoEntidad, type FiltrosPagina } from "@/components/ListadoEntidad";
import { SolapasFlota } from "@/components/SolapasFlota";
import { Aviso } from "@/components/ui";
import { fichasIncompletas } from "@/lib/flota/ficha";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { defVehiculos, hrefVehiculo } from "@/lib/flota/vehiculos";

export const metadata = { title: "Flota" };

/** Flota: equipos, tractores y acoplados (juntos), maquinaria; y en la segunda fila combustible, mantenimiento, cubiertas, vencimientos y gastos. */
export default async function Flota({ searchParams }: { searchParams: Promise<FiltrosPagina & { solapa?: string }> }) {
  const u = await requerirUsuario();
  const sp = await searchParams;
  const visibles = SOLAPAS_FLOTA_TODAS.filter((s) => tienePermiso(u, s.permiso));
  if (!visibles.length) redirect("/sin-acceso");
  const actual = visibles.find((s) => s.solapa && s.solapa === sp.solapa) ?? (sp.solapa ? undefined : visibles[0]);
  if (!actual) redirect(visibles[0].href);
  if (!actual.solapa) redirect(actual.href);
  if (actual.solapa !== "vehiculos") {
    const def = obtenerEntidad(actual.solapa)!;
    return (
      <>
        <SolapasFlota permisos={u.permisos} actual={actual.href} />
        <ListadoEntidad def={def} u={u} sp={sp} ruta="/flota" fijos={{ solapa: actual.solapa }} titulo={`Flota · ${actual.etiqueta}`} />
      </>
    );
  }
  // Tractores y acoplados en un solo listado
  const categorias = [...(tienePermiso(u, "camiones.ver") ? ["CAMION" as const] : []), ...(tienePermiso(u, "acoplados.ver") ? ["ACOPLADO" as const] : [])];
  const incompletas = await fichasIncompletas();
  const propias = incompletas.size ? await prisma.equipo.count({ where: { id: { in: [...incompletas.keys()] }, categoria: { in: categorias } } }) : 0;
  const puede = (p: string) => tienePermiso(u, p);
  return (
    <>
      <SolapasFlota permisos={u.permisos} actual={actual.href} />
      {propias > 0 && (
        <Aviso tipo="info">⚠ Hay {propias} tractor(es)/acoplado(s) con la ficha incompleta. Se pueden usar igual; completalos cuando tengas los datos (ver columna “Ficha”).</Aviso>
      )}
      <ListadoEntidad def={defVehiculos(categorias)} u={u} sp={sp} ruta="/flota" fijos={{ solapa: "vehiculos" }} titulo="Flota · Tractores y acoplados" avisos={incompletas} hrefFila={hrefVehiculo} sinBotonesBase
        acciones={
          <>
            {puede("camiones.exportar") && <a href="/api/exportar/camiones" className="btn-secundario">Exportar tractores</a>}
            {puede("acoplados.exportar") && <a href="/api/exportar/acoplados" className="btn-secundario">Exportar acoplados</a>}
            {(puede("camiones.crear") || puede("acoplados.crear")) && <Link href="/importar/vehiculos" className="btn-secundario">Importar</Link>}
            {puede("acoplados.crear") && <Link href="/acoplados/nuevo" className="btn-secundario">+ Nuevo acoplado</Link>}
            {puede("camiones.crear") && <Link href="/camiones/nuevo" className="btn-primario">+ Nuevo tractor</Link>}
          </>
        } />
    </>
  );
}
