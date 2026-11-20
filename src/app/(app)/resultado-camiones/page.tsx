import { redirect } from "next/navigation";

// FB-244: «Resultado de camiones» mostraba lo mismo que la Rentabilidad de flota: queda solo esta. Las amortizaciones
// y el service estimado por km se cargan en Gastos de flota → Gasto a mano.
export default function ResultadoCamiones() {
  redirect("/rentabilidad-flota");
}
