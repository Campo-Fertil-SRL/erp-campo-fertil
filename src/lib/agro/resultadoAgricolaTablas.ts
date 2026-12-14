// FB-262: tablas del estado de resultados agrícola para exportar a Excel / PDF (las mismas vistas de la pantalla).
import type { Celda, Columna, ResultadoReporte } from "../reportes/catalogo";
import { GRUPOS_AGRO, LINEAS_AGRO, NOMBRE_LINEA, type GrupoAgro } from "./estadoResultados";
import { comercializacion, ESTADOS_COMERCIALES, indicadores, NOMBRES_INDICADORES, val, type Grupo } from "./resultadoAgricola";
import { movimientosDe, partesDe, VISTAS, type Consulta, type DatosConsulta } from "./resultadoAgricolaConsulta";

const n = (v: { toNumber(): number } | null | undefined): Celda => (v == null ? null : Number(v.toNumber().toFixed(2)));

/** Estado A / B / C con una columna por grupo y el total, más los indicadores (null = no disponible). */
function tablaEstado(grupos: Grupo[], total: Grupo, c: Consulta): ResultadoReporte {
  const m = c.moneda;
  const cols = grupos.length === 1 ? grupos : [...grupos, { ...total, nombre: "Total" }];
  const columnas: Columna[] = [{ titulo: "Concepto" }, ...cols.map((g) => ({ titulo: `${g.nombre}${g.detalle ? ` (${g.detalle})` : ""}`, tipo: "pesos" as const }))];
  const filas: Celda[][] = [];
  const sub = { A: "ingresos", B: "directos", C: "indirectos" } as const;
  for (const gr of Object.keys(GRUPOS_AGRO) as GrupoAgro[]) {
    if (c.grupo && gr !== c.grupo) continue;
    filas.push([`${gr}. ${GRUPOS_AGRO[gr]}`, ...cols.map(() => null)]);
    for (const [k, , x] of LINEAS_AGRO) if (x === gr && (c.linea ? k === c.linea : cols.some((g) => !g.lineas[k].ars.isZero()))) filas.push([`   ${NOMBRE_LINEA[k]}`, ...cols.map((g) => n(val(g.lineas[k], m)))]);
    filas.push([`Total ${GRUPOS_AGRO[gr].toLowerCase()}`, ...cols.map((g) => n(val(g[sub[gr]], m)))]);
  }
  filas.push(["Resultado operativo (A − B − C)", ...cols.map((g) => n(val(g.resultado, m)))]);
  filas.push(["Hectáreas sembradas", ...cols.map((g) => n(g.ha))]);
  filas.push(["Producción (t)", ...cols.map((g) => n(g.tn))]);
  const inds = cols.map((g) => indicadores(g, m));
  for (const [k, nombre] of NOMBRES_INDICADORES) filas.push([nombre, ...inds.map((i) => n(i[k]))]);
  return { columnas, filas, notas: ["Vacío = no disponible (falta un dato para calcularlo).", `Importes en ${m === "USD" ? "dólares (cada movimiento con el dólar de su fecha)" : "pesos"}.`] };
}

