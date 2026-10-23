import { redirect } from "next/navigation";

// Las dos importaciones de Administración están juntas en /importar/flota (FB-090)
export default function Importar() {
  redirect("/importar/flota?solapa=combustible");
}
