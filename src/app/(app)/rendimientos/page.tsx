import Link from "next/link";
import { Decimal } from "decimal.js";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { resultadoEnDolares, resultadosCampania } from "@/lib/agro/resultados";
import { cargarTabla } from "@/lib/cotizaciones";
import { Aviso } from "@/components/ui";
import { rendimiento, resultadoSiembra } from "@/lib/agro/calculos";
import { enMonedaTxt, num } from "@/lib/formato";
import { Encabezado, Vacio } from "@/components/ui";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Rendimientos" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "lote", titulo: "Campo · lote", fija: true }, { clave: "campo", titulo: "Campo", oculta: true }, { clave: "cultivo", titulo: "Cultivo" },
  { clave: "ha", titulo: "Ha", numerica: true }, { clave: "tn", titulo: "t", numerica: true }, { clave: "kgHa", titulo: "kg/ha", numerica: true },
  { clave: "insumos", titulo: "Insumos", numerica: true }, { clave: "labores", titulo: "Labores", numerica: true }, { clave: "maquinaria", titulo: "Maquinaria", numerica: true },
  { clave: "gastos", titulo: "Gastos", numerica: true }, { clave: "transporte", titulo: "Transporte", numerica: true }, { clave: "costoTotal", titulo: "Costo total", numerica: true, oculta: true },
  { clave: "ingreso", titulo: "Ingreso", numerica: true, oculta: true }, { clave: "costoHa", titulo: "Costo/ha", numerica: true }, { clave: "costoTn", titulo: "Costo/t", numerica: true },
  { clave: "margenHa", titulo: "Margen/ha", numerica: true }, { clave: "margen", titulo: "Margen", numerica: true },
];
type Res = Awaited<ReturnType<typeof resultadosCampania>>[number];

function agrupar(filas: Res[], clave: (r: Res) => string) {
  const m = new Map<string, Res[]>();
  for (const f of filas) m.set(clave(f), [...(m.get(clave(f)) ?? []), f]);
  return [...m.entries()].map(([nombre, fs]) => {
    const s = (k: "insumos" | "labores" | "gastos" | "maquinaria" | "transporte" | "ingreso") => fs.reduce((a, f) => a.add(f.resultado[k].toString()), new Decimal(0)).toString();
    const ha = fs.reduce((a, f) => a.add(f.siembra.superficieSembrada.toString()), new Decimal(0));
    const haBase = fs.reduce((a, f) => a.add(f.hectareasBase), new Decimal(0));
    const tn = fs.reduce((a, f) => a.add(f.toneladas), new Decimal(0));
    return { nombre, ha, tn, rend: rendimiento(tn.toString(), haBase.toString()), r: resultadoSiembra(ha.toString(), tn.toString(), s("ingreso"), { insumos: s("insumos"), labores: s("labores"), gastos: s("gastos"), maquinaria: s("maquinaria"), transporte: s("transporte") }) };
  });
}

