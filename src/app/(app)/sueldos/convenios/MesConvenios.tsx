"use client";
// FB-369: al cambiar el mes se cargan enseguida sus % (antes había que tocar «Ver», y si no, se guardaban en el mes anterior)
import { useRouter } from "next/navigation";

export function MesConvenios({ mes }: { mes: string }) {
  const router = useRouter();
  return (
    <label className="mb-3 block max-w-xs"><span className="etiqueta">Mes</span>
      <input type="month" defaultValue={mes} className="input" onChange={(e) => { if (/^\d{4}-\d{2}$/.test(e.target.value)) router.push(`/sueldos/convenios?mes=${e.target.value}`); }} />
    </label>
  );
}
