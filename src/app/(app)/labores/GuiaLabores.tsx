/** Qué se carga en una labor (FB-045): guía desplegable en el listado y en el formulario. */
export function GuiaLabores({ abierta = false }: { abierta?: boolean }) {
  return (
    <details className="tarjeta mb-4 p-4 text-sm" open={abierta}>
      <summary className="cursor-pointer font-semibold text-marca-800">¿Qué se carga en una labor?</summary>
      <div className="mt-3 space-y-3 text-gray-700">
        <p>Una <b>labor</b> es cada trabajo que se hace en un lote: <b>siembra, pulverización, fertilización, cosecha, labranza, monitoreo</b> u otra. Se carga una por cada trabajo realizado (si se pulverizó dos veces, son dos labores). Sirve para saber qué se hizo en cada lote y cuánto costó.</p>
        <div className="grid gap-3 md:grid-cols-3">
          <div>
            <p className="font-semibold">1. Dónde y qué</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              <li><b>Fecha</b> en que se hizo el trabajo.</li>
              <li><b>Campaña</b> y <b>lote</b> donde se hizo.</li>
              <li><b>Siembra / cultivo</b>: el cultivo al que se le hizo (ej. la soja de ese lote). Si no hay cultivo todavía (barbecho), se deja vacío.</li>
              <li><b>Tipo de labor</b>: siembra, pulverización, etc.</li>
              <li><b>Hectáreas</b> trabajadas (se propone la superficie sembrada o del lote).</li>
            </ul>
          </div>
          <div>
            <p className="font-semibold">2. Quién y con qué</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              <li>Si la hizo la empresa: <b>equipo propio</b> (tractor, pulverizadora, sembradora) y <b>operador</b>.</li>
              <li>Si la hizo un tercero: el <b>contratista</b>.</li>
              <li><b>Horas</b> de trabajo y <b>litros de combustible</b>, si se conocen.</li>
              <li><b>Costo del servicio</b>: lo que cobró el contratista, o el costo propio de hacerla.</li>
            </ul>
          </div>
          <div>
            <p className="font-semibold">3. Insumos aplicados</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              <li>Semilla, fertilizante, herbicida, etc., y el <b>depósito</b> de donde salen.</li>
              <li>La <b>dosis por hectárea</b> (se multiplica por las hectáreas) <b>o</b> la cantidad total usada.</li>
              <li>Se <b>descuentan del stock</b> y su costo se toma del stock: no hace falta cargar precios.</li>
            </ul>
          </div>
        </div>
        <p className="text-gray-600"><b>Costo de la labor</b> = insumos + servicio. Suma al costo de la siembra (o del lote en la campaña si no tiene cultivo) y se ve en Rendimientos y Rentabilidad. Una labor mal cargada no se edita: se <b>anula</b> (los insumos vuelven al stock) y se carga de nuevo.</p>
        <p className="text-gray-600"><b>Ejemplo:</b> 12/10, campaña 2026/27, lote El Rincón 3, soja, <i>Pulverización</i>, 120 ha, contratista Servicios Agro SRL, $ 1.800.000 de servicio, glifosato 2 l/ha del depósito central → descuenta 240 l del stock.</p>
      </div>
    </details>
  );
}
