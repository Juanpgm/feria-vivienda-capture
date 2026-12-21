import { beforeEach, describe, expect, it, vi } from "vitest";

// documentos.repo over an in-memory Firestore and S3 (no network). Started as the independent verifier's probes.
const { store, s3 } = vi.hoisted(() => ({ store: new Map<string, Record<string, unknown>>(), s3: { objetos: new Map<string, Uint8Array>(), firmarFalla: false } }));

vi.mock("@/shared/firebase/admin", () => {
  let n = 0;
  type Datos = Record<string, unknown>;
  const docRef = (path: string): unknown => ({
    id: path.split("/").pop(),
    get: async () => ({ id: path.split("/").pop(), exists: store.has(path), data: () => store.get(path) }),
    set: async (v: Datos, o?: { merge?: boolean }) => void store.set(path, o?.merge ? { ...store.get(path), ...v } : { ...v }),
    update: async (v: Datos) => {
      if (!store.has(path)) throw new Error("NOT_FOUND");
      store.set(path, { ...store.get(path), ...v });
    },
    delete: async () => void store.delete(path),
    collection: (c: string) => colRef(`${path}/${c}`),
  });
  const colRef = (path: string) => ({
    doc: (id: string) => docRef(`${path}/${id}`),
    add: async (v: Datos) => void store.set(`${path}/auto${n++}`, v),
    get: async () => ({
      docs: [...store].filter(([k]) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes("/")).map(([k, v]) => ({ id: k.split("/").pop(), data: () => v })),
    }),
  });
  return { adminDb: () => ({ collection: (c: string) => colRef(c) }) };
});
vi.mock("@/shared/s3", () => ({
  SUBIDA_SEGUNDOS: 900,
  firmarSubida: async (key: string) => {
    if (s3.firmarFalla) throw new Error("Falta S3_BUCKET_NAME");
    return { url: `https://s3/${key}`, headers: {} };
  },
  firmarLectura: async (key: string) => `https://s3/get/${key}`,
  leerObjeto: async (key: string) => s3.objetos.get(key) ?? null,
  guardarObjeto: async (key: string, cuerpo: Uint8Array) => void s3.objetos.set(key, cuerpo),
  borrarObjeto: async (key: string) => void s3.objetos.delete(key),
}));
vi.mock("./postulaciones.repo", () => ({
  COLECCION: "postulantes_subsidios_emergencia",
  PostulacionError: class extends Error {
    constructor(readonly status: number, message: string, readonly extra = {}) {
      super(message);
    }
  },
}));

import { leerMeta } from "../domain/documento";
import { adjuntarIdentidad, chequeo, confirmarDocumento, eliminarDocumento, llavesDe, prepararDocumento, recalcularFaltantes, renovarIdentidad, revisarDocumento } from "./documentos.repo";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const COL = "postulantes_subsidios_emergencia";
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
const registro = (doc: string) => ({
  solicitante: { numero_documento: doc, nombre_completo: `Persona ${doc}`, ocupacion: "ninguna" },
  hogar: { integrantes: [] },
  postulacion: { modalidad: "1", obligacion: null, proyecto: null, fuentes: [], recursos: {} },
  estado: "sin_validar",
  fecha_bogota: "2026-12-20",
  faltantes: [{ ruta: "viejo", etiqueta: "viejo" }],
});
const convocatoria = { nombre: "C1", expedicion: "2026-11-01", apertura: "2026-12-01", cierre: "2026-12-31", perfil_documentos: "vivienda_nueva_damnificados", exigir_documentos: true };
const meta = (tipo = "cedula_titular") => leerMeta({ tipo, nombre: "cedula.pdf", mime: "application/pdf", bytes: PDF.length });
const staff = { uid: "u1", correo: "f@cali.gov.co" };
const llave = (id: string, doc: string) => `postulaciones/${id}/documentos/${doc}.pdf`;

beforeEach(() => {
  store.clear();
  s3.objetos.clear();
  s3.firmarFalla = false;
  store.set(`${COL}/${A}`, registro("111"));
  store.set(`${COL}/${B}`, registro("222"));
  store.set("configuracion/postulaciones", { convocatoria });
});

