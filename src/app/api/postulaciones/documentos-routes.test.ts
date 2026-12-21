import { beforeEach, describe, expect, it, vi } from "vitest";

// Who reaches the documents of a postulación: staff by session; a citizen only with the permission of THAT postulación.
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const DOC = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

// vi.mock factories are hoisted above the file: what they use must be hoisted too.
const { SesionError, requireSesion, frenoConsulta, repo } = vi.hoisted(() => ({
  SesionError: class extends Error {
    constructor(readonly status: number) {
      super("Sesión requerida");
    }
  },
  requireSesion: vi.fn(),
  frenoConsulta: vi.fn(async () => false),
  repo: { chequeo: vi.fn(), prepararDocumento: vi.fn(), confirmarDocumento: vi.fn(), enlaceDocumento: vi.fn(), eliminarDocumento: vi.fn(), revisarDocumento: vi.fn() },
}));
vi.mock("@/modules/auth/server/sesion", () => ({ requireSesion: (...a: unknown[]) => requireSesion(...a), SesionError }));
vi.mock("@/modules/ciudadano/server/sesion", () => ({ CiudadanoError: class extends Error {} }));
vi.mock("@/modules/documentos/server/adjuntos.repo", () => ({ AdjuntoError: class extends Error {} }));

vi.mock("@/modules/postulacion/server/postulaciones.repo", async () => {
  const { firmarCarga, verificarCarga } = await import("@/modules/postulacion/server/accesoQr");
  const clave = Buffer.from("clave-de-prueba");
  class PostulacionError extends Error {
    constructor(readonly status: number, message: string, readonly extra = {}) {
      super(message);
    }
  }
  return {
    PostulacionError,
    formularioHabilitado: async () => true,
    verificarAccesoPublico: async () => ({ ok: true }),
    frenoConsulta: () => frenoConsulta(),
    emitirCarga: (id: string, ahora?: number) => firmarCarga(clave, id, ahora),
    verificarCargaPublica: (t: string | null, id: string) => verificarCarga(clave, t, id),
  };
});

vi.mock("@/modules/postulacion/server/documentos.repo", () => repo);

import { emitirCarga } from "@/modules/postulacion/server/postulaciones.repo";
import { GET as requisitos } from "./[id]/requisitos/route";
import { POST as preparar } from "./[id]/documentos/route";
import { POST as confirmar } from "./[id]/documentos/[doc]/confirmar/route";
import { DELETE as eliminar, GET as enlace } from "./[id]/documentos/[doc]/route";
import { POST as revisar } from "./[id]/documentos/[doc]/revision/route";

