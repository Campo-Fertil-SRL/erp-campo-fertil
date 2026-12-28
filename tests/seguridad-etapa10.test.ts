import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync, mkdtempSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "@/lib/db";
import { iniciarSesion, cambiarPasswordPropia, cerrarOtrasSesiones, validarToken, reiniciarLimiteIp, MAX_FALLOS_IP, hashPassword } from "@/lib/auth-core";
import { NOMBRE_BACKUP, estadoBackups, evaluarBackups, leerEstadoAutomatico } from "@/lib/backups";
import { whereAuditoria, nombreOperacion } from "@/lib/auditoria-consulta";
import configuracion from "../next.config";
import { limpiar } from "./helpers";

/** Todos los archivos de un directorio (recursivo). */
const archivos = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = path.join(dir, n); return statSync(p).isDirectory() ? archivos(p) : [p]; });

describe("protección de acciones y endpoints (revisión automática del código)", () => {
  it("cada acción de servidor verifica sesión o permiso antes de actuar", () => {
    const acciones = archivos("src/app").filter((f) => f.endsWith(".ts") && readFileSync(f, "utf8").startsWith('"use server"'));
    expect(acciones.length).toBeGreaterThan(10);
    const sinControl: string[] = [];
    for (const f of acciones) {
      if (f.includes(path.join("app", "login"))) continue; // login/logout: públicas por definición
      const src = readFileSync(f, "utf8");
      // Funciones auxiliares del archivo que exigen permiso (ej. intentar(), alta())
      const auxiliares = [...src.matchAll(/(?:^|\n)(?:async )?function (\w+)[^]*?\n}/g)].filter((m) => /requerir(Permiso|Usuario)/.test(m[0])).map((m) => m[1]);
      const partes = src.split(/\nexport async function /).slice(1);
      for (const p of partes) {
        const nombre = p.slice(0, p.indexOf("("));
        const cuerpo = p.split(/\n}\n/)[0];
        // Válido: requerirPermiso/requerirUsuario, o sesión + permiso explícitos (acciones que también puede hacer el chofer sobre lo suyo)
        const protegida = /requerir(Permiso|Usuario)/.test(cuerpo) || (/obtenerUsuario\(\)/.test(cuerpo) && /tienePermiso\(/.test(cuerpo)) || auxiliares.some((a) => new RegExp(`\\b${a}\\(`).test(cuerpo));
        if (!protegida) sinControl.push(`${f}: ${nombre}`);
      }
    }
    expect(sinControl).toEqual([]);
  });

  it("cada endpoint de /api exige usuario y permiso (salvo el chequeo de salud)", () => {
    const rutas = archivos("src/app/api").filter((f) => f.endsWith("route.ts") && !f.includes("salud"));
    expect(rutas.length).toBeGreaterThan(8);
    for (const f of rutas) {
      const src = readFileSync(f, "utf8");
      // FB-453: las tareas programadas las llama Vercel (sin usuario): exigen el secreto CRON_SECRET
      if (f.includes("api/cron/")) { expect(src, f).toMatch(/if \(!autorizadoCron\(req\)\) return .*status: 401/); continue; }
      expect(src, f).toMatch(/obtenerUsuario\(\)/);
      // FB-286: el aviso de actualización lo ve cualquier usuario con sesión (no expone datos)
      if (!f.includes("api/aviso")) expect(src, f).toMatch(/tienePermiso\(/);
      expect(src, f).toMatch(/status: 401/);
    }
  });

  it("encabezados de seguridad del navegador", async () => {
    const h = (await configuracion.headers!())[0].headers;
    const valor = (k: string) => h.find((x) => x.key === k)?.value ?? "";
    expect(valor("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(valor("Content-Security-Policy")).toContain("object-src 'none'");
    expect(valor("X-Frame-Options")).toBe("DENY");
    expect(valor("X-Content-Type-Options")).toBe("nosniff");
    expect(valor("Permissions-Policy")).toContain("camera=()");
    expect(configuracion.poweredByHeader).toBe(false);
  });
});

describe("sesiones y contraseñas", () => {
  let uid = 0;
  beforeEach(async () => {
    await limpiar();
    reiniciarLimiteIp();
    const rol = await prisma.rol.findUniqueOrThrow({ where: { codigo: "CONSULTA" } });
    uid = (await prisma.usuario.create({ data: { nombre: "Ana", email: "ana@x.com", rolId: rol.id, passwordHash: await hashPassword("Clave1234") } })).id;
  });

  it("limita los intentos fallidos por conexión (aunque se prueben emails distintos)", async () => {
    for (let i = 0; i < MAX_FALLOS_IP; i++) expect((await iniciarSesion(`nadie${i}@x.com`, "x", { ip: "10.0.0.9" })).ok).toBe(false);
    const bloqueada = await iniciarSesion("ana@x.com", "Clave1234", { ip: "10.0.0.9" });
    expect(bloqueada.ok).toBe(false);
    expect(!bloqueada.ok && bloqueada.error).toMatch(/Demasiados intentos/);
    expect((await iniciarSesion("ana@x.com", "Clave1234", { ip: "10.0.0.10" })).ok).toBe(true);
  });

  it("registra los ingresos fallidos en la auditoría (sin la contraseña)", async () => {
    await iniciarSesion("ana@x.com", "incorrecta", { ip: "10.0.0.1" });
    const a = await prisma.auditoria.findFirstOrThrow({ where: { operacion: "LOGIN_FALLIDO" } });
    expect(a.usuarioId).toBe(uid);
    expect(JSON.stringify(a)).not.toContain("incorrecta");
  });

  it("cambio de la propia contraseña: valida y cierra las otras sesiones", async () => {
    const s1 = await iniciarSesion("ana@x.com", "Clave1234");
    const s2 = await iniciarSesion("ana@x.com", "Clave1234");
    if (!s1.ok || !s2.ok) throw new Error("login");
    expect(await cambiarPasswordPropia(uid, s1.token, "mala", "Nueva12345", "Nueva12345")).toMatchObject({ ok: false, errores: { actual: expect.any(String) } });
    expect(await cambiarPasswordPropia(uid, s1.token, "Clave1234", "corta", "corta")).toMatchObject({ ok: false, errores: { nueva: expect.any(String) } });
    expect(await cambiarPasswordPropia(uid, s1.token, "Clave1234", "Nueva12345", "Otra12345")).toMatchObject({ ok: false, errores: { repetida: expect.any(String) } });
    expect(await cambiarPasswordPropia(uid, s1.token, "Clave1234", "Clave1234", "Clave1234")).toMatchObject({ ok: false });
    expect(await cambiarPasswordPropia(uid, s1.token, "Clave1234", "Nueva12345", "Nueva12345")).toEqual({ ok: true });
    expect(await validarToken(s1.token)).not.toBeNull();
    expect(await validarToken(s2.token)).toBeNull();
    expect((await iniciarSesion("ana@x.com", "Clave1234")).ok).toBe(false);
    expect((await iniciarSesion("ana@x.com", "Nueva12345")).ok).toBe(true);
    expect(await prisma.auditoria.count({ where: { operacion: "CAMBIO_CLAVE", usuarioId: uid } })).toBe(1);
  });

  it("cerrar las otras sesiones conserva la actual", async () => {
    const s = await Promise.all([1, 2, 3].map(() => iniciarSesion("ana@x.com", "Clave1234")));
    const tokens = s.map((x) => (x.ok ? x.token : ""));
    expect(await cerrarOtrasSesiones(uid, tokens[0])).toBe(2);
    expect(await validarToken(tokens[0])).not.toBeNull();
    expect(await validarToken(tokens[1])).toBeNull();
  });
});

describe("backups", () => {
  const h = (horas: number) => new Date(Date.now() - horas * 3600000);
  it("solo acepta nombres de backup generados por el ERP", () => {
    expect(["erp_auto_2026-09-27_0258.sql", "erp_backup_2026-09-25_2339.sql", "erp_pre_actualizacion_2026-09-25_2342_2.sql"].every((n) => NOMBRE_BACKUP.test(n))).toBe(true);
    expect(["../.env", "erp_auto_2026-09-27_0258.sql/../../x", "otro.sql", "erp_auto_x.sql", ".env"].some((n) => NOMBRE_BACKUP.test(n))).toBe(false);
  });
  it("lee el estado del backup automático y evalúa la situación", () => {
    const auto = leerEstadoAutomatico("resultado=ok\r\nfecha=2026-09-27T02:59:08Z\narchivo=erp_auto_2026-09-27_0259.sql\nmensaje=Backup verificado (1.6M)\ncada_horas=24\nconservar=14\ncopia_externa=si\n");
    expect(auto).toMatchObject({ resultado: "ok", cadaHoras: 24, conservar: 14, copiaExterna: true });
    expect(leerEstadoAutomatico("basura")).toBeNull();
    const reciente = [{ nombre: "a", tipo: "auto" as const, bytes: 10, fecha: h(3) }];
    expect(evaluarBackups(reciente, auto).ok).toBe(true);
    expect(evaluarBackups([], auto).problemas[0].nivel).toBe("critica");
    expect(evaluarBackups([{ ...reciente[0], fecha: h(72) }], auto).problemas.map((p) => p.nivel)).toEqual(["alta"]);
    expect(evaluarBackups(reciente, { ...auto!, resultado: "error", mensaje: "sin espacio" }).problemas[0].texto).toContain("sin espacio");
    expect(evaluarBackups(reciente, null).problemas.map((p) => p.nivel)).toEqual(["info"]);
  });
  it("lista la carpeta (más reciente primero) ignorando otros archivos", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "bk-"));
    for (const [n, horas] of [["erp_backup_2026-09-01_1000.sql", 48], ["erp_auto_2026-09-02_1000.sql", 1], ["notas.txt", 0]] as const) {
      writeFileSync(path.join(dir, n), "x".repeat(2000));
      utimesSync(path.join(dir, n), h(horas), h(horas));
    }
    writeFileSync(path.join(dir, "estado-backup-automatico.txt"), "resultado=ok\nfecha=2026-09-02T10:00:00Z\narchivo=erp_auto_2026-09-02_1000.sql\nmensaje=ok\n");
    process.env.BACKUPS_DIR = dir;
    try {
      const e = await estadoBackups();
      if (!e.disponible) throw new Error("no disponible");
      expect(e.archivos.map((a) => [a.nombre, a.tipo])).toEqual([["erp_auto_2026-09-02_1000.sql", "auto"], ["erp_backup_2026-09-01_1000.sql", "backup"]]);
      expect(e.ok).toBe(true);
      process.env.BACKUPS_DIR = path.join(dir, "no-existe");
      expect((await estadoBackups()).disponible).toBe(false);
    } finally { delete process.env.BACKUPS_DIR; }
  });
});

describe("consulta de auditoría", () => {
  it("filtros por fecha (día completo en hora argentina), usuario y seguridad", () => {
    const w = whereAuditoria({ desde: "2026-09-01", hasta: "2026-09-30", usuario: "3", seguridad: "1" });
    expect(w.fecha).toEqual({ gte: new Date("2026-09-01T03:00:00Z"), lt: new Date("2026-10-01T03:00:00Z") });
    expect(w.usuarioId).toBe(3);
    expect(w.operacion).toMatchObject({ in: expect.arrayContaining(["LOGIN_FALLIDO", "DESCARGAR_BACKUP"]) });
    expect(whereAuditoria({ desde: "x'; drop", usuario: "abc" })).toEqual({});
    expect([nombreOperacion("LOGIN_FALLIDO"), nombreOperacion("TRANSFERENCIA_STOCK")]).toEqual(["Ingreso fallido", "Transferencia stock"]);
  });
});