describe("documents received but not demanded (the default of a convocatoria)", () => {
  beforeEach(() => void store.set("configuracion/postulaciones", { convocatoria: { ...convocatoria, exigir_documentos: undefined } }));
  it("the checklist is offered and files are accepted, but a missing document never blocks the validation", async () => {
    const antes = (await recalcularFaltantes(A))!.map((f) => f.ruta);
    expect(antes.some((r) => r.startsWith("documentos."))).toBe(false);
    const c = await chequeo(A);
    expect(c.convocatoria).toMatchObject({ exigir_documentos: false });
    expect(c.requisitos.find((q) => q.codigo === "cedula_titular")).toMatchObject({ estado: "pendiente" });
    const { id_documento } = await prepararDocumento(A, meta(), staff);
    s3.objetos.set(llave(A, id_documento), PDF);
    expect((await confirmarDocumento(A, id_documento, staff)).faltantes!.map((f) => f.ruta)).toEqual(antes);
    expect((await chequeo(A)).requisitos.find((q) => q.codigo === "cedula_titular")).toMatchObject({ estado: "adjunto" });
  });
});

describe("without a convocatoria (the default of the app)", () => {
  beforeEach(() => void store.set("configuracion/postulaciones", { habilitado: true }));
  it("documents are asked with no dates or deadlines, and a missing one keeps the postulación incomplete", async () => {
    const antes = (await recalcularFaltantes(A))!.map((f) => f.ruta);
    expect(antes).toContain("documentos.cedula_titular");
    expect(antes).toContain("documentos.certificado_vecindad");
    const c = await chequeo(A);
    expect(c.convocatoria).toBeNull();
    expect(c.requisitos.map((q) => q.codigo)).toContain("cedula_titular");
    // A document with a deadline needs no date here: there is no opening or closing to measure it against.
    const { id_documento } = await prepararDocumento(A, meta("certificado_vecindad"), null);
    s3.objetos.set(llave(A, id_documento), PDF);
    await confirmarDocumento(A, id_documento, null);
    const despues = await chequeo(A);
    expect(despues.requisitos.find((q) => q.codigo === "certificado_vecindad")).toMatchObject({ estado: "adjunto" });
    expect(despues.documentos[0]).toMatchObject({ tipo: "certificado_vecindad", fuera_de_termino: false });
    const despuesFaltantes = (await recalcularFaltantes(A))!.map((f) => f.ruta);
    expect(despuesFaltantes).not.toContain("documentos.certificado_vecindad"); // delivered
    expect(despuesFaltantes).toContain("documentos.cedula_titular"); // still missing
  });
  it("only for the modality the profile covers, and only the types it asks", async () => {
    await expect(prepararDocumento(A, meta("cedula_miembro_222"), null)).rejects.toMatchObject({ status: 422 });
  });
  it("a stored convocatoria that no longer parses falls back to the default instead of hiding the documents", async () => {
    store.set("configuracion/postulaciones", { convocatoria: { nombre: "x", perfil_documentos: "ya_no_existe" } });
    expect((await chequeo(A)).requisitos.length).toBeGreaterThan(0);
  });
});

