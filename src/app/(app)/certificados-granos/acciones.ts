"use server";
// FB-469: emitir, informar la calidad y anular certificados de granos en ARCA.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { anularCertificadoGrano, emitirCertificado, informarCalidadCertificado, TIPOS_CERTIFICADO } from "@/lib/arca/certificacion";

export type EstadoCertificado = { error?: string } | undefined;
const datos = (f: FormData) => Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)]));
const ir = (r: { ok: boolean; error?: string }, ok: string) => redirect(`/certificados-granos?${r.ok ? `aviso=${encodeURIComponent(ok)}` : `error=${encodeURIComponent(r.error ?? "Error")}`}`);

export async function emitirCertificadoAccion(_p: EstadoCertificado, f: FormData): Promise<EstadoCertificado> {
  const u = await requerirPermiso("planta.editar");
  const x = datos(f);
  const r = await emitirCertificado(x, u.id);
  if (!r.ok) return { error: r.error };
  revalidatePath("/certificados-granos");
  redirect(`/certificados-granos?aviso=${encodeURIComponent(`Certificado de ${TIPOS_CERTIFICADO[x.tipo ?? "P"]?.toLowerCase() ?? "granos"} emitido en ARCA: COE ${r.coe}`)}`);
}

export async function calidadAccion(id: number, f: FormData) {
  const u = await requerirPermiso("planta.editar");
  const r = await informarCalidadCertificado(id, datos(f), u.id);
  revalidatePath("/certificados-granos");
  ir(r, "Calidad informada en ARCA");
}

export async function anularAccion(id: number, paso: "solicitar" | "confirmar") {
  const u = await requerirPermiso("planta.anular");
  const r = await anularCertificadoGrano(id, paso, u.id);
  revalidatePath("/certificados-granos");
  ir(r, paso === "solicitar" ? "Anulación solicitada en ARCA: falta confirmarla" : "Certificado anulado en ARCA");
}
