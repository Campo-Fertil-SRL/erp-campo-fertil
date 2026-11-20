import Link from "next/link";
import { prisma } from "@/lib/db";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { Encabezado } from "@/components/ui";
import { FormRapido } from "@/components/FormRapido";
import { fecha, pesos } from "@/lib/formato";
import { CRITERIOS_REPARTO, estadoDepreciacion, LINEAS_RF, mesIsoDe, NOMBRE_CRITERIO, NOMBRE_LINEA, tieneDepreciacion, type CriterioReparto, type LineaRF } from "@/lib/rentabilidadFlota/calculos";
import { equiposFlota, mesFlota, porcentajeIngresoAcoplado } from "@/lib/rentabilidadFlota/motor";
import { diferenciasCierre } from "@/lib/rentabilidadFlota/servicio";
import { mesesEntre } from "@/lib/costos/resultadoCamiones";
import { etiquetaMes } from "@/lib/rentabilidadFlota/consulta";
import { anularAjusteAccion, anularGastoCompartidoAccion, cerrarMesAccion, crearAjusteAccion, reabrirMesAccion, registrarDiferenciasAccion } from "../acciones";
import { FormGastoCompartido } from "./FormGastoCompartido";

export const metadata = { title: "Rentabilidad de flota · datos y cierres" };

