import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { iniciarSesion, validarToken } from "@/lib/auth-core";
import { crearUsuario } from "@/lib/usuarios";
import { avisoPendiente, cancelarAviso, cerradaPorActualizacion, conectadosAhora, olvidarAvisoEnCache, programarAviso } from "@/lib/conectados";
import { adminId, limpiar } from "./helpers";

describe("FB-286: conectados ahora y aviso de actualización", () => {
  let actor = 0;
  beforeEach(async () => {
    await limpiar();
    await prisma.avisoActualizacion.deleteMany({});
    await prisma.usuario.deleteMany({ where: { email: { in: ["ana@x.com", "beto@x.com"] } } });
    olvidarAvisoEnCache();
    actor = await adminId();
    const rol = await prisma.rol.findUniqueOrThrow({ where: { codigo: "CONSULTA" } });
    for (const [nombre, email] of [["Ana", "ana@x.com"], ["Beto", "beto@x.com"]]) {
      const c = await crearUsuario({ nombre, email, rolId: rol.id, password: "Clave1234" }, actor);
      if (!c.ok) throw new Error("no se creó el usuario");
    }
  });
  // Las demás pruebas corren en paralelo sobre la misma base: ningún aviso queda vigente al terminar
  afterEach(async () => { await prisma.avisoActualizacion.deleteMany({}); olvidarAvisoEnCache(); });
  const entrar = async (email: string, ua = "Mozilla/5.0 (Windows NT 10.0) Chrome/120") => {
    const s = await iniciarSesion(email, "Clave1234", { userAgent: ua });
    if (!s.ok) throw new Error(s.error);
    return s.token;
  };

  it("lista quién tiene el sistema abierto (una fila por usuario) y no los inactivos", async () => {
    const a1 = await entrar("ana@x.com"), a2 = await entrar("ana@x.com", "Mozilla/5.0 (iPhone) Safari/604"), b = await entrar("beto@x.com");
    await validarToken(a1); await validarToken(a2); await validarToken(b);
    let c = await conectadosAhora();
    expect(c.map((x) => [x.nombre, x.dispositivos])).toEqual([["Ana", 2], ["Beto", 1]]);
    expect(c[1].navegador).toBe("Chrome · Windows");
    // Beto deja de usarlo hace 5 minutos: ya no figura
    await prisma.sesion.updateMany({ where: { usuario: { email: "beto@x.com" } }, data: { ultimaActividad: new Date(Date.now() - 5 * 60000) } });
    c = await conectadosAhora();
    expect(c.map((x) => x.nombre)).toEqual(["Ana"]);
  });

  it("el aviso se muestra hasta la hora; a la hora se cierran las sesiones abiertas antes, salvo la de quien avisó", async () => {
    const ana = await entrar("ana@x.com"), beto = await entrar("beto@x.com");
    const anaId = (await prisma.usuario.findUniqueOrThrow({ where: { email: "ana@x.com" } })).id;
    const a = await programarAviso({ minutos: 60, mensaje: "Actualizamos", cerrarSesiones: true }, anaId);
    expect((await avisoPendiente())?.mensaje).toBe("Actualizamos");
    expect(await validarToken(beto)).not.toBeNull(); // todavía no es la hora
    const despues = new Date(a.hora.getTime() + 1000);
    expect(await avisoPendiente(despues)).toBeNull(); // pasada la hora ya no se muestra el cartel
    const sesiones = await prisma.sesion.findMany({ include: { usuario: true }, where: { usuario: { email: { in: ["ana@x.com", "beto@x.com"] } } } });
    const de = (email: string) => sesiones.find((x) => x.usuario.email === email)!;
    expect(await cerradaPorActualizacion(de("beto@x.com"), despues)).toBe(true); // se le cierra
    expect(await cerradaPorActualizacion(de("ana@x.com"), despues)).toBe(false); // quien avisó sigue
    expect(await cerradaPorActualizacion({ usuarioId: de("beto@x.com").usuarioId, creadoEn: despues }, new Date(despues.getTime() + 60000))).toBe(false); // vuelve a ingresar después
    void ana;
  });

  it("sin cerrar sesiones, o cancelado, nadie queda afuera", async () => {
    const beto = await entrar("beto@x.com");
    await programarAviso({ minutos: 0, mensaje: "Solo aviso", cerrarSesiones: false }, actor);
    expect(await validarToken(beto)).not.toBeNull(); // pasó la hora pero el aviso no cierra sesiones
    await programarAviso({ minutos: 10, mensaje: "Cerramos", cerrarSesiones: true }, actor);
    expect(await cancelarAviso(actor)).toBe(1);
    expect(await avisoPendiente()).toBeNull();
    expect(await validarToken(beto)).not.toBeNull();
    await expect(programarAviso({ minutos: 500, mensaje: "", cerrarSesiones: true }, actor)).rejects.toThrow(/minutos/);
  });
});
