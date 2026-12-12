import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { consumosPorEquipo, opcionesCarga } from "@/lib/flota/consultas";
import { numeroViaje } from "@/lib/viajes/calculos";
import { fecha, num, pesos } from "@/lib/formato";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { FormCarga } from "../FormCarga";
import { anularCargaAccion, borrarCargasElegidasAccion, borrarCargasImportadasAccion } from "../acciones";
import { BorrarSeleccionados } from "@/components/BorrarSeleccionados";
import { resumenCargasImportadas } from "@/lib/flota/combustible";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Combustible" };
const fechaDe = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
const COLUMNAS: ColumnaTV[] = [
  { clave: "fecha", titulo: "Fecha", fija: true }, { clave: "equipo", titulo: "Equipo" }, { clave: "patente", titulo: "Patente", oculta: true }, { clave: "chofer", titulo: "Chofer" },
  { clave: "proveedor", titulo: "Proveedor" }, { clave: "litros", titulo: "Litros", numerica: true }, { clave: "precio", titulo: "$/l", numerica: true }, { clave: "importe", titulo: "Importe", numerica: true },
  { clave: "kmHoras", titulo: "Km / horas", numerica: true }, { clave: "lleno", titulo: "Lleno" }, { clave: "imputado", titulo: "Imputado a" }, { clave: "acciones", titulo: "Anular" },
];

