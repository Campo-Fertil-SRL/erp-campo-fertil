import { prisma } from "@/lib/db";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { obtener, opcionesRelaciones, etiquetaDe, faltantesFicha, noAplicaFicha } from "@/lib/entidades/servicio";
import { valoresIniciales } from "@/lib/entidades/presentacion";
import { FormularioEntidad } from "@/components/FormularioEntidad";
import { HistorialAuditoria } from "@/components/HistorialAuditoria";
import { Aviso, Encabezado } from "@/components/ui";
import { guardarEntidad, cambiarActivoEntidad, eliminarLoteAccion } from "../acciones";
import { usoDeLote } from "@/lib/agro/lotesCampos";
import { SeccionEquipo } from "./SeccionEquipo";
import { SeccionCostosEquipo } from "./SeccionCostosEquipo";
import { SeccionDocumentosEquipo } from "./SeccionDocumentosEquipo";
import { fichasIncompletas } from "@/lib/flota/ficha";
import { SeccionChofer, SeccionCliente, SeccionCosecha, SeccionProveedor } from "./Secciones";
import { SeccionArrendamiento } from "./SeccionArrendamiento";
import { SeccionSiembra } from "./SeccionSiembra";

const MENSAJES: Record<string, string> = {
  creado: "Registro creado correctamente.",
  editado: "Cambios guardados.",
  activado: "Registro activado.",
  desactivado: "Registro desactivado. Ya no aparece en listados ni selectores de nuevas operaciones.",
  estado: "Estado actualizado.",
};