describe("with the 386 profile", () => {
  it("a mandatory document counts only after its checked confirmation", async () => {
    const ruta = "documentos.cedula_titular";
    expect((await recalcularFaltantes(A))!.map((f) => f.ruta)).toContain(ruta);
    const { id_documento } = await prepararDocumento(A, meta(), null);
    expect((await recalcularFaltantes(A))!.map((f) => f.ruta)).toContain(ruta); // prepared only: still missing
    await expect(confirmarDocumento(A, id_documento, null)).rejects.toMatchObject({ status: 409 }); // no file yet
    s3.objetos.set(llave(A, id_documento), PDF);
    const r = await confirmarDocumento(A, id_documento, null);
    expect(r.faltantes!.map((f) => f.ruta)).not.toContain(ruta);
    // deleted: missing again
    expect((await eliminarDocumento(A, id_documento, staff)).faltantes!.map((f) => f.ruta)).toContain(ruta);
  });
  it("refuses a document type the postulación is not asked for (another person, or made up)", async () => {
    await expect(prepararDocumento(A, meta("cedula_miembro_222"), null)).rejects.toMatchObject({ status: 422 });
    await expect(prepararDocumento(A, { ...meta(), tipo: "inventado" }, null)).rejects.toMatchObject({ status: 422 });
  });
  it("a document id of postulación B cannot be confirmed on A", async () => {
    const { id_documento } = await prepararDocumento(B, meta(), null);
    s3.objetos.set(llave(B, id_documento), PDF);
    await expect(confirmarDocumento(A, id_documento, null)).rejects.toMatchObject({ status: 404 });
    expect(store.get(`${COL}/${B}/documentos/${id_documento}`)!.confirmado).toBe(false);
  });
  it("content that is not the declared type is removed and never counts", async () => {
    const { id_documento } = await prepararDocumento(A, meta(), null);
    s3.objetos.set(llave(A, id_documento), new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e, 0x20, 0x20]));
    await expect(confirmarDocumento(A, id_documento, null)).rejects.toMatchObject({ status: 415 });
    expect(s3.objetos.size).toBe(0);
    expect((await recalcularFaltantes(A))!.map((f) => f.ruta)).toContain("documentos.cedula_titular");
    // The record stays, marked as rejected, so its key is still known: the presigned PUT of that key lives a few more
    // minutes and could store a second file, which the delete of the postulación must be able to remove.
    expect(await llavesDe(A)).toEqual([llave(A, id_documento)]);
    s3.objetos.set(llave(A, id_documento), PDF);
    await expect(confirmarDocumento(A, id_documento, null)).rejects.toMatchObject({ status: 404 });
  });
  it("accepts any alternative of a requirement, and that document then meets it", async () => {
    const { id_documento } = await prepararDocumento(A, meta("prueba_posesion"), staff);
    s3.objetos.set(llave(A, id_documento), PDF);
    const r = await confirmarDocumento(A, id_documento, staff);
    expect(r.faltantes!.map((f) => f.ruta)).not.toContain("documentos.propiedad_inmueble_afectado");
    expect(r.faltantes!.map((f) => f.ruta)).toContain("documentos.afectacion_sismo");
  });
  it("a validated postulación takes no more documents", async () => {
    store.set(`${COL}/${A}`, { ...registro("111"), estado: "valido" });
    await expect(prepararDocumento(A, meta(), null)).rejects.toMatchObject({ status: 409 });
  });

  it("abandoned prepares hold a slot only while their upload link lives, so they never lock the postulación", async () => {
    const t0 = Date.UTC(2026, 11, 20, 15);
    for (let i = 0; i < 60; i++) await prepararDocumento(A, meta(), null, t0);
    // A burst is still capped...
    await expect(prepararDocumento(A, meta(), staff, t0 + 60_000)).rejects.toMatchObject({ status: 409 });
    // ...but once those links expired (15 min) the slots are free again, for the citizen and for staff.
    const { id_documento } = await prepararDocumento(A, meta(), staff, t0 + 16 * 60_000);
    s3.objetos.set(llave(A, id_documento), PDF);
    expect((await confirmarDocumento(A, id_documento, staff)).faltantes!.map((f) => f.ruta)).not.toContain("documentos.cedula_titular");
  });
  it("60 confirmed documents are the cap, whatever their age", async () => {
    const t0 = Date.UTC(2026, 11, 20, 15);
    for (let i = 0; i < 60; i++) {
      const { id_documento } = await prepararDocumento(A, meta(), staff, t0);
      s3.objetos.set(llave(A, id_documento), PDF);
      await confirmarDocumento(A, id_documento, staff);
    }
    await expect(prepararDocumento(A, meta(), staff, t0 + 24 * 3600_000)).rejects.toMatchObject({ status: 409 });
  });
  it("the cap also holds at confirmation: uploads prepared in several rounds cannot all be confirmed later", async () => {
    const t0 = Date.UTC(2026, 11, 20, 15);
    const ids: string[] = [];
    // Two rounds of 60 prepared uploads, the second one after the first links expired.
    for (const t of [t0, t0 + 16 * 60_000])
      for (let i = 0; i < 60; i++) {
        const { id_documento } = await prepararDocumento(A, meta(), null, t);
        s3.objetos.set(llave(A, id_documento), PDF);
        ids.push(id_documento);
      }
    for (const id of ids.slice(0, 60)) await confirmarDocumento(A, id, null);
    await expect(confirmarDocumento(A, ids[60], null)).rejects.toMatchObject({ status: 409 });
    expect((await chequeo(A)).documentos).toHaveLength(60);
    // The refused file is removed and its record can never be confirmed.
    expect(s3.objetos.has(llave(A, ids[60]))).toBe(false);
    await expect(confirmarDocumento(A, ids[60], null)).rejects.toMatchObject({ status: 404 });
  });
  it("a prepare whose presign fails leaves no record", async () => {
    s3.firmarFalla = true;
    await expect(prepararDocumento(A, meta(), null)).rejects.toThrow();
    expect(await llavesDe(A)).toEqual([]);
  });
});