export default async function DatosRentabilidadFlota() {
  const u = await requerirPermisoPagina("rentabilidad_flota.ver");
  const configurar = tienePermiso(u, "rentabilidad_flota.configurar");
  const hoy = new Date();
  const mesAnterior = mesIsoDe(new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 1, 1)));
  const desde12 = mesIsoDe(new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 12, 1)));
  const [equiposDep, equipos, categorias, gastos, cierres, ajustes, pctAcop] = await Promise.all([
    prisma.equipo.findMany({ where: { categoria: { in: ["CAMION", "ACOPLADO"] } }, orderBy: [{ categoria: "desc" }, { interno: "asc" }], select: { id: true, categoria: true, interno: true, patente: true, activo: true, fechaIncorporacion: true, valorAdquisicion: true, valorResidual: true, vidaUtilMeses: true, fechaBaja: true, motivoBaja: true, valorAsegurado: true } }),
    equiposFlota(),
    prisma.categoriaGastoFlota.findMany({ where: { activo: true }, orderBy: [{ orden: "asc" }, { nombre: "asc" }], select: { id: true, nombre: true } }),
    prisma.gastoCompartidoFlota.findMany({ orderBy: [{ fecha: "desc" }, { id: "desc" }], take: 40, include: { equipos: true, categoriaDef: { select: { nombre: true } } } }),
    prisma.cierreRentabilidad.findMany({ select: { id: true, mes: true, cerradoEn: true, usuarioId: true, observaciones: true } }),
    prisma.ajusteRentabilidad.findMany({ orderBy: { id: "desc" }, take: 50 }),
    porcentajeIngresoAcoplado(),
  ]);
  const nombreEq = new Map(equipos.map((e) => [e.id, e.nombre]));
  // Reparto calculado de cada gasto compartido (en su mes; se recalcula al consultar)
  const partes = new Map<number, { equipo: string; importe: string; reparto: string | null }[]>();
  for (const mes of [...new Set(gastos.filter((g) => g.activo && g.alcance === "COMPARTIDO").map((g) => mesIsoDe(g.fecha)))]) {
    const m = await mesFlota(mes);
    for (const i of m.items.filter((x) => x.origen === "gasto_compartido" && x.origenId)) {
      const l = partes.get(i.origenId!) ?? [];
      l.push({ equipo: nombreEq.get(i.equipoId!) ?? "", importe: i.importe, reparto: i.reparto ?? null });
      partes.set(i.origenId!, l);
    }
  }
  const meses = mesesEntre(desde12, mesAnterior).reverse();
  const cerrado = new Map(cierres.map((c) => [c.mes, c]));
  const difs = new Map<string, number>();
  for (const m of meses.filter((x) => cerrado.has(x)).slice(0, 6)) difs.set(m, (await diferenciasCierre(m)).length);
  const usuarios = new Map((await prisma.usuario.findMany({ select: { id: true, nombre: true } })).map((x) => [x.id, x.nombre]));
  const opcLinea = LINEAS_RF.map(([k, s, n]) => ({ valor: k, etiqueta: `${s}. ${n}` }));
  const opcEquipo = [{ valor: "general", etiqueta: "General de flota" }, ...equipos.map((e) => ({ valor: String(e.id), etiqueta: e.nombre }))];
  const h2 = "mb-1 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900";

  return (
    <>
      <Encabezado titulo="Rentabilidad de flota · datos y cierres" subtitulo="Lo que alimenta el estado de resultados de la flota que no sale de otros módulos" volver="/rentabilidad-flota" />

      <section className="tarjeta mb-5 p-4">
        <h2 className={h2}>Otros datos</h2>
        <ul className="list-inside list-disc space-y-1 text-sm text-gray-700">
          <li><Link className="text-marca-700 hover:underline" href="/ingresos-flota">Ingresos de flota</Link>: servicios adicionales y otros ingresos de un tractor o acoplado que no son el flete de un viaje.</li>
          <li><Link className="text-marca-700 hover:underline" href="/asignaciones-equipo">Historial tractor + acoplado</Link>: qué acoplado llevó cada tractor y desde cuándo (se registra solo al cambiar un equipo; acá se completa hacia atrás).</li>
          <li>Gastos directos de un equipo: <Link className="text-marca-700 hover:underline" href="/gastos-flota">Gastos de flota</Link>, combustible, mantenimiento y cubiertas en <Link className="text-marca-700 hover:underline" href="/flota">Flota</Link>; los de cada viaje (peajes, viáticos, carga y descarga, reparaciones) en el viaje.</li>
          <li>Parte del flete que gana el acoplado: <b>{pctAcop.toString()} %</b> (parámetro «Rentabilidad de flota: % del flete que gana el acoplado» en Configuración → <Link className="text-marca-700 hover:underline" href="/parametros">Parámetros</Link>; 0 = el acoplado es un centro de costo).</li>
        </ul>
      </section>

      <section className="tarjeta mb-5 p-4" id="depreciacion">
        <h2 className={h2}>Depreciación de equipos (al {etiquetaMes(mesIsoDe(hoy))})</h2>
        <p className="mb-3 text-sm text-gray-600">Lineal: (valor de adquisición − residual) ÷ vida útil en meses, desde el mes de incorporación; deja de depreciar al terminar la vida útil o después del mes de baja. Se carga en la ficha de cada tractor o acoplado (sección «Depreciación y baja»). Si un tractor no tiene estos datos, se usa la amortización mensual cargada a mano en <Link className="text-marca-700 hover:underline" href="/gastos-flota/nuevo#amortizaciones">Gastos de flota → Gasto a mano (Amortizaciones)</Link> (nunca las dos).</p>
        <div className="overflow-x-auto">
          <table className="tabla text-sm">
            <thead><tr><th>Equipo</th><th>Incorporación</th><th className="text-right">Adquisición</th><th className="text-right">Residual</th><th className="text-right">Vida útil</th><th className="text-right">Cuota mensual</th><th className="text-right">Meses</th><th className="text-right">Acumulada</th><th className="text-right">Valor neto</th><th>Situación</th></tr></thead>
            <tbody>
              {equiposDep.map((e) => {
                const st = estadoDepreciacion(e, mesIsoDe(hoy));
                const slug = e.categoria === "ACOPLADO" ? "acoplados" : "camiones";
                return (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap"><Link className="text-marca-700 hover:underline" href={`/${slug}/${e.id}`}>{nombreEq.get(e.id)}</Link> <span className="text-xs text-gray-500">{e.categoria === "ACOPLADO" ? "acoplado" : "tractor"}</span></td>
                    <td>{e.fechaIncorporacion ? fecha(e.fechaIncorporacion) : "—"}</td>
                    <td className="text-right">{e.valorAdquisicion ? pesos(e.valorAdquisicion) : "—"}</td>
                    <td className="text-right">{e.valorResidual ? pesos(e.valorResidual) : "—"}</td>
                    <td className="text-right">{e.vidaUtilMeses ? `${e.vidaUtilMeses} m` : "—"}</td>
                    <td className="text-right">{st ? pesos(st.cuota.toString()) : "—"}</td>
                    <td className="text-right">{st ? st.mesesDepreciados : "—"}</td>
                    <td className="text-right">{st ? pesos(st.acumulada.toString()) : "—"}</td>
                    <td className="text-right font-medium">{st ? pesos(st.valorNeto.toString()) : "—"}</td>
                    <td className="text-xs">{!tieneDepreciacion(e) ? <span className="whitespace-nowrap text-amber-700">sin datos: amortización manual</span> : st?.dadoDeBaja ? `de baja el ${fecha(e.fechaBaja)}${e.motivoBaja ? ` (${e.motivoBaja.toLowerCase()})` : ""}` : st?.terminada ? "totalmente depreciado" : "en curso"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="tarjeta mb-5 p-4" id="compartidos">
        <h2 className={h2}>Gastos compartidos y generales de flota</h2>
        <p className="mb-3 text-sm text-gray-600">Un gasto que es de varios equipos (ej. un seguro de flota) se carga UNA vez acá y se reparte al consultar según el criterio elegido: el registro original no se divide y cada parte dice de dónde sale. Un gasto general de flota (ej. un sistema para toda la flota) no se reparte: se muestra aparte, debajo del resultado de los equipos. Si el gasto es de un solo equipo, cargalo en <Link className="text-marca-700 hover:underline" href="/gastos-flota/nuevo">Gastos de flota</Link>.</p>
        {tienePermiso(u, "gastos_flota.crear") && <div className="mb-4 rounded-md border border-dashed border-marca-300 p-3"><FormGastoCompartido categorias={categorias} equipos={equipos.filter((e) => !e.fechaBaja)} criterios={CRITERIOS_REPARTO.map(([k, t]) => [k, t])} /></div>}
        <div className="overflow-x-auto">
          <table className="tabla text-sm">
            <thead><tr><th>N°</th><th>Fecha</th><th>Categoría</th><th>Descripción</th><th>Alcance / criterio</th><th>Reparto</th><th className="text-right">Importe</th><th /></tr></thead>
            <tbody>
              {gastos.map((g) => (
                <tr key={g.id} className={g.activo ? "" : "text-gray-400 line-through"}>
                  <td className="whitespace-nowrap">GC-{String(g.id).padStart(5, "0")}</td>
                  <td>{fecha(g.fecha)}</td>
                  <td>{g.categoriaDef?.nombre ?? g.categoria}</td>
                  <td>{g.descripcion}{g.numeroFactura ? <div className="text-xs text-gray-500">Factura {g.numeroFactura}</div> : null}</td>
                  <td className="text-xs">{g.alcance === "GENERAL" ? "General de flota" : NOMBRE_CRITERIO[(g.criterio ?? "IGUALES") as CriterioReparto]}</td>
                  <td className="text-xs">{g.alcance === "GENERAL" ? "No se reparte" : (partes.get(g.id) ?? []).map((p) => <div key={p.equipo}>{p.equipo}: {pesos(p.importe)}{p.reparto ? <span className="text-gray-500"> · {p.reparto}</span> : null}</div>)}</td>
                  <td className="whitespace-nowrap text-right">{pesos(g.importe)}</td>
                  <td>{g.activo && tienePermiso(u, "gastos_flota.anular") && <FormRapido accion={anularGastoCompartidoAccion} ocultos={{ id: String(g.id) }} campos={[]} boton="Anular" confirmar={`¿Anular el gasto GC-${String(g.id).padStart(5, "0")}?`} />}</td>
                </tr>
              ))}
              {!gastos.length && <tr><td colSpan={8} className="text-gray-500">Todavía no hay gastos compartidos.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="tarjeta mb-5 p-4" id="cierres">
        <h2 className={h2}>Cierres de mes y ajustes</h2>
        <p className="mb-3 text-sm text-gray-600">Al cerrar un mes se guarda una foto de cada importe con su origen: desde ahí el reporte muestra esa foto aunque después se cargue o corrija algo de ese mes. Esas diferencias se ven acá y se registran como ajustes del mes cerrado (la foto no se toca). Reabrir un mes lo vuelve a calcular en vivo (queda en la auditoría).</p>
        <div className="mb-4 overflow-x-auto">
          <table className="tabla text-sm">
            <thead><tr><th>Mes</th><th>Situación</th><th>Diferencias posteriores</th><th /></tr></thead>
            <tbody>
              {meses.map((m) => {
                const c = cerrado.get(m);
                return (
                  <tr key={m}>
                    <td className="font-medium">{etiquetaMes(m)}</td>
                    <td className="text-xs">{c ? <>Cerrado el {fecha(c.cerradoEn)}{c.usuarioId ? ` por ${usuarios.get(c.usuarioId)}` : ""}{c.observaciones ? ` · ${c.observaciones}` : ""}</> : "Abierto (se calcula en vivo)"}</td>
                    <td className="text-xs">{c ? (difs.has(m) ? (difs.get(m) ? <span className="font-medium text-amber-700">{difs.get(m)} línea(s) con diferencias</span> : "Sin diferencias") : "—") : ""}</td>
                    <td>
                      {configurar && !c && <FormRapido accion={cerrarMesAccion} ocultos={{ mes: m }} campos={[]} boton="Cerrar mes" confirmar={`¿Cerrar ${etiquetaMes(m)}? Se guarda la foto del mes.`} />}
                      {configurar && c && (
                        <div className="flex flex-wrap items-start gap-2">
                          {!!difs.get(m) && <FormRapido accion={registrarDiferenciasAccion} ocultos={{ mes: m }} campos={[]} boton="Registrar diferencias como ajustes" />}
                          <FormRapido accion={reabrirMesAccion} ocultos={{ mes: m }} campos={[{ nombre: "motivo", etiqueta: "Motivo para reabrir", requerido: true, ancho: "w-48" }]} boton="Reabrir" confirmar="¿Reabrir el mes? Se anulan sus ajustes y vuelve a calcularse en vivo." />
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <h3 className="mb-2 text-sm font-semibold text-marca-900">Ajustes posteriores al cierre</h3>
        {configurar && (
          <div className="mb-3 rounded-md border border-dashed border-marca-300 p-3">
            <FormRapido accion={crearAjusteAccion} boton="Registrar ajuste" campos={[
              { nombre: "mes", etiqueta: "Mes cerrado", tipo: "opcion", requerido: true, opciones: cierres.map((c) => ({ valor: c.mes, etiqueta: etiquetaMes(c.mes) })).sort((a, b) => b.valor.localeCompare(a.valor)), ancho: "w-36" },
              { nombre: "equipoId", etiqueta: "Equipo", tipo: "opcion", opciones: opcEquipo, ancho: "w-56" },
              { nombre: "linea", etiqueta: "Línea", tipo: "opcion", requerido: true, opciones: opcLinea, ancho: "w-56" },
              { nombre: "importe", etiqueta: "Importe (+ suma, − resta)", tipo: "numero", requerido: true, ancho: "w-44" },
              { nombre: "motivo", etiqueta: "Motivo", requerido: true, ancho: "w-72" },
            ]} />
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="tabla text-sm">
            <thead><tr><th>N°</th><th>Mes</th><th>Equipo</th><th>Línea</th><th>Motivo</th><th>Origen</th><th className="text-right">Importe</th><th /></tr></thead>
            <tbody>
              {ajustes.map((a) => (
                <tr key={a.id} className={a.anulado ? "text-gray-400 line-through" : ""}>
                  <td>AR-{String(a.id).padStart(5, "0")}</td><td>{etiquetaMes(a.mes)}</td><td>{a.equipoId ? nombreEq.get(a.equipoId) : "General de flota"}</td>
                  <td>{NOMBRE_LINEA[a.linea as LineaRF] ?? a.linea}</td><td>{a.motivo}</td><td className="text-xs">{a.origen === "DIFERENCIA_CIERRE" ? "Diferencia del cierre" : "Manual"}{a.usuarioId ? ` · ${usuarios.get(a.usuarioId)}` : ""}</td>
                  <td className="whitespace-nowrap text-right">{pesos(a.importe)}</td>
                  <td>{configurar && !a.anulado && <FormRapido accion={anularAjusteAccion} ocultos={{ id: String(a.id) }} campos={[]} boton="Anular" confirmar="¿Anular el ajuste?" />}</td>
                </tr>
              ))}
              {!ajustes.length && <tr><td colSpan={8} className="text-gray-500">Sin ajustes.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
