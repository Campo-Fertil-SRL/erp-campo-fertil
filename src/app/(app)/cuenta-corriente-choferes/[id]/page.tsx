import { redirect } from "next/navigation";

/** La cuenta corriente de cada chofer ahora se ve al costado de la lista (FB-042): se conservan los enlaces viejos. */
export default async function CuentaCorrienteChofer({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const qs = new URLSearchParams(Object.entries({ ...sp, ...(Number.isInteger(id) ? { chofer: String(id) } : {}) }).filter((e): e is [string, string] => !!e[1])).toString();
  redirect(`/cuenta-corriente-choferes${qs ? `?${qs}` : ""}`);
}