describe("review of a document by an admin", () => {
  const admin = { uid: "a1", correo: "admin@cali.gov.co" };
  const motivo = "El documento está cortado y no se alcanza a leer el número de la cédula; debe adjuntarlo de nuevo completo y legible.";
  async function subido(id = A) {
    const { id_documento } = await prepararDocumento(id, meta(), staff);
    s3.objetos.set(llave(id, id_documento), PDF);
    await confirmarDocumento(id, id_documento, staff);
    return id_documento;
  }
  it("records who validated it and when, and the checklist shows it", async () => {
    const d = await subido();
    expect((await chequeo(A)).documentos[0].revision).toBeNull();
    const r = await revisarDocumento(A, d, { decision: "validado" }, admin);
    expect(r.revision).toMatchObject({ estado: "validado", motivo: null, por: "admin@cali.gov.co" });
    expect((await chequeo(A)).documentos[0].revision).toMatchObject({ estado: "validado", por: "admin@cali.gov.co" });
  });
  it("a rejection keeps its justification and the user who made it; the last decision stands, and each one is in the historial", async () => {
    const d = await subido();
    await revisarDocumento(A, d, { decision: "rechazado", motivo }, admin);
    expect((await chequeo(A)).documentos[0].revision).toMatchObject({ estado: "rechazado", motivo, por: "admin@cali.gov.co" });
    await revisarDocumento(A, d, { decision: "validado" }, admin);
    expect((await chequeo(A)).documentos[0].revision).toMatchObject({ estado: "validado", motivo: null });
    const acciones = [...store].filter(([k]) => k.startsWith(`${COL}/${A}/historial/`)).map(([, v]) => v.accion);
    expect(acciones).toEqual(expect.arrayContaining(["rechazar", "validar"]));
  });
  it("the review never changes what counts as attached", async () => {
    const d = await subido();
    const antes = (await chequeo(A)).requisitos;
    await revisarDocumento(A, d, { decision: "rechazado", motivo }, admin);
    expect((await chequeo(A)).requisitos).toEqual(antes);
  });
  it("refuses a deleted or unknown document, one of another postulación, and a validated postulación", async () => {
    const d = await subido();
    await expect(revisarDocumento(B, d, { decision: "validado" }, admin)).rejects.toMatchObject({ status: 404 });
    await expect(revisarDocumento(A, "no-existe", { decision: "validado" }, admin)).rejects.toMatchObject({ status: 404 });
    await eliminarDocumento(A, d, staff);
    await expect(revisarDocumento(A, d, { decision: "validado" }, admin)).rejects.toMatchObject({ status: 404 });
    const d2 = await subido();
    store.set(`${COL}/${A}`, { ...store.get(`${COL}/${A}`), estado: "valido" });
    await expect(revisarDocumento(A, d2, { decision: "validado" }, admin)).rejects.toMatchObject({ status: 409 });
  });
});