export default async function Combustible({ searchParams }: { searchParams: Promise<{ bdesde?: string; bhasta?: string; borrado?: string; equipo?: string; proveedor?: string; desde?: string; hasta?: string; vista?: string; cequipo?: string; cdesde?: string; chasta?: string }> }) {
  const u = await requerirPermisoPagina("combustible.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const fl = await prepararFiltros(u.id, "combustible", await searchParams, { cequipo: ["cequipo"], cdesde: ["cdesde", "chasta"] });
  const sp = fl.sp;
  const vistas = await vistasPantalla(u, "combustible", sp, "/flota/combustible");
  const where: Record<string, unknown> = { activo: true };
  if (sp.equipo) where.equipoId = Number(sp.equipo);
  if (sp.proveedor) where.proveedorId = sp.proveedor === "SIN" ? null : Number(sp.proveedor); // FB-324
  if (sp.desde || sp.hasta) where.fecha = { ...(sp.desde ? { gte: new Date(`${sp.desde}T00:00:00Z`) } : {}), ...(sp.hasta ? { lte: new Date(`${sp.hasta}T00:00:00Z`) } : {}) };
  const [cargas, consumos, opciones] = await Promise.all([
    prisma.cargaCombustible.findMany({ where, include: { equipo: true, chofer: true, proveedor: true, viaje: true, labor: { include: { tipoLabor: true } } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: 200 }),
    // Filtros propios del cuadro de consumo (FB-096)
    consumosPorEquipo({ desde: fechaDe(sp.cdesde), hasta: fechaDe(sp.chasta), equipoId: Number(sp.cequipo) || null }),
    opcionesCarga(),
  ]);
  // FB-324: proveedores que tienen cargas (para filtrar el listado)
  const provConCargas = await prisma.proveedor.findMany({ where: { id: { in: (await prisma.cargaCombustible.findMany({ where: { activo: true, proveedorId: { not: null } }, distinct: ["proveedorId"], select: { proveedorId: true } })).map((x) => x.proveedorId!) } }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } });
  const total = cargas.reduce((a, c) => ({ litros: a.litros + Number(c.litros), importe: a.importe + Number(c.importe) }), { litros: 0, importe: 0 });
  const puedeAnular = tienePermiso(u, "combustible.anular");
  // FB-335: borrar las cargas importadas para volver a importarlas (solo administradores)
  const raw = await searchParams;
  const esAdmin = u.rolCodigo === "ADMINISTRADOR" && tienePermiso(u, "combustible.importar");
  const bdesde = fechaDe(raw.bdesde), bhasta = fechaDe(raw.bhasta);
  const imp = esAdmin ? await resumenCargasImportadas({ desde: bdesde, hasta: bhasta }) : null;
  return (
    <>
      <Encabezado titulo="Combustible" subtitulo={`${cargas.length} cargas · ${num(total.litros)} l · ${pesos(total.importe)}`}>
        <Link href="/flota/acopios" className="btn-secundario">Acopio de combustible</Link>
        {tienePermiso(u, "combustible.importar") && <Link href="/importar/flota?solapa=combustible" className="btn-secundario">Importar combustible</Link>}
      </Encabezado>
      {tienePermiso(u, "combustible.crear") && <div className="mb-5"><FormCarga opciones={opciones} /></div>}

      <section className="tarjeta mb-5 overflow-x-auto p-4">
        <h2 className="mb-2 font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">Consumo por equipo</h2>
        <BarraFiltros pantalla="combustible" elegidos={fl.elegidos} porDefecto={fl.porDefecto} className="mb-3"
          ocultos={<>{(["equipo", "proveedor", "desde", "hasta", "vista"] as const).map((k) => sp[k] ? <input key={k} type="hidden" name={k} value={sp[k]} /> : null)}</>}
          extra={<>{(sp.cequipo || sp.cdesde || sp.chasta) && <a className="btn-secundario" href={`/flota/combustible?${new URLSearchParams(Object.entries({ equipo: sp.equipo, proveedor: sp.proveedor, desde: sp.desde, hasta: sp.hasta, vista: sp.vista }).filter((e): e is [string, string] => !!e[1])).toString()}`}>Quitar filtro</a>}</>}
          filtros={[
            { clave: "cequipo", etiqueta: "Dominio", nodo: <><select name="cequipo" defaultValue={sp.cequipo ?? ""} className="input w-auto"><option value="">Todos</option>{[...opciones.equipos].sort((a, b) => a.dominio.localeCompare(b.dominio)).map((e) => <option key={e.valor} value={e.valor}>{e.dominio}</option>)}</select></> },
            { clave: "cdesde", etiqueta: "Fecha (desde / hasta)", nodo: <><span className="flex gap-1"><input type="date" name="cdesde" defaultValue={sp.cdesde} className="input w-auto"  title="Desde" /><input type="date" name="chasta" defaultValue={sp.chasta} className="input w-auto"  title="Hasta" /></span></> },
          ]} />
        {consumos.length === 0 ? <Vacio>{sp.cequipo || sp.cdesde || sp.chasta ? "No hay cargas con estos filtros." : "Todavía no hay cargas."}</Vacio> : (
          // FB-338: separado en equipos (tractores y maquinaria) y movilidades, cada grupo con su subtotal
          <div className="space-y-5">
            {[{ titulo: "Equipos (tractores y maquinaria)", filas: consumos.filter((c) => c.equipo.categoria !== "MOVILIDAD") }, { titulo: "Movilidades", filas: consumos.filter((c) => c.equipo.categoria === "MOVILIDAD") }].filter((g) => g.filas.length).map((g) => (
              <div key={g.titulo}>
                <h3 className="mb-1 text-sm font-semibold text-marca-800">{g.titulo}</h3>
                <table className="tabla">
                  <thead><tr><th>Dominio</th><th className="text-right">Cargas</th><th className="text-right">Litros</th><th className="text-right">Gasto</th><th className="text-right">Km medidos</th><th className="text-right">Km/l</th><th className="text-right">l/100 km</th><th className="text-right">$ por km</th><th>Alertas</th></tr></thead>
                  <tbody>
              {g.filas.map((c) => (
                <tr key={c.equipo.id}>
                  <td className="font-medium">{c.equipo.patente ?? c.equipo.interno}{c.equipo.categoria === "MOVILIDAD" && (c.equipo.descripcion || c.equipo.responsable) && <span className="block text-xs font-normal text-gray-500">{[c.equipo.descripcion, c.equipo.responsable].filter(Boolean).join(" · ")}</span>}</td>
                  <td className="text-right">{c.cargas}</td>
                  <td className="text-right">{num(c.litros.toString())}</td>
                  <td className="text-right">{pesos(c.importe.toString())}</td>
                  <td className="text-right">{c.resumen ? <>{num(c.resumen.km)}{c.origen === "km_mes" && <span className="block text-xs text-gray-500">km por mes (GPS)</span>}</> : "—"}</td>
                  <td className="text-right">{c.resumen ? num(c.resumen.kmPorLitro.toString()) : "—"}</td>
                  <td className="text-right">{c.resumen ? num(c.resumen.litrosCada100.toString()) : "—"}</td>
                  <td className="text-right">{c.resumen ? pesos(c.resumen.costoKm.toString()) : "—"}</td>
                  <td className="text-xs">
                    {c.anormales.map((a) => <div key={a.cargaId}><Insignia color="orange">+{num(a.desvioPorc.toString())} %</Insignia> {num(a.desde)}–{num(a.hasta)} km: {num(a.litrosCada100.toString())} l/100 km</div>)}
                    {c.mesesAnormales.map((a) => <div key={a.mes}><Insignia color="orange">+{num(a.desvioPorc.toString())} %</Insignia> {a.mes.split("-").reverse().join("/")}: {num(a.litrosCada100.toString())} l/100 km</div>)}
                  </td>
                </tr>
              ))}
                    <tr className="font-semibold">
                      <td>Total {g.titulo.split(" ")[0].toLowerCase()}</td>
                      <td className="text-right">{g.filas.reduce((a, c) => a + c.cargas, 0)}</td>
                      <td className="text-right">{num(g.filas.reduce((a, c) => a + Number(c.litros), 0))}</td>
                      <td className="text-right">{pesos(g.filas.reduce((a, c) => a + Number(c.importe), 0))}</td>
                      <td colSpan={5}></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )}
        <p className="mt-2 text-xs text-gray-500">El consumo se mide entre cargas con tanque lleno (km del odómetro). Si un equipo no tiene odómetro en sus cargas, se calcula con los km por mes informados (GPS): km y litros de los meses que tienen los dos datos. Se alerta un tramo que consume más de {consumos[0]?.tolerancia ?? 15} % sobre el promedio del equipo (parámetro CONSUMO_DESVIO_PORC).</p>
      </section>

      {imp && (
        <details id="borrar-importadas" className="tarjeta mb-5 border border-red-200 p-4" open={!!(raw.borrado || raw.bdesde || raw.bhasta)}>
          <summary className="cursor-pointer text-sm font-semibold text-red-800">Borrar cargas importadas (para volver a importarlas) · solo administradores</summary>
          {raw.borrado && <p className={`mt-2 text-sm ${raw.borrado.startsWith("Error") ? "text-red-700" : "text-green-700"}`}>{raw.borrado}</p>}
          <p className="mt-2 text-sm text-gray-700">Borra <b>definitivamente</b> las cargas que entraron con «Importar combustible» (no las cargadas a mano, las del chofer ni las del acopio). Cada carga borrada queda copiada en la Auditoría. Antes de borrar, hacé un backup.</p>
          <form className="mt-3 flex flex-wrap items-end gap-2">
            <label className="block text-sm"><span className="etiqueta">Desde (opcional)</span><input type="date" name="bdesde" defaultValue={raw.bdesde} className="input w-auto" /></label>
            <label className="block text-sm"><span className="etiqueta">Hasta (opcional)</span><input type="date" name="bhasta" defaultValue={raw.bhasta} className="input w-auto" /></label>
            <button className="btn-secundario">Ver cuántas son</button>
          </form>
          <p className="mt-3 text-sm">{imp.cantidad ? <>Se borrarían <b>{imp.cantidad} cargas</b> · {num(imp.litros)} l · {pesos(imp.importe)}{imp.desde && imp.hasta ? <> · del {fecha(imp.desde)} al {fecha(imp.hasta)}</> : null}.</> : "No hay cargas importadas en ese período."}</p>
          {imp.cantidad > 0 && (
            <form action={borrarCargasImportadasAccion} className="mt-2 flex flex-wrap items-end gap-2">
              <input type="hidden" name="bdesde" value={raw.bdesde ?? ""} /><input type="hidden" name="bhasta" value={raw.bhasta ?? ""} /><input type="hidden" name="esperadas" value={imp.cantidad} />
              <label className="block text-sm"><span className="etiqueta">Para confirmar, escribí {imp.cantidad}</span><input name="confirmacion" inputMode="numeric" autoComplete="off" className="input w-40" required /></label>
              <button className="btn-peligro">Borrar {imp.cantidad} cargas importadas</button>
            </form>
          )}
        </details>
      )}
      <form className="mb-3 flex flex-wrap gap-2">
        {sp.vista && <input type="hidden" name="vista" value={sp.vista} />}
        <select name="equipo" defaultValue={sp.equipo ?? ""} className="input w-auto"><option value="">Todos los equipos</option>{opciones.equipos.map((e) => <option key={e.valor} value={e.valor}>{e.etiqueta}</option>)}</select>
        <select name="proveedor" defaultValue={sp.proveedor ?? ""} className="input w-auto" aria-label="Proveedor"><option value="">Todos los proveedores</option>{provConCargas.map((p) => <option key={p.id} value={p.id}>{p.razonSocial}</option>)}<option value="SIN">Sin proveedor</option></select>
        <input type="date" name="desde" defaultValue={sp.desde} className="input w-auto" />
        <input type="date" name="hasta" defaultValue={sp.hasta} className="input w-auto" />
        <button className="btn-secundario">Filtrar</button>
        {(sp.equipo || sp.proveedor || sp.desde || sp.hasta) && <a className="btn-secundario" href={`/flota/combustible${sp.vista ? `?vista=${sp.vista}` : ""}`}>Quitar filtros</a>}
      </form>
      {puedeAnular && u.rolCodigo === "ADMINISTRADOR" && cargas.length > 0 && <BorrarSeleccionados formId="borrar-cargas" accion={borrarCargasElegidasAccion} que="cargas (tildá las casillas de la derecha)" />}
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>No hay cargas con estos filtros.</Vacio>}
        filas={cargas.map((c) => ({
          id: c.id,
          celdas: {
            fecha: cel(<span className="whitespace-nowrap">{fecha(c.fecha)}</span>, c.fecha),
            equipo: cel(<span className="font-medium">{c.equipo.interno}</span>, c.equipo.interno),
            patente: cel(c.equipo.patente ?? "—", c.equipo.patente),
            chofer: cel(c.chofer ? `${c.chofer.apellido}, ${c.chofer.nombre}` : "—", c.chofer ? `${c.chofer.apellido}, ${c.chofer.nombre}` : null),
            proveedor: cel(c.proveedor?.razonSocial ?? "—", c.proveedor?.razonSocial ?? null),
            litros: cel(num(c.litros), c.litros), precio: cel(pesos(c.precioLitro), c.precioLitro), importe: cel(pesos(c.importe), c.importe),
            kmHoras: cel(c.odometro != null ? num(c.odometro) : c.horometro != null ? `${num(c.horometro)} h` : "—", c.odometro ?? c.horometro ?? null),
            lleno: cel(c.tanqueLleno ? "Sí" : "No"),
            imputado: cel(<span className="text-xs">{c.viaje ? <a className="text-marca-700 hover:underline" href={`/viajes/${c.viaje.id}`}>{numeroViaje(c.viaje.numero)}</a> : c.labor ? <a className="text-marca-700 hover:underline" href={`/labores/${c.labor.id}`}>{c.labor.tipoLabor.nombre}</a> : "Equipo"}</span>, c.viaje ? "viaje" : c.labor ? "labor" : "equipo"),
            acciones: cel(puedeAnular ? <div className="flex items-center justify-end gap-2"><form action={anularCargaAccion.bind(null, c.id)}><button className="text-xs text-red-700 hover:underline">Anular</button></form>{u.rolCodigo === "ADMINISTRADOR" && <input type="checkbox" name="sel" value={c.id} form="borrar-cargas" aria-label="Elegir para borrar" />}</div> : "", null),
          },
        }))}
      />
    </>
  );
}
