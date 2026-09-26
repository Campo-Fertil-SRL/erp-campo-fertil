import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { permisosEfectivos, iniciarSesion, validarToken } from "@/lib/auth-core";
import { crearUsuario, guardarPermisosUsuario } from "@/lib/usuarios";
import { modulosConItems, todosLosPermisos } from "@/lib/permisos-catalogo";
import { limpiar, adminId } from "./helpers";

beforeEach(limpiar);

describe("permisos efectivos", () => {
  it("rol + concedidos − denegados; el Administrador no admite excepciones", () => {
    const rol = ["clientes.ver", "clientes.crear"];
    const propios = [{ codigo: "viajes.ver", tipo: "CONCEDER" }, { codigo: "clientes.crear", tipo: "DENEGAR" }];
    expect(permisosEfectivos("LOGISTICA", rol, propios).sort()).toEqual(["clientes.ver", "viajes.ver"]);
    expect(permisosEfectivos("ADMINISTRADOR", rol, propios)).toEqual(rol);
  });
  it("módulos con ítems cubren todo el catálogo", () => {
    const m = modulosConItems();
    expect(m[0].nombre).toBe("General");
    expect(m.flatMap((x) => x.items.flatMap((i) => i.acciones.map((a) => `${i.codigo}.${a}`))).sort()).toEqual(todosLosPermisos().sort());
  });
});

describe("permisos por usuario", () => {
  it("guarda solo las diferencias con el rol y se aplican al iniciar sesión", async () => {
    const actor = await adminId();
    const rol = await prisma.rol.findUniqueOrThrow({ where: { codigo: "CONSULTA" } });
    const c = await crearUsuario({ nombre: "Ana", email: "ana@x.com", rolId: rol.id, password: "Clave1234" }, actor);
    if (!c.ok) throw new Error();
    const delRol = (await prisma.rolPermiso.findMany({ where: { rolId: rol.id }, include: { permiso: true } })).map((p) => p.permiso.codigo);
    // Agrega crear clientes y quita ver campos
    const elegidos = [...delRol.filter((p) => p !== "campos.ver"), "clientes.crear"];
    expect(await guardarPermisosUsuario(c.id, elegidos, actor)).toBe(2);
    const s = await iniciarSesion("ana@x.com", "Clave1234");
    if (!s.ok) throw new Error();
    const u = await validarToken(s.token);
    expect(u?.permisos).toContain("clientes.crear");
    expect(u?.permisos).not.toContain("campos.ver");
    expect(u?.permisos).toContain("clientes.ver");
    // Volver al rol: sin excepciones
    expect(await guardarPermisosUsuario(c.id, delRol, actor)).toBe(0);
    expect(await prisma.usuarioPermiso.count({ where: { usuarioId: c.id } })).toBe(0);
    expect(await prisma.auditoria.count({ where: { modulo: "usuarios", operacion: "PERMISOS" } })).toBe(2);
  });
  it("no permite modificar los propios permisos ni los de un Administrador", async () => {
    const actor = await adminId();
    await expect(guardarPermisosUsuario(actor, [], actor)).rejects.toThrow(/propios/);
    const rolAdmin = await prisma.rol.findUniqueOrThrow({ where: { codigo: "ADMINISTRADOR" } });
    const otro = await crearUsuario({ nombre: "B", email: "b@x.com", rolId: rolAdmin.id, password: "Clave1234" }, actor);
    if (!otro.ok) throw new Error();
    await expect(guardarPermisosUsuario(otro.id, [], actor)).rejects.toThrow(/Administrador/);
  });
});