describe("deleting or replacing a document", () => {
  const admin = { uid: "a1", correo: "admin@cali.gov.co" };
  const historial = (id: string) => [...store].filter(([k]) => k.startsWith(`${COL}/${id}/historial/`)).map(([, v]) => v);
  async function subido(id = A) {
    const { id_documento } = await prepararDocumento(id, meta(), staff);
    s3.objetos.set(llave(id, id_documento), PDF);
    await confirmarDocumento(id, id_documento, staff);
    return id_documento;
  }
  it("removes the file from the bucket and the record from the postulación, and leaves who, when and which file in the historial", async () => {
    const d = await subido();
    await eliminarDocumento(A, d, admin);
    expect(s3.objetos.has(llave(A, d))).toBe(false);
    expect(store.has(`${COL}/${A}/documentos/${d}`)).toBe(false);
    expect((await chequeo(A)).documentos).toEqual([]);
    expect(historial(A).find((h) => h.accion === "eliminar")).toMatchObject({
      tipo: "documento", documento_tipo: "cedula_titular", documento_nombre: "cedula.pdf", documento_sha256: expect.stringMatching(/^[0-9a-f]{64}$/), por_uid: "a1", por_nombre: "admin@cali.gov.co",
    });
    expect(historial(A).find((h) => h.accion === "eliminar")!.en).toBeDefined();
  });
  it("a rejected document is deleted the same way (rejecting alone keeps it)", async () => {
    const d = await subido();
    await revisarDocumento(A, d, { decision: "rechazado", motivo: "x".repeat(100) }, admin);
    expect(s3.objetos.has(llave(A, d))).toBe(true);
    await eliminarDocumento(A, d, admin);
    expect(s3.objetos.has(llave(A, d))).toBe(false);
  });
  it("a replacement is traced as such, and touches only that document", async () => {
    const d1 = await subido();
    const d2 = await subido();
    await eliminarDocumento(A, d1, admin, "reemplazar");
    expect(historial(A).map((h) => h.accion)).toContain("reemplazar");
    expect(s3.objetos.has(llave(A, d2))).toBe(true);
    expect((await chequeo(A)).documentos.map((x) => x.id_documento)).toEqual([d2]);
  });
  it("cannot be repeated, nor done on another postulación, nor on a validated one; and nothing is traced when it fails", async () => {
    const d = await subido();
    await expect(eliminarDocumento(B, d, admin)).rejects.toMatchObject({ status: 404 });
    store.set(`${COL}/${A}`, { ...store.get(`${COL}/${A}`), estado: "valido" });
    await expect(eliminarDocumento(A, d, admin)).rejects.toMatchObject({ status: 409 });
    expect(s3.objetos.has(llave(A, d))).toBe(true);
    store.set(`${COL}/${A}`, { ...store.get(`${COL}/${A}`), estado: "sin_validar" });
    await eliminarDocumento(A, d, admin);
    await expect(eliminarDocumento(A, d, admin)).rejects.toMatchObject({ status: 404 });
    expect(historial(A).filter((h) => h.accion === "eliminar")).toHaveLength(1);
  });
  it("deleting the postulación afterwards has no file of it left to remove", async () => {
    const d = await subido();
    await eliminarDocumento(A, d, admin);
    expect(await llavesDe(A)).toEqual([]);
  });
});

