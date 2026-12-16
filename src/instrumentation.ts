// FB-297: al iniciar el servidor arranca la revisión de recordatorios por mail del calendario.
// No corre en Netlify (pruebas online, sin servidor permanente) ni con ERP_RECORDATORIOS=0.
// FB-437: y la actualización de cotizaciones (cada hora revisa; trae el dólar y la pizarra como mucho cada 6 horas) y
// el dólar de los gastos en dólares con fecha de pago. No corre con ERP_COTIZACIONES=0.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NETLIFY) return;
  if (process.env.ERP_RECORDATORIOS !== "0") {
    const { iniciarRecordatorios } = await import("./lib/recordatorios");
    iniciarRecordatorios();
  }
  if (process.env.ERP_COTIZACIONES !== "0") {
    const revisar = async () => {
      try {
        const { actualizarCotizaciones } = await import("./lib/cotizaciones");
        const { actualizarCotizacionGastos } = await import("./lib/agro/gastos");
        await actualizarCotizaciones();
        const n = await actualizarCotizacionGastos();
        if (n) console.log(`[ERP] Dólar actualizado en ${n} gasto(s) agrícola(s) con fecha de pago`);
      } catch (err) { console.error("[ERP] Cotizaciones:", err); }
    };
    setTimeout(revisar, 120000).unref?.();
    setInterval(revisar, 3600000).unref?.();
  }
}