export default async function Rendimientos({ searchParams }: { searchParams: Promise<{ campania?: string; campo?: string; cultivo?: string; vista?: string; moneda?: string }> }) {
  const u = await requerirPermisoPagina("rendimientos.ver");
  const sp = await searchParams;
  const vistas = await vistasPantalla(u, "rendimientos", sp, "/rendimientos");
  const [campanias, campos, cultivos] = await Promise.all([
    prisma.campania.findMany({ where: { activo: true }, orderBy: { nombre: "desc" } }),
    prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.cultivo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
  ]);
  const campaniaId = sp.campania ? Number(sp.campania) : campanias.find((c) => c.estado === "EN_CURSO")?.id ?? campanias[0]?.id;
  const enPesos = campaniaId ? await resultadosCampania(campaniaId, { campoId: sp.campo ? Number(sp.campo) : undefined, cultivoId: sp.cultivo ? Number(sp.cultivo) : undefined }) : [];
  // FB-276: todo en pesos o todo en dólares (cada movimiento con el dólar de su fecha)
  const moneda = sp.moneda === "USD" ? "USD" : "ARS";
  const tabla = moneda === "USD" ? await cargarTabla(["DOLAR"]) : null;
  const filas = tabla ? enPesos.map((f) => resultadoEnDolares(f, tabla)) : enPesos.map((f) => ({ ...f, faltaDolar: false }));
  const faltaDolar = filas.some((f) => f.faltaDolar);
  const pesos = (v: unknown) => (v === null || v === undefined ? "—" : enMonedaTxt(v, moneda));
  const porCultivo = agrupar(filas, (f) => f.siembra.cultivo.nombre);
  const porCampo = agrupar(filas, (f) => f.siembra.lote.campo.nombre);
  const qs = new URLSearchParams(Object.entries({ campania: String(campaniaId ?? ""), campo: sp.campo ?? "", cultivo: sp.cultivo ?? "" }).filter(([, v]) => v));
  const linkMoneda = (m: string) => `/rendimientos?${new URLSearchParams({ ...Object.fromEntries(qs), ...(sp.vista ? { vista: sp.vista } : {}), moneda: m })}`;
  const Resumen = ({ titulo, grupos }: { titulo: string; grupos: ReturnType<typeof agrupar> }) => (
    <section className="tarjeta overflow-x-auto p-4">
      <h2 className="mb-2 text-sm font-semibold">{titulo}</h2>
      <table className="tabla">
        <thead><tr><th></th><th className="text-right">Ha</th><th className="text-right">Producción t</th><th className="text-right">kg/ha</th><th className="text-right">Costo/ha</th><th className="text-right">Costo/t</th><th className="text-right">Ingreso</th><th className="text-right">Margen</th><th className="text-right">Margen/ha</th></tr></thead>
        <tbody>{grupos.map((g) => <tr key={g.nombre}><td className="font-medium">{g.nombre}</td><td className="text-right">{num(g.ha)}</td><td className="text-right">{num(g.tn)}</td><td className="text-right">{num(g.rend.kgHa)}</td><td className="text-right">{pesos(g.r.costoHa)}</td><td className="text-right">{pesos(g.r.costoTn)}</td><td className="text-right">{pesos(g.r.ingreso)}</td><td className={`text-right ${Number(g.r.margen) < 0 ? "text-red-700" : ""}`}>{pesos(g.r.margen)}</td><td className="text-right">{pesos(g.r.margenHa)}</td></tr>)}</tbody>
      </table>
    </section>
  );
  return (
    <>
      <Encabezado titulo="Rendimientos y resultados" subtitulo="Costo real = insumos + labores + maquinaria propia + gastos prorrateados + transporte de la cosecha">
        {tienePermiso(u, "rendimientos.exportar") && <a href={`/api/exportar-rendimientos?${qs}`} className="btn-secundario">Exportar CSV</a>}
      </Encabezado>
      <form className="mb-4 flex flex-wrap gap-2">
        {sp.vista && <input type="hidden" name="vista" value={sp.vista} />}
        <select name="campania" defaultValue={campaniaId ?? ""} className="input w-auto">{campanias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
        <select name="campo" defaultValue={sp.campo ?? ""} className="input w-auto"><option value="">Todos los campos</option>{campos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
        <select name="cultivo" defaultValue={sp.cultivo ?? ""} className="input w-auto"><option value="">Todos los cultivos</option>{cultivos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
        <input type="hidden" name="moneda" value={moneda} />
        <button className="btn-secundario">Ver</button>
        <span className="flex items-center gap-1 text-sm"><span className="text-gray-600">Ver en:</span>
          {(["ARS", "USD"] as const).map((m) => <Link key={m} href={linkMoneda(m)} className={`rounded-full px-3 py-1 ${m === moneda ? "bg-acento-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-acento-50"}`}>{m === "ARS" ? "$ Pesos" : "US$ Dólares"}</Link>)}
        </span>
      </form>
      {moneda === "USD" && <p className="mb-3 text-xs text-gray-500">En dólares: cada movimiento con el dólar de su fecha. Lo cargado con dólar divisa (servicio por ha, insumos a mano, gastos en US$) usa ese importe en dólares.</p>}
      {faltaDolar && <Aviso tipo="info">Faltan cotizaciones del dólar para algunas fechas: esos movimientos no suman en dólares. Cargalas en <Link className="underline" href="/cotizaciones">Cotizaciones</Link>.</Aviso>}
      {filas.length === 0 ? <div className="tarjeta"><Vacio>No hay siembras en esta campaña con esos filtros.</Vacio></div> : (
        <div className="space-y-5">
          <section>
            <h2 className="mb-2 text-sm font-semibold">Por lote (hacé clic para ver la composición)</h2>
            <TablaVistas
              datos={vistas}
              columnas={COLUMNAS}
              filas={filas.sort((a, b) => Number(b.rendimiento.kgHa ?? 0) - Number(a.rendimiento.kgHa ?? 0)).map((f) => ({
                id: f.siembra.id,
                celdas: {
                  lote: cel(<Link className="text-marca-700 hover:underline" href={`/siembras/${f.siembra.id}`}>{f.siembra.lote.campo.nombre} · {f.siembra.lote.nombre}</Link>, `${f.siembra.lote.campo.nombre} · ${f.siembra.lote.nombre}`),
                  campo: cel(f.siembra.lote.campo.nombre), cultivo: cel(f.siembra.cultivo.nombre),
                  ha: cel(num(f.siembra.superficieSembrada), f.siembra.superficieSembrada), tn: cel(num(f.toneladas), f.toneladas),
                  kgHa: cel(<span className="font-medium">{num(f.rendimiento.kgHa)}</span>, f.rendimiento.kgHa),
                  insumos: cel(pesos(f.resultado.insumos), f.resultado.insumos), labores: cel(pesos(f.resultado.labores), f.resultado.labores),
                  maquinaria: cel(pesos(f.resultado.maquinaria), f.resultado.maquinaria), gastos: cel(pesos(f.resultado.gastos), f.resultado.gastos),
                  transporte: cel(pesos(f.resultado.transporte), f.resultado.transporte), costoTotal: cel(pesos(f.resultado.costoTotal), f.resultado.costoTotal),
                  ingreso: cel(pesos(f.resultado.ingreso), f.resultado.ingreso),
                  costoHa: cel(pesos(f.resultado.costoHa), f.resultado.costoHa), costoTn: cel(pesos(f.resultado.costoTn), f.resultado.costoTn),
                  margenHa: cel(pesos(f.resultado.margenHa), f.resultado.margenHa),
                  margen: cel(<span className={`font-medium ${Number(f.resultado.margen) < 0 ? "text-red-700" : "text-green-700"}`}>{pesos(f.resultado.margen)}</span>, f.resultado.margen),
                },
              }))}
            />
          </section>
          <Resumen titulo="Por cultivo" grupos={porCultivo} />
          <Resumen titulo="Por campo" grupos={porCampo} />
        </div>
      )}
    </>
  );
}
