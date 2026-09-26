import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { iniciarSesion, validarToken, cerrarSesionToken, MAX_INTENTOS, tienePermiso } from "@/lib/auth-core";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { crear, actualizar, cambiarActivo, listar } from "@/lib/entidades/servicio";
import { cambiarEstadoEquipo } from "@/lib/flota/estados";
import { crearUsuario, actualizarUsuario, guardarPermisosRol } from "@/lib/usuarios";
import { limpiar, adminId } from "./helpers";

const def = (s: string) => obtenerEntidad(s)!;

beforeEach(limpiar);

describe("autenticación", () => {
  it("login correcto crea sesión con permisos; logout la invalida", async () => {
    const r = await iniciarSesion("ADMIN@erp.local ", "Admin1234!");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const u = await validarToken(r.token);
    expect(u?.rolCodigo).toBe("ADMINISTRADOR");
    expect(tienePermiso(u, "clientes.crear")).toBe(true);
    // el token no se guarda en claro
    expect(await prisma.sesion.count({ where: { tokenHash: r.token } })).toBe(0);
    await cerrarSesionToken(r.token);
    expect(await validarToken(r.token)).toBeNull();
  });

  it("bloquea tras intentos fallidos y no revela si el email existe", async () => {
    const noExiste = await iniciarSesion("nadie@x.com", "x");
    for (let i = 0; i < MAX_INTENTOS - 1; i++) expect((await iniciarSesion("admin@erp.local", "mala")).ok).toBe(false);
    const ultimo = await iniciarSesion("admin@erp.local", "mala");
    expect(!noExiste.ok && !ultimo.ok && noExiste.error === ultimo.error).toBe(true);
    const bloqueado = await iniciarSesion("admin@erp.local", "Admin1234!");
    expect(bloqueado.ok).toBe(false);
    if (!bloqueado.ok) expect(bloqueado.error).toMatch(/bloqueado/);
  });

  it("usuario inactivo no puede ingresar", async () => {
    const actor = await adminId();
    const rol = await prisma.rol.findUniqueOrThrow({ where: { codigo: "CONSULTA" } });
    const c = await crearUsuario({ nombre: "C", email: "c@x.com", rolId: rol.id, password: "Clave1234" }, actor);
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    const s = await iniciarSesion("c@x.com", "Clave1234");
    await actualizarUsuario(c.id, { nombre: "C", rolId: rol.id, activo: false }, actor);
    if (s.ok) expect(await validarToken(s.token)).toBeNull(); // sesiones cerradas al desactivar
    expect((await iniciarSesion("c@x.com", "Clave1234")).ok).toBe(false);
  });
});

describe("usuarios y roles", () => {
  it("no permite dejar el sistema sin administradores ni autodesactivarse", async () => {
    const actor = await adminId();
    const rolAdmin = await prisma.rol.findUniqueOrThrow({ where: { codigo: "ADMINISTRADOR" } });
    const r = await actualizarUsuario(actor, { nombre: "Admin", rolId: rolAdmin.id, activo: false }, actor);
    expect(r.ok).toBe(false);
  });
  it("valida contraseña segura y email único", async () => {
    const actor = await adminId();
    const rol = await prisma.rol.findUniqueOrThrow({ where: { codigo: "CONSULTA" } });
    const r = await crearUsuario({ nombre: "X", email: "admin@erp.local", rolId: rol.id, password: "corta" }, actor);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errores.email).toBeDefined();
      expect(r.errores.password).toBeDefined();
    }
  });
  it("el rol Administrador no se puede editar; otros roles sí, con auditoría", async () => {
    const actor = await adminId();
    const admin = await prisma.rol.findUniqueOrThrow({ where: { codigo: "ADMINISTRADOR" } });
    await expect(guardarPermisosRol(admin.id, [], actor)).rejects.toThrow();
    const chofer = await prisma.rol.findUniqueOrThrow({ where: { codigo: "CHOFER" } });
    await guardarPermisosRol(chofer.id, ["dashboard.ver", "inexistente.ver"], actor);
    const permisos = await prisma.rolPermiso.findMany({ where: { rolId: chofer.id }, include: { permiso: true } });
    expect(permisos.map((p) => p.permiso.codigo)).toEqual(["dashboard.ver"]);
    expect(await prisma.auditoria.count({ where: { modulo: "roles", operacion: "PERMISOS" } })).toBe(1);
  });
});

