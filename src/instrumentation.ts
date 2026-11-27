// FB-297: al iniciar el servidor arranca la revisión de recordatorios por mail del calendario.
// No corre en Netlify (pruebas online, sin servidor permanente) ni con ERP_RECORDATORIOS=0.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NETLIFY || process.env.ERP_RECORDATORIOS === "0") return;
  const { iniciarRecordatorios } = await import("./lib/recordatorios");
  iniciarRecordatorios();
}
