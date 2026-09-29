import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  // Sin DATABASE_URL solo se puede generar el cliente (compilación sin base, ej. una vista previa sin base propia);
  // migrar o sembrar sin URL falla con un error claro de conexión y no toca ninguna base.
  datasource: { url: process.env.DATABASE_URL ?? "postgresql://sin-configurar@localhost:1/sin-configurar", shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL },
});
