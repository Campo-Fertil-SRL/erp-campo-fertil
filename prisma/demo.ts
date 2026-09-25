// Consola: npm run db:seed:demo  |  npm run db:demo:borrar   (también desde Configuración en la app)
import "dotenv/config";
import { cargarDemo, borrarDemo } from "../src/lib/demo";
import { prisma } from "../src/lib/db";

(process.argv.includes("--borrar") ? borrarDemo() : cargarDemo())
  .then((m) => console.log(m))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
