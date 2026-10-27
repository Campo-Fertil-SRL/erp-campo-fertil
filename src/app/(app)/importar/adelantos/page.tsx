import { redirect } from "next/navigation";

// La importación de adelantos está dentro de la pantalla de Adelantos (FB-105)
export default function ImportarAdelantos() {
  redirect("/adelantos?importar=1");
}