describe("ABM genérico", () => {
  it("crea, edita (auditando solo diferencias), desactiva y lista", async () => {
    const actor = await adminId();
    const r = await crear(def("clientes"), { razonSocial: "Acopio SA", cuit: "30-71234567-1", provincia: "Santa Fe" }, actor);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const cli = await prisma.cliente.findUniqueOrThrow({ where: { id: r.id } });
    expect(cli.cuit).toBe("30712345671");
    const e = await actualizar(def("clientes"), r.id, { razonSocial: "Acopio SA", cuit: "30712345671", provincia: "Córdoba" }, actor);
    expect(e.ok).toBe(true);
    const aud = await prisma.auditoria.findFirstOrThrow({ where: { modulo: "clientes", operacion: "EDITAR" } });
    expect(aud.antes).toEqual({ provincia: "Santa Fe" });
    expect(aud.despues).toEqual({ provincia: "Córdoba" });
    await cambiarActivo(def("clientes"), r.id, false, actor);
    expect((await listar(def("clientes"), {})).total).toBe(0);
    expect((await listar(def("clientes"), { estado: "inactivos" })).total).toBe(1);
    expect(await prisma.cliente.count()).toBe(1); // nunca se borra físicamente
  });

  it("CUIT duplicado devuelve error en el campo", async () => {
    const actor = await adminId();
    await crear(def("clientes"), { razonSocial: "A", cuit: "30712345671" }, actor);
    const r = await crear(def("clientes"), { razonSocial: "B", cuit: "30-71234567-1" }, actor);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.cuit).toMatch(/Ya existe/);
  });

  it("lote con nombre repetido en el mismo campo se rechaza; en otro campo se permite", async () => {
    const actor = await adminId();
    const c1 = await crear(def("campos"), { nombre: "Norte", superficieTotal: "500", tenencia: "PROPIO" }, actor);
    const c2 = await crear(def("campos"), { nombre: "Sur", superficieTotal: "500", tenencia: "PROPIO" }, actor);
    if (!c1.ok || !c2.ok) throw new Error("campos");
    expect((await crear(def("lotes"), { campoId: String(c1.id), nombre: "L1", superficie: "100" }, actor)).ok).toBe(true);
    const dup = await crear(def("lotes"), { campoId: String(c1.id), nombre: "L1", superficie: "50" }, actor);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.errores.nombre).toBeDefined();
    expect((await crear(def("lotes"), { campoId: String(c2.id), nombre: "L1", superficie: "50" }, actor)).ok).toBe(true);
  });

  it("no acepta relaciones fuera de su filtro (tipo de acoplado en un camión, campo inactivo)", async () => {
    const actor = await adminId();
    const tolva = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Semirremolque tolva" } });
    const disp = await prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: "Disponible" } });
    const r = await crear(def("camiones"), { interno: "C1", patente: "AB123CD", marca: "Scania", modelo: "R450", anio: "2019", tipoId: String(tolva.id), estadoId: String(disp.id) }, actor);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.tipoId).toBeDefined();
    const c = await crear(def("campos"), { nombre: "Viejo", superficieTotal: "10", tenencia: "PROPIO" }, actor);
    if (!c.ok) throw new Error();
    await cambiarActivo(def("campos"), c.id, false, actor);
    const l = await crear(def("lotes"), { campoId: String(c.id), nombre: "L", superficie: "5" }, actor);
    expect(l.ok).toBe(false);
  });
});

describe("estados de equipos", () => {
  it("el alta abre el historial y cada cambio cierra el tramo anterior", async () => {
    const actor = await adminId();
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const [disp, mant] = await Promise.all(["Disponible", "Mantenimiento"].map((n) => prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: n } })));
    const r = await crear(def("camiones"), { interno: "C1", patente: "AB123CD", marca: "Scania", modelo: "R450", anio: "2019", tipoId: String(tipo.id), estadoId: String(disp.id) }, actor);
    if (!r.ok) throw new Error(JSON.stringify(r.errores));
    const equipo = await prisma.equipo.findUniqueOrThrow({ where: { id: r.id } });
    expect(equipo.categoria).toBe("CAMION");
    await cambiarEstadoEquipo({ equipoId: r.id, estadoId: mant.id, motivo: "Service", usuarioId: actor });
    await expect(cambiarEstadoEquipo({ equipoId: r.id, estadoId: mant.id, motivo: null, usuarioId: actor })).rejects.toThrow(/ya está/);
    const h = await prisma.historialEstadoEquipo.findMany({ where: { equipoId: r.id }, orderBy: { id: "asc" } });
    expect(h).toHaveLength(2);
    expect(h[0].hasta).not.toBeNull();
    expect(h[1].hasta).toBeNull();
    expect(h[1].motivo).toBe("Service");
    expect((await prisma.equipo.findUniqueOrThrow({ where: { id: r.id } })).estadoId).toBe(mant.id);
  });

  it("la edición del camión no puede cambiar su estado (solo por historial)", async () => {
    const actor = await adminId();
    const tipo = await prisma.tipoEquipo.findUniqueOrThrow({ where: { nombre: "Camión tractor" } });
    const [disp, mant] = await Promise.all(["Disponible", "Mantenimiento"].map((n) => prisma.estadoEquipo.findUniqueOrThrow({ where: { nombre: n } })));
    const r = await crear(def("camiones"), { interno: "C1", patente: "AB123CD", marca: "Scania", modelo: "R450", anio: "2019", tipoId: String(tipo.id), estadoId: String(disp.id) }, actor);
    if (!r.ok) throw new Error();
    await actualizar(def("camiones"), r.id, { interno: "C1", patente: "AB123CD", marca: "Scania", modelo: "R450", anio: "2019", tipoId: String(tipo.id), estadoId: String(mant.id)}, actor);
    const e = await prisma.equipo.findUniqueOrThrow({ where: { id: r.id } });
    expect(e.estadoId).toBe(disp.id);
    expect(e.marca).toBe("Scania");
  });
});
