import { beforeEach, describe, expect, it, vi } from "vitest";

const requireSesion = vi.fn();
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("@/modules/auth/server/sesion", async (orig) => ({ ...(await orig<object>()), requireSesion: (r: string) => requireSesion(r) }));
const actualizarFirma = vi.fn();
const actualizarCedula = vi.fn();
const obtenerUsuario = vi.fn();
vi.mock("@/modules/auth/server/usuarios.repo", () => ({
  actualizarFirma: (...a: unknown[]) => actualizarFirma(...a),
  actualizarCedula: (...a: unknown[]) => actualizarCedula(...a),
  obtenerUsuario: (...a: unknown[]) => obtenerUsuario(...a),
}));
const guardarObjeto = vi.fn();
const leerObjeto = vi.fn();
vi.mock("@/shared/s3", () => ({ guardarObjeto: (...a: unknown[]) => guardarObjeto(...a), leerObjeto: (...a: unknown[]) => leerObjeto(...a) }));
vi.mock("@/shared/firebase/admin", () => ({ adminDb: vi.fn() }));

import { SesionError } from "@/modules/auth/server/sesion";
import * as cedula from "./cedula/route";
import * as firma from "./firma/route";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2];
const png = `data:image/png;base64,${Buffer.from(PNG).toString("base64")}`;
const guardarFirma = (f: unknown) => firma.POST(new Request("http://x", { method: "POST", body: JSON.stringify({ firma: f }) }));
const guardarCedula = (bytes: Uint8Array<ArrayBuffer>) => cedula.POST(new Request("http://x", { method: "POST", body: bytes }));
const como = (rol: string, uid = "u1") => requireSesion.mockResolvedValue({ uid, rol, correo: "i@x", aprobado: true });

beforeEach(() => {
  vi.resetAllMocks();
  obtenerUsuario.mockResolvedValue({});
});

describe("/api/cuenta/firma", () => {
  it("stores the PNG under inspectores/{uid}/firma.png and records the key, for every approved role", async () => {
    for (const rol of ["usuario", "inspector", "admin"]) {
      vi.clearAllMocks();
      como(rol);
      expect((await guardarFirma(png)).status).toBe(200);
      expect(requireSesion).toHaveBeenCalledWith("usuario");
      expect(guardarObjeto).toHaveBeenCalledWith("inspectores/u1/firma.png", expect.any(Uint8Array), "image/png");
      expect(actualizarFirma).toHaveBeenCalledWith("u1", "inspectores/u1/firma.png");
    }
  });

  it("a new signature never overwrites the previous one, which signed visits already show", async () => {
    como("inspector");
    obtenerUsuario.mockResolvedValue({ firma_key: "inspectores/u1/firma.png" });
    expect((await guardarFirma(png)).status).toBe(200);
    const [key] = guardarObjeto.mock.calls[0];
    expect(key).toMatch(/^inspectores\/u1\/firma-\d+\.png$/);
    expect(actualizarFirma).toHaveBeenCalledWith("u1", key);
  });

  it("refuses what is not a PNG, and a request without a session, before touching S3", async () => {
    como("usuario");
    expect((await guardarFirma("data:image/svg+xml;base64,PHN2Zz4=")).status).toBe(422);
    requireSesion.mockRejectedValue(new SesionError(401, "sin sesión"));
    expect((await guardarFirma(png)).status).toBe(401);
    expect(guardarObjeto).not.toHaveBeenCalled();
  });

  it("serves the person their own signature, never cached, and 404 when there is none", async () => {
    como("usuario");
    expect((await firma.GET()).status).toBe(404);
    obtenerUsuario.mockResolvedValue({ firma_key: "inspectores/u1/firma.png" });
    leerObjeto.mockResolvedValue(new Uint8Array(PNG));
    const r = await firma.GET();
    expect(obtenerUsuario).toHaveBeenLastCalledWith("u1");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("cache-control")).toContain("no-store");
  });
});

describe("/api/cuenta/cedula", () => {
  const PDF = new Uint8Array(Buffer.from("%PDF-1.7 x"));
  it("stores a JPG, PNG or PDF by its content and serves it back only to its owner", async () => {
    como("usuario");
    for (const [datos, mime] of [[PDF, "application/pdf"], [new Uint8Array(PNG), "image/png"], [new Uint8Array([0xff, 0xd8, 0xff, 1]), "image/jpeg"]] as const) {
      vi.clearAllMocks();
      expect((await guardarCedula(datos)).status).toBe(200);
      expect(guardarObjeto).toHaveBeenCalledWith("inspectores/u1/cedula", datos, mime);
      expect(actualizarCedula).toHaveBeenCalledWith("u1", "inspectores/u1/cedula");
      obtenerUsuario.mockResolvedValue({ cedula_key: "inspectores/u1/cedula" });
      leerObjeto.mockResolvedValue(datos);
      const r = await cedula.GET();
      expect(obtenerUsuario).toHaveBeenLastCalledWith("u1");
      expect(r.headers.get("content-type")).toBe(mime);
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });
  it("refuses other content, an empty file and one that is too big, before touching S3", async () => {
    como("usuario");
    expect((await guardarCedula(new Uint8Array(Buffer.from("<html>")))).status).toBe(415);
    expect((await guardarCedula(new Uint8Array())).status).toBe(415);
    const grande = new Uint8Array(4 * 1024 * 1024 + 1);
    grande.set(PDF);
    expect((await guardarCedula(grande)).status).toBe(413);
    expect(guardarObjeto).not.toHaveBeenCalled();
  });
  it("is 404 when there is none", async () => {
    como("usuario");
    expect((await cedula.GET()).status).toBe(404);
  });
});
