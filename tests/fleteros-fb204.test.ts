import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { actualizar, crear, listar } from "@/lib/entidades/servicio";
import { opcionesViaje } from "@/lib/viajes/consultas";
import { limpiar, adminId } from "./helpers";

let actor = 0;
beforeEach(async () => { await limpiar(); actor = await adminId(); });

describe("FB-204: fleteros aparte de los proveedores", () => {
  it("se cargan en Fleteros, no se listan en Proveedores y son los únicos que ofrece el viaje; se pueden pasar de una lista a la otra", async () => {
    const fle = obtenerEntidad("fleteros")!, prov = obtenerEntidad("proveedores")!;
    const f = await crear(fle, { razonSocial: "Transportes Pérez" }, actor);
    const p = await crear(prov, { razonSocial: "YPF" }, actor);
    if (!f.ok || !p.ok) throw new Error("no creó");
    const nombres = async (d: typeof fle) => (await listar(d, {})).filas.map((x) => x.razonSocial);
    expect(await nombres(fle)).toEqual(["Transportes Pérez"]);
    expect(await nombres(prov)).toEqual(["YPF"]);
    expect((await opcionesViaje()).transportistas.map((o) => o.etiqueta)).toEqual(["Transportes Pérez"]);

    expect(await actualizar(prov, p.id, { razonSocial: "YPF", esFletero: "true" }, actor)).toMatchObject({ ok: true });
    expect(await nombres(fle)).toEqual(["Transportes Pérez", "YPF"]);
    expect(await nombres(prov)).toEqual([]);
  });
});
