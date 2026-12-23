"use server";
// FB-285: certificado de ARCA por razón social (generar pedido, subir certificado, probar conexión).
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { auditar } from "@/lib/auditoria";
import { ambienteArca, cuitValido, generarPedido, guardarCertificado, soloDigitos, type Ambiente } from "@/lib/arca/config";
import { probarConexion } from "@/lib/arca/wscpe";
import { sucursalesUsadas } from "@/lib/arca/emitirCpe";
import { actividades } from "@/lib/arca/wslpg";

export type EstadoArca = { ok?: boolean; mensaje?: string } | undefined;

async function razon(id: number) {
  const r = await prisma.razonSocial.findUnique({ where: { id } });
  if (!r) throw new Error("La razón social no existe");
  if (!cuitValido(r.cuit ?? "")) throw new Error(`Cargale un CUIT válido a ${r.nombre} (Configuración → Razones sociales)`);
  return { ...r, cuit: soloDigitos(r.cuit) };
}

export async function accionArca(_p: EstadoArca, f: FormData): Promise<EstadoArca> {
  try {
    const u = await requerirPermiso("configuracion.configurar");
    const r = await razon(Number(f.get("razonSocialId")));
    const op = String(f.get("op"));
    // FB-466: certificado del ambiente de pruebas (homologación), para practicar la emisión sin validez
    const amb: Ambiente = f.get("amb") === "homologacion" ? "homologacion" : ambienteArca();
    const prueba = amb !== ambienteArca();
    let mensaje = "";
    if (op === "pedido") {
      await generarPedido(r.cuit, r.nombre, amb);
      mensaje = prueba ? "Pedido de pruebas generado. Descargalo y pegalo en WSASS (paso 2)." : "Pedido de certificado generado. Descargalo y subilo en ARCA (paso 2).";
    } else if (op === "certificado") {
      const a = f.get("archivo");
      if (!(a instanceof File) || !a.size) throw new Error("Elegí el archivo .crt que te dio ARCA");
      if (a.size > 20000) throw new Error("El archivo es demasiado grande para ser un certificado");
      await guardarCertificado(r.cuit, await a.text(), amb);
      mensaje = "Certificado cargado. Ahora tocá «Probar conexión».";
    } else if (op === "sucursal") {
      // FB-465: el número de sucursal con el que emite las cartas de porte. FB-472: una para las que salen de la planta
      // y otra para las que salen del campo como productor (Campo Fértil usa la 0)
      const leer = (k: string) => { const t = String(f.get(k) ?? "").trim(); return t === "" ? null : Number(t); };
      const n = leer("sucursalCpe"), c = leer("sucursalCpeCampo");
      for (const v of [n, c]) if (v !== null && (!Number.isInteger(v) || v < 0 || v > 99999)) throw new Error("La sucursal es un número de 0 a 99999");
      await prisma.razonSocial.update({ where: { id: r.id }, data: { sucursalCpe: n ?? 1, sucursalCpeCampo: c } });
      mensaje = `Las cartas de porte de ${r.nombre} se emiten con la sucursal ${n ?? 1} desde la planta y la ${c ?? n ?? 1} desde el campo.`;
    } else if (op === "sucursales") {
      // FB-468: qué sucursales ya usó en ARCA (con su último número de carta de porte)
      const x = await sucursalesUsadas(r.id);
      if (!x.ok) throw new Error(x.error);
      mensaje = x.usadas.length
        ? `En ARCA, ${r.nombre} emitió cartas de porte automotor con: ${x.usadas.map((s) => `sucursal ${s.sucursal} (la última es la N° ${s.sucursal}-${s.ultimo})`).join(", ")}. Escribí abajo la que quieras usar desde el sistema y tocá «Guardar sucursal».`
        : `ARCA no tiene cartas de porte automotor emitidas por ${r.nombre} con la${x.revisadas.length > 1 ? "s" : ""} sucursal${x.revisadas.length > 1 ? "es" : ""} ${x.revisadas.join(", ")}. Si nunca emitieron, usá la 1.`;
    } else if (op === "certificacion") {
      // FB-469: datos para la certificación de granos (WSLPG)
      const iibb = String(f.get("iibbCg") ?? "").replace(/\D/g, ""), pto = Number(String(f.get("ptoEmisionCg") ?? "").trim() || "1"), act = Number(String(f.get("actividadCg") ?? "").trim());
      if (!iibb || iibb.length > 15) throw new Error("Cargá el N° de ingresos brutos (solo números, hasta 15)");
      if (!Number.isInteger(pto) || pto < 1 || pto > 9999) throw new Error("El punto de emisión es un número de 1 a 9999");
      if (!Number.isInteger(act) || act < 1) throw new Error("Cargá el código de la actividad de depositario (tocá «Ver mis actividades en ARCA»)");
      await prisma.razonSocial.update({ where: { id: r.id }, data: { iibbCg: iibb, ptoEmisionCg: pto, actividadCg: act } });
      mensaje = `Datos de certificación de ${r.nombre} guardados.`;
    } else if (op === "actividades") {
      const l = await actividades(r.cuit);
      mensaje = l.length ? `Actividades de ${r.nombre} en ARCA (RUCA): ${l.map((a) => `${a.codigo} = ${a.descripcion}`).join(" · ")}. Para certificar se usa la de depositario (acopiador, planta…).` : `ARCA no tiene actividades del RUCA para ${r.nombre}: sin una actividad de depositario no se pueden emitir certificados.`;
    } else if (op === "probar") {
      const x = await probarConexion(r.cuit, amb);
      mensaje = prueba ? `Conexión con el ambiente de pruebas correcta (${x.granos} tipos de grano). Ya podés emitir cartas de porte de prueba desde la ficha del egreso o del ingreso.` : `Conexión con ARCA correcta (${x.granos} tipos de grano recibidos). Ya podés traer, emitir y confirmar cartas de porte.`;
    } else throw new Error("Operación desconocida");
    await auditar({ usuarioId: u.id, operacion: `ARCA_${op.toUpperCase()}`, modulo: "configuracion", despues: { razonSocial: r.nombre, cuit: r.cuit, ambiente: amb } });
    revalidatePath("/configuracion/arca");
    return { ok: true, mensaje };
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
}
