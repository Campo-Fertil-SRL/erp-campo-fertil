// Consola: npm run db:seed:demo  |  npm run db:demo:borrar   (también desde Configuración en la app)
import "dotenv/config";
import { cargarDemo, borrarDemo, baseSinDatos } from "../src/lib/demo";
import { prisma } from "../src/lib/db";

// --si-vacia (pruebas online): solo carga si la base no tiene ningún dato; nunca toca una base con datos reales.
const siVacia = async () => ((await baseSinDatos()) ? cargarDemo() : "La base ya tiene datos: no se cargan datos demo automáticamente.");
(process.argv.includes("--borrar") ? borrarDemo() : process.argv.includes("--si-vacia") ? siVacia() : cargarDemo())
  .then((m) => console.log(m))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
