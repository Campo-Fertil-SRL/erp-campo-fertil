// Prepara la base de pruebas (NUNCA la de desarrollo ni producción):
// aplica migraciones pendientes y carga el seed base.
import { execSync } from "node:child_process";

export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgresql://postgres@localhost:5432/erp_test";
  if (!/test/i.test(url)) throw new Error("Por seguridad, la base de pruebas debe contener 'test' en su nombre");
  const env = { ...process.env, DATABASE_URL: url, SEED_ADMIN_PASSWORD: "Admin1234!" };
  execSync("npx prisma migrate deploy", { env, stdio: "ignore" });
  execSync("npx tsx prisma/seed.ts", { env, stdio: "ignore" });
}
