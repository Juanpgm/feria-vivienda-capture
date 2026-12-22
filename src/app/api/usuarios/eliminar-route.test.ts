import { beforeEach, describe, expect, it, vi } from "vitest";

// Order of the effects matters: the audit entry first, then the access, then the data.
const pasos = vi.hoisted(() => [] as string[]);
const deleteUser = vi.fn();
vi.mock("@/shared/firebase/admin", () => ({ adminAuth: () => ({ deleteUser }) }));
const requireSesion = vi.fn();
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("@/modules/auth/server/sesion", async (orig) => ({ ...(await orig<object>()), requireSesion: (r: string) => requireSesion(r) }));
const obtenerUsuario = vi.fn();
const auditarEliminacion = vi.fn();
const borrarUsuario = vi.fn();
vi.mock("@/modules/auth/server/usuarios.repo", () => ({
  obtenerUsuario: (u: string) => obtenerUsuario(u),
  auditarEliminacion: (...a: unknown[]) => auditarEliminacion(...a),
  borrarUsuario: (...a: unknown[]) => borrarUsuario(...a),
}));
const borrarObjeto = vi.fn();
vi.mock("@/shared/s3", () => ({ borrarObjeto: (k: string) => borrarObjeto(k) }));

import { SesionError } from "@/modules/auth/server/sesion";
import { POST } from "./[uid]/eliminar/route";

const MOTIVO = "Cuenta de prueba";
const llamar = (uid = "u1", body: unknown = { motivo: MOTIVO }) => POST(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ uid }) });
const actor = (rol: string, uid = "act") => requireSesion.mockResolvedValue({ uid, correo: `${uid}@cali.gov.co`, rol, aprobado: true });
const cuenta = (rol: string, extra: object = {}) => ({ rol, nombre: "Pat", correo: "p@x.co", esta_aprobado: true, ...extra });
const nadaPaso = () => expect(pasos).toEqual([]);

describe("POST /api/usuarios/[uid]/eliminar", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    pasos.length = 0;
    auditarEliminacion.mockImplementation(async () => void pasos.push("auditoria"));
    deleteUser.mockImplementation(async () => void pasos.push("acceso"));
    borrarUsuario.mockImplementation(async () => void pasos.push("datos"));
    borrarObjeto.mockImplementation(async (k: string) => void pasos.push(k));
  });

  it("deletes an approved account: audit, access, data and its identity document; the signature stays for the visits already signed", async () => {
    actor("admin");
    const u = cuenta("usuario", { firma_key: "inspectores/u1/firma.png", cedula_key: "inspectores/u1/cedula" });
    obtenerUsuario.mockResolvedValue(u);
    expect((await llamar("u1", { motivo: `  ${MOTIVO} ` })).status).toBe(200);
    expect(pasos).toEqual(["auditoria", "acceso", "datos", "inspectores/u1/cedula"]);
    expect(auditarEliminacion).toHaveBeenCalledWith("u1", u, { uid: "act", correo: "act@cali.gov.co" }, MOTIVO);
    expect(deleteUser).toHaveBeenCalledWith("u1");
    expect(borrarUsuario).toHaveBeenCalledWith("u1");
  });

  it("an admin deletes usuario and inspector only; a superadmin, any role", async () => {
    actor("admin");
    for (const rol of ["admin", "superadmin"]) {
      obtenerUsuario.mockResolvedValue(cuenta(rol));
      expect((await llamar()).status, rol).toBe(403);
    }
    nadaPaso();
    obtenerUsuario.mockResolvedValue(cuenta("inspector"));
    expect((await llamar()).status).toBe(200);
    actor("superadmin");
    obtenerUsuario.mockResolvedValue(cuenta("superadmin"));
    expect((await llamar()).status).toBe(200);
  });

  it("nobody deletes their own account, not even a superadmin", async () => {
    actor("superadmin", "yo");
    obtenerUsuario.mockResolvedValue(cuenta("superadmin"));
    expect((await llamar("yo")).status).toBe(403);
    nadaPaso();
  });

  it("a plain usuario is stopped by the session gate", async () => {
    requireSesion.mockRejectedValue(new SesionError(403, "No tiene permisos"));
    expect((await llamar()).status).toBe(403);
    expect(requireSesion).toHaveBeenCalledWith("admin");
    nadaPaso();
  });

  it("404 for an unknown account; 409 for one not approved (deleting a refused one would let it register again)", async () => {
    actor("superadmin");
    obtenerUsuario.mockResolvedValue(null);
    expect((await llamar()).status).toBe(404);
    obtenerUsuario.mockResolvedValue(cuenta("usuario", { esta_aprobado: false, estado: "rechazado" }));
    expect((await llamar()).status).toBe(409);
    nadaPaso();
  });

  it("asks for a reason of at least 10 characters", async () => {
    actor("superadmin");
    obtenerUsuario.mockResolvedValue(cuenta("usuario"));
    for (const body of [{}, { motivo: "   corto   " }, { motivo: "x".repeat(201) }]) expect((await llamar("u1", body)).status).toBe(422);
    nadaPaso();
  });

  it("without the audit entry nothing is deleted, and the data stays while the access could not be removed", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => undefined);
    actor("superadmin");
    obtenerUsuario.mockResolvedValue(cuenta("usuario"));
    auditarEliminacion.mockRejectedValueOnce(new Error("sin red"));
    expect((await llamar()).status).toBe(500);
    nadaPaso();
    deleteUser.mockRejectedValueOnce(new Error("sin red"));
    expect((await llamar()).status).toBe(500);
    expect(borrarUsuario).not.toHaveBeenCalled();
    consola.mockRestore();
  });

  it("a retry finishes a deletion that stopped halfway, and a file that cannot be removed does not fail it", async () => {
    actor("superadmin");
    obtenerUsuario.mockResolvedValue(cuenta("usuario", { cedula_key: "inspectores/u1/cedula" }));
    deleteUser.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "auth/user-not-found" }));
    borrarObjeto.mockRejectedValueOnce(new Error("s3"));
    expect((await llamar()).status).toBe(200);
    expect(borrarUsuario).toHaveBeenCalledWith("u1");
  });
});