import { SeccionFletero } from "./SeccionFletero";
export default async function DetalleEntidad({ params, searchParams }: { params: Promise<{ entidad: string; id: string }>; searchParams: Promise<{ ok?: string; ciclo?: string; contrato?: string }> }) {
  const p = await params;
  const def = obtenerEntidad(p.entidad);
  const id = Number(p.id);
  if (!def || !Number.isInteger(id)) notFound();
  const u = await requerirPermisoPagina(permisoDe(def, "ver"));
  const reg = await obtener(def, id);
  if (!reg && def.modelo === "proveedor") { // FB-204: proveedores y fleteros comparten tabla; los enlaces viejos van a la pantalla que corresponde
    const pr = await prisma.proveedor.findUnique({ where: { id }, select: { esFletero: true } });
    if (pr) redirect(`/${pr.esFletero ? "fleteros" : "proveedores"}/${id}`);
  }
  if (!reg) notFound();
  const sp = await searchParams;
  const ok = sp.ok;
  const puedeEditar = tienePermiso(u, permisoDe(def, "editar"));
  const puedeAnular = tienePermiso(u, permisoDe(def, "anular"));
  const opciones = await opcionesRelaciones(def, reg);
  const activo = reg.activo !== false;
  // FB-451: un lote sin nada cargado se puede eliminar; con algo, solo desactivar
  const usoLote = def.slug === "lotes" ? await usoDeLote(id) : null;
  const faltanCat = faltantesFicha(def, reg, (await noAplicaFicha(def, [id])).get(id)); // FB-221
  const faltan = def.slug === "camiones" || def.slug === "acoplados" ? (await fichasIncompletas([id])).get(id) : faltanCat.length ? faltanCat : undefined;

  return (
    <>
      <Encabezado titulo={etiquetaDe(def.etiqueta, reg)} subtitulo={`${def.singular[0].toUpperCase()}${def.singular.slice(1)}${activo ? "" : " · INACTIVO"}`} volver={`/${def.slug}`}>
        {/* FB-185: Lotes y cultivos, arriba */}
        {def.slug === "campos" && <Link href={`/campos/cultivos/${id}${sp.ciclo ? `?ciclo=${encodeURIComponent(sp.ciclo)}` : ""}`} className="btn-primario">Lotes y cultivos →</Link>}
        {puedeAnular && usoLote?.libre && (
          <details className="relative">
            <summary className="btn-peligro cursor-pointer list-none">Eliminar</summary>
            <form action={eliminarLoteAccion.bind(null, id)} className="absolute right-0 z-10 mt-1 w-64 rounded-md border border-red-200 bg-white p-3 text-sm shadow-lg">
              <p className="mb-2">El lote no tiene nada cargado: se borra definitivamente.</p>
              <button className="btn-peligro w-full">Sí, eliminar el lote</button>
            </form>
          </details>
        )}
        {puedeAnular && (
          <form action={cambiarActivoEntidad.bind(null, def.slug, id, !activo)}>
            <button className={activo ? "btn-peligro" : "btn-secundario"}>{activo ? "Desactivar" : "Reactivar"}</button>
          </form>
        )}
      </Encabezado>
      {ok && MENSAJES[ok] && <Aviso>{MENSAJES[ok]}</Aviso>}
      {def.slug === "fleteros" && ok && !MENSAJES[ok] && <Aviso>{ok}</Aviso>}
      {def.slug === "fleteros" && (sp as Record<string, string | undefined>).error && <Aviso tipo="error">{(sp as Record<string, string | undefined>).error}</Aviso>}
      {faltan && <Aviso tipo="info">⚠ Ficha incompleta — falta: {faltan.join(", ")}. Se puede usar y guardar igual; completala cuando tengas los datos.</Aviso>}
      {def.slug === "lotes" && (sp as Record<string, string | undefined>).error && <Aviso tipo="error">{(sp as Record<string, string | undefined>).error}</Aviso>}
      {usoLote && !usoLote.libre && puedeAnular && <Aviso tipo="info">Este lote tiene cargado: {usoLote.usos.join(", ")}. Por eso no se puede eliminar: solo desactivar.</Aviso>}
      {!activo && <Aviso tipo="info">Este registro está inactivo: se conserva con todo su historial pero no se ofrece para nuevas operaciones.</Aviso>}

      {/* Equipos (FB-145): primero la ficha técnica (dominio, año…), después la documentación, el estado y los costos */}
      {def.modelo === "equipo" && <h2 className="mb-2 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Ficha técnica</h2>}
      {def.slug === "siembras" && <SeccionSiembra siembraId={id} permisos={u.permisos} ok={ok} />}
      {/* Campo (FB-018): primero los datos del campo, después agregar lote y la lista de lotes */}
      {def.slug === "campos" && <h2 className="mb-2 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Datos del campo</h2>}

      {/* FB-185: en el campo, los contratos van entre los datos generales y «Otros» (observaciones, al final) */}
      <FormularioEntidad def={def} valores={valoresIniciales(def, reg)} opciones={opciones} accion={guardarEntidad.bind(null, def.slug, id)}
        modo="edicion" soloLectura={!puedeEditar} cancelarHref={`/${def.slug}`}
        {...(def.slug === "campos" ? { alFinal: ["Otros"], entre: <div className="mt-6"><SeccionArrendamiento campoId={id} ciclo={sp.ciclo} contrato={sp.contrato} permisos={u.permisos} /></div> } : {})} />

      {def.modelo === "equipo" && <div className="mt-6"><SeccionDocumentosEquipo equipoId={id} ruta={`/${def.slug}/${id}`} permisos={u.permisos} /></div>}
      {/* Tractores y acoplados: el estado lo cambian los viajes; a mano solo taller / fuera de servicio (FB-145) */}
      {def.modelo === "equipo" && <SeccionEquipo slug={def.slug} equipoId={id} puedeEditar={puedeEditar} />}
      {def.modelo === "equipo" && <SeccionCostosEquipo equipoId={id} />}

      {def.slug === "choferes" && <SeccionChofer choferId={id} />}
      {def.slug === "clientes" && <SeccionCliente clienteId={id} permisos={u.permisos} />}
      {def.slug === "fleteros" && <SeccionFletero proveedorId={id} puedeEditar={puedeEditar} />}
      {def.slug === "proveedores" && <SeccionProveedor proveedorId={id} puedeVer={tienePermiso(u, "compras.ver")} verCuenta={tienePermiso(u, "cuentas_corrientes.ver")} />}
      {def.slug === "cosechas" && <SeccionCosecha cosechaId={id} />}
      {def.slug === "lotes" && (
        <p className="mt-4 text-sm"><Link className="text-marca-700 hover:underline" href={`/campos/${reg.campoId}`}>Ver campo →</Link></p>
      )}
      {tienePermiso(u, "auditoria.ver") && <HistorialAuditoria modulos={def.modelo === "equipo" ? [def.slug, "flota"] : [def.slug]} registroId={id} />}
    </>
  );
}
