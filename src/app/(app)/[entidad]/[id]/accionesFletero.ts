"use server";
// FB-313: choferes y equipos del fletero (desde su ficha).
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { agregarChoferFletero, agregarEquipoFletero, asignarEquipoChoferFletero, quitarDeFletero } from "@/lib/flota/fleteros";

const volver = (id: number, r: { ok: boolean; error?: string }, ok: string) => {
  revalidatePath(`/fleteros/${id}`);
  redirect(`/fleteros/${id}?${r.ok ? `ok=${encodeURIComponent(ok)}` : `error=${encodeURIComponent(r.error ?? "Error")}`}#choferes-equipos`);
};
export async function agregarChoferFleteroAccion(proveedorId: number, f: FormData) {
  const u = await requerirPermiso("proveedores.editar");
  volver(proveedorId, await agregarChoferFletero(proveedorId, { nombre: String(f.get("nombre") ?? ""), cuil: String(f.get("cuil") ?? ""), equipoId: String(f.get("equipoId") ?? "") }, u.id), "Chofer agregado");
}
export async function agregarEquipoFleteroAccion(proveedorId: number, f: FormData) {
  const u = await requerirPermiso("proveedores.editar");
  volver(proveedorId, await agregarEquipoFletero(proveedorId, { dominio: String(f.get("dominio") ?? ""), acoplado: String(f.get("acoplado") ?? "") }, u.id), "Equipo agregado");
}
export async function quitarDeFleteroAccion(tipo: "chofer" | "equipo", id: number, proveedorId: number) {
  const u = await requerirPermiso("proveedores.editar");
  volver(proveedorId, await quitarDeFletero(tipo, id, u.id), tipo === "chofer" ? "Chofer quitado" : "Equipo quitado");
}
/** FB-349: equipo que maneja el chofer del fletero */
export async function asignarEquipoChoferAccion(choferId: number, proveedorId: number, f: FormData) {
  const u = await requerirPermiso("proveedores.editar");
  volver(proveedorId, await asignarEquipoChoferFletero(choferId, String(f.get("equipoId") ?? ""), u.id), "Equipo del chofer guardado");
}