export function tablaVista(c: Consulta, d: DatosConsulta): ResultadoReporte {
  const m = c.moneda;
  if (!d.empresa) return { columnas: [{ titulo: "Sin datos" }], filas: [] };
  switch (c.vista) {
    case "consolidado": return tablaEstado(d.gruposCultivo.length ? d.gruposCultivo : [d.empresa], d.empresa, c); // FB-277: una columna por cereal
    case "campo": case "ciclo": case "cultivo": return tablaEstado(d.grupos, d.empresa, c);
    case "lote": return {
      columnas: [{ titulo: "Campo · lote" }, { titulo: "Cultivo · campaña" }, { titulo: "Ha", tipo: "numero" }, { titulo: "Producción (t)", tipo: "toneladas" }, { titulo: "Rinde (t/ha)", tipo: "numero" }, { titulo: "Ingresos", tipo: "pesos" }, { titulo: "Directos", tipo: "pesos" }, { titulo: "Indirectos", tipo: "pesos" }, { titulo: "Resultado", tipo: "pesos" }, { titulo: "Resultado/ha", tipo: "pesos" }, { titulo: "Costo/t", tipo: "pesos" }],
      filas: d.grupos.map((g) => { const i = indicadores(g, m); return [g.nombre, g.detalle ?? "", n(g.ha), n(g.tn), n(i.rendimiento), n(val(g.ingresos, m)), n(val(g.directos, m)), n(val(g.indirectos, m)), n(val(g.resultado, m)), n(i.resultadoHa), n(i.costoTn)]; }),
    };
    case "produccion": return {
      columnas: [{ titulo: "Campaña" }, { titulo: "Campo" }, { titulo: "Lote" }, { titulo: "Cultivo" }, { titulo: "Toneladas", tipo: "toneladas" }, { titulo: "Comercialización" }, { titulo: "Precio $/t", tipo: "pesos" }, { titulo: "De dónde sale el precio" }, { titulo: "Valor", tipo: "pesos" }],
      filas: partesDe(d.produccion, c.estadoCom).map(({ p, x }) => [p.ciclo, p.siembra.campo, p.siembra.lote, p.siembra.cultivo, n(x.tn), ESTADOS_COMERCIALES[x.estado], n(x.precioTn), x.origenPrecio, x.estado === "SIN_PRECIO" ? null : n(val(x.valor, m))]),
    };
    case "comercializacion": return {
      columnas: [{ titulo: "Cultivo" }, { titulo: "Producidas (t)", tipo: "toneladas" }, { titulo: "Vendidas (t)", tipo: "toneladas" }, { titulo: "Precio ponderado", tipo: "pesos" }, { titulo: "Ingresos por ventas", tipo: "pesos" }, { titulo: "Vs. cotización de cosecha", tipo: "pesos" }, { titulo: "Servicios del comprador", tipo: "pesos" }, { titulo: "Descuentos por factor", tipo: "pesos" }, { titulo: "Fletes", tipo: "pesos" }, { titulo: "Acondicionamiento", tipo: "pesos" }, { titulo: "Neto de comercialización", tipo: "pesos" }, { titulo: "A fijar (t)", tipo: "toneladas" }, { titulo: "Sin vender (t)", tipo: "toneladas" }, { titulo: "Pendiente (a cotización)", tipo: "pesos" }],
      filas: d.grupos.filter((g) => g.tn.gt(0) || !g.lineas.comercializacion.ars.isZero()).map((g) => {
        const x = comercializacion(g, d.produccion.filter((p) => (p.siembra.cultivo ?? "Sin cultivo") === g.clave), m);
        return [g.nombre, n(x.tnProducidas), n(x.tnVendidas), n(x.precioPonderado), n(val(x.ingresosVenta, m)), n(x.diferenciaCotizacion), n(val(x.gastosComprador, m)), n(val(x.descuentoFactor, m)), n(val(x.fletes, m)), n(val(x.acondicionamiento, m)), n(val(x.neto, m)), n(x.tnAFijar), n(x.tnSinContrato), n(val(x.pendienteValor, m))];
      }),
    };
    default: {
      const filas = movimientosDe(c.vista === "sinImputar" ? d.filas.filter((f) => f.campoId === null) : d.filas, c);
      return {
        columnas: [{ titulo: "Fecha", tipo: "fecha" }, { titulo: "Campaña" }, { titulo: "Campo" }, { titulo: "Lote" }, { titulo: "Cultivo" }, { titulo: "Grupo" }, { titulo: "Concepto" }, { titulo: "Detalle" }, { titulo: "Reparto" }, { titulo: "Importe original", tipo: "pesos" }, { titulo: "Importe", tipo: "pesos" }],
        filas: filas.map((f) => [f.fecha, f.ciclo, f.campo, f.lote ?? "", f.cultivo ?? "", GRUPOS_AGRO[f.grupo], NOMBRE_LINEA[f.linea], f.detalle, f.reparto ?? "", n(f.original ?? null), n(val(f, m))]),
      };
    }
  }
}
export const tituloVista = (c: Consulta) => `Estado de resultados agrícola · ${VISTAS[c.vista]}`;