describe("the identity document read on the device", () => {
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const foto = (tipo: "documento_frente" | "documento_reverso", mime: "image/png" | "image/webp" = "image/png") => ({ tipo, mime, datos: PNG });
  const fotos = [foto("documento_frente"), foto("documento_reverso")];

  it("joins both photos in one PDF that meets the applicant's identity requirement, as the citizen's own upload", async () => {
    expect((await recalcularFaltantes(A))!.map((f) => f.ruta)).toContain("documentos.cedula_titular");
    await adjuntarIdentidad(A, fotos, null);
    const c = await chequeo(A);
    expect(c.requisitos.find((q) => q.codigo === "cedula_titular")).toMatchObject({ estado: "adjunto" });
    expect(c.documentos).toHaveLength(1);
    expect(c.documentos[0]).toMatchObject({ tipo: "cedula_titular", mime: "application/pdf", nombre: "documento-identidad.pdf", actor: "ciudadano", origen: "publico" });
    const [archivo] = [...s3.objetos.values()];
    expect(Buffer.from(archivo.slice(0, 5)).toString()).toBe("%PDF-");
    expect(archivo.length).toBe(c.documentos[0].bytes);
    expect((await recalcularFaltantes(A))!.map((f) => f.ruta)).not.toContain("documentos.cedula_titular");
    expect([...store].filter(([k]) => k.startsWith(`${COL}/${A}/historial/`)).map(([, v]) => v)).toEqual([expect.objectContaining({ accion: "subir", documento_tipo: "cedula_titular" })]);
  });

  it("is added once: a repeated call leaves a single document and a single file", async () => {
    await adjuntarIdentidad(A, fotos, staff);
    await adjuntarIdentidad(A, fotos, staff);
    expect((await chequeo(A)).documentos).toHaveLength(1);
    expect(s3.objetos.size).toBe(1);
  });

  it("adds nothing without both sides, or with a format a PDF cannot hold: the requirement stays pending", async () => {
    await adjuntarIdentidad(A, [foto("documento_frente")], null);
    await adjuntarIdentidad(A, [foto("documento_frente"), foto("documento_reverso", "image/webp")], null);
    expect((await chequeo(A)).documentos).toHaveLength(0);
    expect(s3.objetos.size).toBe(0);
  });

  describe("after an edit with new photos", () => {
    const guardarFotos = (mime = "image/png") => {
      for (const f of fotos) store.set(`${COL}/${A}/adjuntos/${f.tipo}`, { mime: f.tipo === "documento_reverso" ? mime : f.mime, datos: f.datos });
    };
    it("the joined PDF is made again: one document, another file", async () => {
      await adjuntarIdentidad(A, fotos, null);
      const [antes] = (await chequeo(A)).documentos;
      guardarFotos();
      await renovarIdentidad(A, staff);
      const { documentos } = await chequeo(A);
      expect(documentos).toHaveLength(1);
      expect(documentos[0].id_documento).not.toBe(antes.id_documento);
      expect(s3.objetos.size).toBe(1);
    });
    it("a document attached by hand is kept even when its file is named like ours", async () => {
      const p = await prepararDocumento(A, { ...meta(), nombre: "documento-identidad.pdf" }, staff);
      s3.objetos.set(llave(A, p.id_documento), PDF);
      await confirmarDocumento(A, p.id_documento, staff);
      guardarFotos();
      await renovarIdentidad(A, staff);
      expect((await chequeo(A)).documentos.map((d) => d.id_documento)).toEqual([p.id_documento]);
      expect(s3.objetos.has(llave(A, p.id_documento))).toBe(true);
    });
    it("the old PDF stays when no new one is made (the document is no longer asked for)", async () => {
      await adjuntarIdentidad(A, fotos, null);
      guardarFotos();
      store.set(`${COL}/${A}`, { ...registro("111"), postulacion: { ...registro("111").postulacion, modalidad: "no-existe" } });
      await renovarIdentidad(A, staff);
      expect(s3.objetos.size).toBe(1);
      expect([...store.keys()].filter((k) => k.startsWith(`${COL}/${A}/documentos/`))).toHaveLength(1);
    });
    it("a document attached by hand, or none at all, stays as it is; photos a PDF cannot hold keep the old one", async () => {
      guardarFotos();
      await renovarIdentidad(A, staff);
      expect((await chequeo(A)).documentos).toHaveLength(0);
      const p = await prepararDocumento(A, meta(), staff);
      s3.objetos.set(llave(A, p.id_documento), PDF);
      await confirmarDocumento(A, p.id_documento, staff);
      await renovarIdentidad(A, staff);
      expect((await chequeo(A)).documentos.map((d) => d.id_documento)).toEqual([p.id_documento]);
      await eliminarDocumento(A, p.id_documento, staff);
      await adjuntarIdentidad(A, fotos, null);
      const [propio] = (await chequeo(A)).documentos;
      guardarFotos("image/webp");
      await renovarIdentidad(A, staff);
      guardarFotos("image/jpeg"); // not really a JPEG: the new PDF cannot be made
      await expect(renovarIdentidad(A, staff)).rejects.toThrow();
      expect((await chequeo(A)).documentos.map((d) => d.id_documento)).toEqual([propio.id_documento]);
    });
  });

  it("adds nothing when the postulación is not asked for that document", async () => {
    store.set(`${COL}/${A}`, { ...registro("111"), postulacion: { ...registro("111").postulacion, modalidad: "no-existe" } });
    await adjuntarIdentidad(A, fotos, null);
    expect(s3.objetos.size).toBe(0);
  });
});
