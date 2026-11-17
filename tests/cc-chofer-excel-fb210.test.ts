import { beforeEach, describe, expect, it } from "vitest";
import { inflateRawSync } from "node:zlib";
import { prisma } from "@/lib/db";
import { crearAjuste } from "@/lib/choferes/cuentaCorriente";
import { xlsxCuentaCorriente } from "@/lib/choferes/excel";
import { limpiar, adminId } from "./helpers";

/** Saca el XML de la primera hoja del .xlsx (zip sin dependencias). */
function hoja1(buf: Buffer): string {
  let i = 0;
  while (i < buf.length - 30 && buf.readUInt32LE(i) === 0x04034b50) {
    const metodo = buf.readUInt16LE(i + 8), tam = buf.readUInt32LE(i + 18), largoNombre = buf.readUInt16LE(i + 26), extra = buf.readUInt16LE(i + 28);
    const nombre = buf.subarray(i + 30, i + 30 + largoNombre).toString();
    const datos = buf.subarray(i + 30 + largoNombre + extra, i + 30 + largoNombre + extra + tam);
    if (nombre === "xl/worksheets/sheet1.xml") return (metodo === 8 ? inflateRawSync(datos) : datos).toString();
    i += 30 + largoNombre + extra + tam;
  }
  return "";
}

let actor = 0;
beforeEach(async () => { await limpiar(); actor = await adminId(); });

describe("FB-210: cuenta corriente del chofer en Excel", () => {
  it("trae los movimientos con importes y saldo numéricos", async () => {
    const ch = await prisma.chofer.create({ data: { nombre: "Luis", apellido: "Gómez", dni: "20111222" } });
    await crearAjuste({ choferId: ch.id, fecha: new Date("2026-10-01"), tipo: "A_FAVOR", concepto: "Viático octubre", importe: "15000" }, actor);
    await crearAjuste({ choferId: ch.id, fecha: new Date("2026-10-05"), tipo: "EN_CONTRA", concepto: "Multa", importe: "2500.5" }, actor);
    const { xlsx, nombre } = await xlsxCuentaCorriente(ch.id, null, null, false);
    expect(nombre).toBe("cuenta-corriente-G-mez");
    const x = hoja1(xlsx);
    expect(x).toContain("Viático octubre");
    expect(x).toContain("Multa");
    expect(x).toMatch(/<v>15000<\/v>/);
    expect(x).toMatch(/<v>12499\.5<\/v>/); // saldo final
  });
});
