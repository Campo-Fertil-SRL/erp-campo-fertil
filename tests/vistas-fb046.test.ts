import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { limpiar, adminId } from "./helpers";

// vistasPantalla redirige a la vista preferida: en la prueba se captura la dirección
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); } }));
const { configValida, eliminarVista, fijarPreferida, guardarVista, vistasPantalla } = await import("@/lib/vistas");

const cfg = { columnas: ["numero", "fecha", "importe"], orden: { col: "importe", dir: "desc" }, filtros: { estado: "FINALIZADO" } };
const usuario = (id: number, permisos: string[] = []) => ({ id, nombre: "x", email: "x", rolId: 1, rol: "x", permisos, debeCambiarPassword: false }) as never;

describe("vistas guardadas de los listados (FB-046)", () => {
  let admin = 0, otro = 0;
  beforeEach(async () => {
    await limpiar(); admin = await adminId();
    const rol = await prisma.rol.findFirstOrThrow();
    otro = (await prisma.usuario.create({ data: { nombre: "Otro", email: `otro${Date.now()}@x.com`, passwordHash: "x", rolId: rol.id } })).id;
  });

  it("valida la configuración y descarta lo que no es un filtro", () => {
    expect(configValida({ columnas: ["a"], orden: { col: "a", dir: "raro" }, filtros: { estado: "X", vista: "3", pagina: "2", n: 5 } })).toEqual({ columnas: ["a"], orden: null, filtros: { estado: "X" } });
    expect(configValida({ columnas: "a" })).toBeNull();
  });

  it("cada usuario guarda las suyas; abre con la preferida; no se repite el nombre", async () => {
    const yo = usuario(admin);
    const id = await guardarVista(yo, { pantalla: "viajes", nombre: "Finalizados", config: cfg, compartida: false, preferida: true });
    await expect(guardarVista(yo, { pantalla: "viajes", nombre: "Finalizados", config: cfg, compartida: false, preferida: false })).rejects.toThrow(/Ya tenés/);
    // Entrar sin filtros lleva a la preferida con sus filtros
    await expect(vistasPantalla(yo, "viajes", {}, "/viajes")).rejects.toThrow(`REDIRECT:/viajes?estado=FINALIZADO&vista=${id}`);
    const d = await vistasPantalla(yo, "viajes", { estado: "FINALIZADO", vista: String(id) }, "/viajes");
    expect([d.activa, d.preferida, d.vistas.map((v) => v.nombre), d.filtros]).toEqual([id, id, ["Finalizados"], { estado: "FINALIZADO" }]);
    // Otro usuario no la ve ni la puede borrar
    expect((await vistasPantalla(usuario(otro), "viajes", { vista: "0" }, "/viajes")).vistas).toHaveLength(0);
    await expect(eliminarVista(usuario(otro), id)).rejects.toThrow(/Solo quien la creó/);
    // Quitar la preferida: entra con la predeterminada
    await fijarPreferida(yo, "viajes", null);
    expect((await vistasPantalla(yo, "viajes", {}, "/viajes")).activa).toBeNull();
  });

  it("compartir requiere permiso; la compartida la ven todos y queda auditada", async () => {
    await expect(guardarVista(usuario(otro), { pantalla: "viajes", nombre: "Para todos", config: cfg, compartida: true, preferida: false })).rejects.toThrow(/permiso/);
    const id = await guardarVista(usuario(admin, ["configuracion.configurar"]), { pantalla: "viajes", nombre: "Para todos", config: cfg, compartida: true, preferida: false });
    const v = await vistasPantalla(usuario(otro), "viajes", { vista: String(id) }, "/viajes");
    expect(v.vistas.map((x) => [x.nombre, x.compartida, x.propia])).toEqual([["Para todos", true, false]]);
    await fijarPreferida(usuario(otro), "viajes", id);
    expect(await prisma.auditoria.count({ where: { modulo: "vistas" } })).toBe(1);
    await eliminarVista(usuario(admin), id);
    expect(await prisma.vistaPreferida.count()).toBe(0); // se borra en cascada
  });

  it("los parámetros fijos de la pantalla (solapa de Flota) no impiden abrir la preferida", async () => {
    const yo = usuario(admin);
    const id = await guardarVista(yo, { pantalla: "entidad:camiones", nombre: "Mía", config: { columnas: ["patente"], orden: null, filtros: { estado: "todos" } }, compartida: false, preferida: true });
    await expect(vistasPantalla(yo, "entidad:camiones", { solapa: "vehiculos" }, "/flota", { solapa: "vehiculos" })).rejects.toThrow(`REDIRECT:/flota?estado=todos&solapa=vehiculos&vista=${id}`);
  });
});
