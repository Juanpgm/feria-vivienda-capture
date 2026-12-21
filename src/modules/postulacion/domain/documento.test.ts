import { describe, expect, it } from "vitest";
import { coincideContenido, convocatoriaSchema, DocumentoError, leerMeta, leerRevision, MAX_BYTES } from "./documento";

const HOY = "2026-11-20";
const meta = (extra: Record<string, unknown> = {}) => ({ tipo: "cedula_titular", nombre: "cedula.pdf", mime: "application/pdf", bytes: 1200, expedido_en: "2026-11-01", ...extra });
const estado = (cuerpo: unknown) => {
  try {
    leerMeta(cuerpo, HOY);
    return 200;
  } catch (e) {
    return (e as DocumentoError).status;
  }
};

describe("leerMeta", () => {
  it("accepts PDF, JPEG and PNG and keeps the declared data", () => {
    expect(leerMeta(meta(), HOY)).toEqual(meta());
    for (const mime of ["image/jpeg", "image/png"]) expect(estado(meta({ mime }))).toBe(200);
    expect(leerMeta(meta({ expedido_en: "" }), HOY).expedido_en).toBeNull();
  });
  it("rejects other types with 415", () => {
    for (const mime of ["image/webp", "application/zip", "text/html"]) expect(estado(meta({ mime }))).toBe(415);
  });
  it("rejects more than 10 MiB with 413 and empty files with 422", () => {
    expect(estado(meta({ bytes: MAX_BYTES }))).toBe(200);
    expect(estado(meta({ bytes: MAX_BYTES + 1 }))).toBe(413);
    expect(estado(meta({ bytes: 0 }))).toBe(422);
  });
  it("rejects names with path separators, control characters, or longer than 255", () => {
    for (const nombre of ["../a.pdf", "a\\b.pdf", "a\u0000.pdf", "", "x".repeat(256)]) expect(estado(meta({ nombre }))).toBe(422);
    expect(estado(meta({ nombre: "x".repeat(255) }))).toBe(200);
  });
  it("rejects issue dates that do not exist, are in the future or before 1900", () => {
    for (const expedido_en of ["2026-02-30", "2026-11-21", "1899-12-31", "20/11/2026"]) expect(estado(meta({ expedido_en }))).toBe(422);
    expect(estado(meta({ expedido_en: HOY }))).toBe(200);
  });
});

describe("coincideContenido", () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, 0, 0, 0, 0]);
  it("matches the first bytes against the declared type", () => {
    expect(coincideContenido("application/pdf", bytes(0x25, 0x50, 0x44, 0x46, 0x2d))).toBe(true);
    expect(coincideContenido("image/jpeg", bytes(0xff, 0xd8, 0xff))).toBe(true);
    expect(coincideContenido("image/png", bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe(true);
  });
  it("refuses content of another type, e.g. HTML declared as PDF", () => {
    expect(coincideContenido("application/pdf", new TextEncoder().encode("<html><script>"))).toBe(false);
    expect(coincideContenido("image/png", bytes(0xff, 0xd8, 0xff))).toBe(false);
    expect(coincideContenido("application/pdf", new Uint8Array())).toBe(false);
  });
});

describe("convocatoriaSchema", () => {
  const c = { nombre: " Damnificados 2026 ", expedicion: "", apertura: "2026-11-10", cierre: "2026-12-10", perfil_documentos: "vivienda_nueva_damnificados" };
  it("normalizes empty optional fields to null", () => {
    // Demanding the documents is opt-in: off unless the admin turns it on.
    expect(convocatoriaSchema.parse(c)).toEqual({ ...c, nombre: "Damnificados 2026", expedicion: null, exigir_documentos: false });
    expect(convocatoriaSchema.parse({ ...c, exigir_documentos: true }).exigir_documentos).toBe(true);
    expect(convocatoriaSchema.parse({ ...c, perfil_documentos: "" }).perfil_documentos).toBeNull();
  });
  it("rejects an unknown profile and a closing before the opening", () => {
    expect(convocatoriaSchema.safeParse({ ...c, perfil_documentos: "otro" }).success).toBe(false);
    expect(convocatoriaSchema.safeParse({ ...c, cierre: "2026-11-09" }).success).toBe(false);
  });
});

describe("review of a document (validate or reject)", () => {
  const cod = (cuerpo: unknown) => {
    try {
      leerRevision(cuerpo);
      return 200;
    } catch (e) {
      return (e as DocumentoError).status;
    }
  };
  it("validating needs nothing else", () => expect(leerRevision({ decision: "validado" })).toEqual({ decision: "validado" }));
  it("a rejection needs a justification of at least 100 characters, measured without the surrounding spaces", () => {
    expect(cod({ decision: "rechazado", motivo: "a".repeat(99) })).toBe(422);
    expect(cod({ decision: "rechazado", motivo: `  ${"a".repeat(99)}  ` })).toBe(422);
    expect(cod({ decision: "rechazado" })).toBe(422);
    expect(leerRevision({ decision: "rechazado", motivo: ` ${"a".repeat(100)} ` })).toEqual({ decision: "rechazado", motivo: "a".repeat(100) });
    expect(cod({ decision: "rechazado", motivo: "a".repeat(1001) })).toBe(422);
  });
  it("anything else is refused", () => {
    for (const malo of [null, {}, { decision: "aprobado" }, "validado"]) expect(cod(malo)).toBe(422);
  });
});
