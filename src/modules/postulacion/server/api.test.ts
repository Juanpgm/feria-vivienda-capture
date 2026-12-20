import { beforeEach, describe, expect, it, vi } from "vitest";

// The gate of the public routes (lookup, address, create): staff pass; the public needs the form on AND a valid QR access.
const { requireSesion, puertaAbierta } = vi.hoisted(() => ({ requireSesion: vi.fn(), puertaAbierta: vi.fn() }));
vi.mock("@/modules/auth/server/sesion", () => ({ requireSesion: (...a: unknown[]) => requireSesion(...a), SesionError: class extends Error {} }));
vi.mock("@/modules/ciudadano/server/sesion", () => ({ CiudadanoError: class extends Error {} }));
vi.mock("@/modules/documentos/server/adjuntos.repo", () => ({ AdjuntoError: class extends Error {} }));
vi.mock("./postulaciones.repo", () => ({ PostulacionError: class extends Error {}, frenoConsulta: vi.fn(), verificarCargaPublica: vi.fn(), puertaAbierta: (...a: unknown[]) => puertaAbierta(...a) }));

import { puertaPublica } from "./api";

const peticion = (cookie?: string) => new Request("http://x/api/postulaciones/consulta", { method: "POST", headers: cookie ? { cookie } : {} });
const error = async (r: Awaited<ReturnType<typeof puertaPublica>>) => ({ status: r.rechazo?.status, mensaje: ((await r.rechazo?.json()) as { error?: string } | undefined)?.error });

beforeEach(() => {
  vi.clearAllMocks();
  requireSesion.mockRejectedValue(new Error("sin sesión"));
});

describe("puertaPublica", () => {
  it("lets an approved official through without looking at the form switch", async () => {
    requireSesion.mockResolvedValue({ uid: "u1" });
    expect(await puertaPublica(peticion())).toEqual({ sesion: { uid: "u1" }, rechazo: null });
    expect(puertaAbierta).not.toHaveBeenCalled();
  });

  it("refuses the public while the form is off, even with a valid access", async () => {
    puertaAbierta.mockResolvedValue({ habilitado: false, acceso: true });
    expect(await error(await puertaPublica(peticion("acceso_postulacion=t")))).toEqual({ status: 403, mensaje: "El formulario de postulación no está disponible en este momento." });
  });

  it("refuses the public without a valid QR access", async () => {
    puertaAbierta.mockResolvedValue({ habilitado: true, acceso: false });
    expect(await error(await puertaPublica(peticion()))).toMatchObject({ status: 403, mensaje: expect.stringContaining("escanee el código QR vigente") });
    expect(puertaAbierta).toHaveBeenCalledWith(null);
  });

  it("lets the public through with the form on and the access of the cookie, checked in one call", async () => {
    puertaAbierta.mockResolvedValue({ habilitado: true, acceso: true });
    expect(await puertaPublica(peticion("otra=1; acceso_postulacion=abc%2E123"))).toEqual({ sesion: null, rechazo: null });
    expect(puertaAbierta).toHaveBeenCalledTimes(1);
    expect(puertaAbierta).toHaveBeenCalledWith("abc.123");
  });
});
