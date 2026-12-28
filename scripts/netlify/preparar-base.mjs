// Paso previo a la compilación en Netlify (FB-055) y en Vercel (FB-453): aplica migraciones pendientes (nunca resetea),
// sincroniza permisos/catálogos y, si se pidió, carga datos DEMO en una base VACÍA. Es lo mismo que
// hace docker/entrypoint.sh en Docker: una sola lógica, distinto lugar de ejecución.
import { execFileSync } from "node:child_process";

// FB-453: también en Vercel. Producción = rama main; la rama test es preproducción (con su propia base Neon) y también
// se migra; las demás vistas previas no tocan la base salvo MIGRAR_EN_PREVIEW=1.
const vercel = process.env.VERCEL_ENV;
const contexto = process.env.CONTEXT ?? (vercel === "production" ? "production" : vercel === "preview" ? (process.env.VERCEL_GIT_COMMIT_REF === "test" ? "test" : "deploy-preview") : "local");
const url = process.env.DATABASE_URL;
const log = (m) => console.log(`[ERP] ${m}`);
if (!url) { log("Sin DATABASE_URL: se compila sin tocar ninguna base."); process.exit(0); }
if (contexto === "deploy-preview" || contexto === "branch-deploy") {
  if (process.env.MIGRAR_EN_PREVIEW !== "1") { log("Vista previa sin base propia (MIGRAR_EN_PREVIEW≠1): no se migra la base de pruebas desde una vista previa."); process.exit(0); }
}
const bin = (n) => `node_modules/.bin/${n}`;
const correr = (cmd, args, env = {}) => execFileSync(bin(cmd), args, { stdio: "inherit", env: { ...process.env, ...env } });
// Migraciones: con la conexión directa si existe (los poolers no siempre admiten los bloqueos de migración)
const urlMig = process.env.DATABASE_URL_MIGRACIONES || url;
for (let i = 1; ; i++) {
  try { log("Aplicando migraciones pendientes (migrate deploy, nunca resetea)…"); correr("prisma", ["migrate", "deploy"], { DATABASE_URL: urlMig }); break; }
  catch (e) { if (i >= 5) { log("ERROR: no se pudieron aplicar las migraciones; la base no se modificó por este intento."); throw e; } log(`Reintentando en 5 s (${i}/5)… (la base puede estar despertando)`); await new Promise((r) => setTimeout(r, 5000)); }
}
log("Sincronizando permisos y catálogos base…");
correr("tsx", ["prisma/seed.ts"]);
if (process.env.ERP_DEMO_AUTO === "1") {
  log("ERP_DEMO_AUTO=1: se cargan datos demo solo si la base está vacía…");
  correr("tsx", ["prisma/demo.ts", "--si-vacia"]);
}
