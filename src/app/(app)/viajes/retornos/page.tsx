import { redirect } from "next/navigation";

// Los retornos son viajes comunes vinculados a su viaje de origen: se ven y se cargan desde Viajes.
export default function Retornos() {
  redirect("/viajes");
}