const emitir = emitirCarga as unknown as (id: string, ahora?: number) => { token: string };
const pedir = (token?: string, cuerpo?: unknown) =>
  new Request("http://x", { method: cuerpo ? "POST" : "GET", headers: token ? { "x-carga-postulacion": token } : {}, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
const meta = { tipo: "cedula_titular", nombre: "cedula.pdf", mime: "application/pdf", bytes: 1200 };
const de = (id: string, doc = DOC) => ({ params: Promise.resolve({ id, doc }) });
const funcionario = { uid: "u1", correo: "f@cali.gov.co", rol: "usuario" };

beforeEach(() => {
  vi.clearAllMocks();
  requireSesion.mockRejectedValue(new SesionError(401));
  repo.chequeo.mockResolvedValue({ convocatoria: null, requisitos: [], documentos: [{ nombre: "cedula.pdf", actor: "f@cali.gov.co" }], editable: true });
  repo.prepararDocumento.mockResolvedValue({ id_documento: DOC, url: "https://s3/put" });
  repo.confirmarDocumento.mockResolvedValue({ id_documento: DOC, faltantes: [] });
});

describe("citizen with the upload permission of postulación A", () => {
  it("prepares and confirms documents of A, as nobody (null actor)", async () => {
    const t = emitir(A).token;
    expect((await preparar(pedir(t, meta), de(A))).status).toBe(201);
    expect(repo.prepararDocumento).toHaveBeenCalledWith(A, { ...meta, expedido_en: null }, null);
    expect((await confirmar(pedir(t, {}), de(A))).status).toBe(200);
    expect(repo.confirmarDocumento).toHaveBeenCalledWith(A, DOC, null);
  });
  it("sees the checklist of A without the documents (no names, no actors)", async () => {
    const r = await requisitos(pedir(emitir(A).token), de(A));
    expect(await r.json()).toEqual({ convocatoria: null, requisitos: [], editable: true });
  });
  it("gets 403 on postulación B, and nothing is touched", async () => {
    const t = emitir(A).token;
    for (const r of [await requisitos(pedir(t), de(B)), await preparar(pedir(t, meta), de(B)), await confirmar(pedir(t, {}), de(B))]) expect(r.status).toBe(403);
    expect(repo.chequeo).not.toHaveBeenCalled();
    expect(repo.prepararDocumento).not.toHaveBeenCalled();
    expect(repo.confirmarDocumento).not.toHaveBeenCalled();
  });
  it("gets 401 once the permission expired", async () => {
    const viejo = emitir(A, Date.now() - 2 * 3600_000).token;
    expect((await preparar(pedir(viejo, meta), de(A))).status).toBe(401);
    expect(repo.prepararDocumento).not.toHaveBeenCalled();
  });
  it("gets 403 without a permission, and 429 over the per-IP brake", async () => {
    expect((await preparar(pedir(undefined, meta), de(A))).status).toBe(403);
    frenoConsulta.mockResolvedValueOnce(true);
    expect((await preparar(pedir(emitir(A).token, meta), de(A))).status).toBe(429);
  });
  it("can never read nor delete a file: those routes are staff only", async () => {
    const t = emitir(A).token;
    expect((await enlace(pedir(t), de(A))).status).toBe(401);
    expect((await eliminar(pedir(t), de(A))).status).toBe(401);
    expect(repo.enlaceDocumento).not.toHaveBeenCalled();
    expect(repo.eliminarDocumento).not.toHaveBeenCalled();
  });
  it("can never review a document: the route asks for an admin session, and the checklist offers nothing to review", async () => {
    expect((await revisar(pedir(emitir(A).token, { decision: "validado" }), de(A))).status).toBe(401);
    expect(requireSesion).toHaveBeenCalledWith("admin");
    expect(repo.revisarDocumento).not.toHaveBeenCalled();
  });
  it("is refused before the upload for a wrong type (415) or an oversized file (413)", async () => {
    const t = emitir(A).token;
    expect((await preparar(pedir(t, { ...meta, mime: "text/html" }), de(A))).status).toBe(415);
    expect((await preparar(pedir(t, { ...meta, bytes: 10 * 1024 * 1024 + 1 }), de(A))).status).toBe(413);
    expect(repo.prepararDocumento).not.toHaveBeenCalled();
  });
});

describe("staff", () => {
  beforeEach(() => requireSesion.mockResolvedValue(funcionario));
  it("works on any postulación with the session, and sees the documents", async () => {
    expect((await preparar(pedir(undefined, meta), de(B))).status).toBe(201);
    expect(repo.prepararDocumento).toHaveBeenCalledWith(B, { ...meta, expedido_en: null }, funcionario);
    expect((await (await requisitos(pedir(), de(B))).json()).documentos).toHaveLength(1);
    repo.enlaceDocumento.mockResolvedValue({ url: "https://s3/get" });
    expect((await enlace(pedir(), de(B))).status).toBe(200);
  });
  it("answers 404 for ids that are not ids", async () => {
    expect((await preparar(pedir(undefined, meta), de("../x"))).status).toBe(404);
    expect((await enlace(pedir(), de(A, "nope"))).status).toBe(404);
  });
});

describe("review of a document", () => {
  const motivo = "a".repeat(100);
  it("an admin or superadmin validates or rejects, and the repo gets the session as the author", async () => {
    const admin = { uid: "a1", correo: "a@cali.gov.co", rol: "admin" };
    requireSesion.mockResolvedValue(admin);
    repo.revisarDocumento.mockResolvedValue({ id_documento: DOC, revision: { estado: "validado" } });
    expect((await revisar(pedir(undefined, { decision: "validado" }), de(A))).status).toBe(200);
    expect(repo.revisarDocumento).toHaveBeenCalledWith(A, DOC, { decision: "validado" }, admin);
    expect((await revisar(pedir(undefined, { decision: "rechazado", motivo }), de(A))).status).toBe(200);
    expect(repo.revisarDocumento).toHaveBeenLastCalledWith(A, DOC, { decision: "rechazado", motivo }, admin);
  });
  it("a rejection under 100 characters is a 422 and nothing is stored", async () => {
    requireSesion.mockResolvedValue({ uid: "a1", correo: "a@cali.gov.co", rol: "admin" });
    expect((await revisar(pedir(undefined, { decision: "rechazado", motivo: "corto" }), de(A))).status).toBe(422);
    expect(repo.revisarDocumento).not.toHaveBeenCalled();
  });
  it("a role below admin is refused by the session guard (403), and ids that are not ids are 404", async () => {
    requireSesion.mockRejectedValue(new SesionError(403));
    expect((await revisar(pedir(undefined, { decision: "validado" }), de(A))).status).toBe(403);
    requireSesion.mockResolvedValue({ uid: "a1", correo: "a@cali.gov.co", rol: "admin" });
    expect((await revisar(pedir(undefined, { decision: "validado" }), de("../x"))).status).toBe(404);
    expect(repo.revisarDocumento).not.toHaveBeenCalled();
  });
  it("the checklist tells the session whether it may review: admin yes, usuario no", async () => {
    requireSesion.mockResolvedValue({ uid: "a1", correo: "a@cali.gov.co", rol: "admin" });
    expect((await (await requisitos(pedir(), de(A))).json()).puede_revisar).toBe(true);
    requireSesion.mockResolvedValue(funcionario);
    expect((await (await requisitos(pedir(), de(A))).json()).puede_revisar).toBe(false);
  });
});

describe("deleting a document", () => {
  const sesion = { uid: "u1", correo: "f@cali.gov.co", rol: "usuario" };
  const borrar = (url: string) => eliminar(new Request(url, { method: "DELETE" }), de(A));
  it("staff delete it, and a replacement is told apart by ?motivo=reemplazo", async () => {
    requireSesion.mockResolvedValue(sesion);
    repo.eliminarDocumento.mockResolvedValue({ id_documento: DOC, faltantes: [] });
    expect((await borrar("http://x/api")).status).toBe(200);
    expect(repo.eliminarDocumento).toHaveBeenLastCalledWith(A, DOC, sesion, "eliminar");
    expect((await borrar("http://x/api?motivo=reemplazo")).status).toBe(200);
    expect(repo.eliminarDocumento).toHaveBeenLastCalledWith(A, DOC, sesion, "reemplazar");
    expect((await borrar("http://x/api?motivo=cualquier-cosa")).status).toBe(200);
    expect(repo.eliminarDocumento).toHaveBeenLastCalledWith(A, DOC, sesion, "eliminar");
  });
  it("without a session nothing is deleted", async () => {
    expect((await borrar("http://x/api")).status).toBe(401);
    expect(repo.eliminarDocumento).not.toHaveBeenCalled();
  });
});
