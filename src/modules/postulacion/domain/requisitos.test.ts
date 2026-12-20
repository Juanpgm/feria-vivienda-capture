import { describe, expect, it } from "vitest";
import { calcularFaltantes } from "./faltantes";
import { estadoRequisito, faltantesDocumentos, fueraDeTermino, listaDeChequeo, requisitosPara, usa386, type Convocatoria, type DocumentoVigente } from "./requisitos";

const convocatoria: Convocatoria = { nombre: "Damnificados 2026", expedicion: "2026-11-02", apertura: "2026-11-10", cierre: "2026-12-10", perfil_documentos: "vivienda_nueva_damnificados" };
const HOY = "2026-11-20";

const registro = (extra: { integrantes?: Record<string, unknown>[]; modalidad?: string; solicitante?: Record<string, unknown>; fuentes?: string[] } = {}) => ({
  solicitante: { numero_documento: "1144555666", nombre_completo: "ANA PEREZ", fecha_nacimiento: "1985-03-15", ocupacion: "ninguna", sisben: false, condiciones_especiales: ["ninguna"], ...extra.solicitante },
  hogar: { integrantes: extra.integrantes ?? [] },
  postulacion: { modalidad: extra.modalidad ?? "1", fuentes: extra.fuentes ?? [] },
});
const hijo = { numero_documento: "1100000001", nombres_apellidos: "LUIS PEREZ", fecha_nacimiento: "2015-06-01", parentesco: "hijo", ocupacion: "estudiante", condiciones_especiales: ["ninguna"] };
const doc = (tipo: string, persona: string, extra: Partial<DocumentoVigente> = {}): DocumentoVigente => ({ tipo, persona, expedido_en: null, recibido_en: "2026-11-20T10:00:00-05:00", ...extra });
const tipos = (r: ReturnType<typeof registro>, c: Convocatoria | null = convocatoria) => requisitosPara(r, c, HOY).map((q) => `${q.tipo}:${q.persona}`);

describe("usa386", () => {
  it("applies only to convocatorias issued after 2026-10-28 (opening date when the issue date is missing)", () => {
    expect(usa386(convocatoria)).toBe(true);
    expect(usa386({ ...convocatoria, expedicion: "2026-10-28" })).toBe(false);
    expect(usa386({ ...convocatoria, expedicion: null, apertura: "2026-10-29" })).toBe(true);
  });
});

describe("requisitosPara", () => {
  it("is empty without a convocatoria, without a profile, before the 386 or for another modality", () => {
    expect(requisitosPara(registro(), null, HOY)).toEqual([]);
    expect(requisitosPara(registro(), { ...convocatoria, perfil_documentos: null }, HOY)).toEqual([]);
    expect(requisitosPara(registro(), { ...convocatoria, expedicion: "2024-05-01" }, HOY)).toEqual([]);
    expect(requisitosPara(registro({ modalidad: "4" }), convocatoria, HOY)).toEqual([]);
  });

  it("asks the identity document of the applicant and of every member, labelled by age", () => {
    const joven = { ...hijo, numero_documento: "1100000002", fecha_nacimiento: "2022-01-01" };
    const lista = requisitosPara(registro({ integrantes: [hijo, joven] }), convocatoria, HOY).filter((q) => q.tipo === "identidad");
    expect(lista.map((q) => [q.persona, q.etiqueta])).toEqual([
      ["1144555666", "Cédula de ciudadanía"],
      ["1100000001", "Tarjeta de identidad"],
      ["1100000002", "Registro civil de nacimiento"],
    ]);
    expect(lista.every((q) => q.obligatorio)).toBe(true);
  });

  it("asks the marriage or union document only when there is a spouse", () => {
    expect(tipos(registro())).not.toContain("matrimonio_union:hogar");
    expect(tipos(registro({ integrantes: [{ ...hijo, parentesco: "conyuge", fecha_nacimiento: "1986-01-01" }] }))).toContain("matrimonio_union:hogar");
  });

  it("asks income support by occupation, per person", () => {
    const t = tipos(registro({ solicitante: { ocupacion: "empleado" }, integrantes: [{ ...hijo, fecha_nacimiento: "1990-01-01", ocupacion: "independiente" }] }));
    expect(t).toContain("ingresos_empleado:1144555666");
    expect(t).toContain("ingresos_independiente:1100000001");
    expect(tipos(registro())).not.toContain("ingresos_empleado:1144555666");
  });

  it("always asks the household documents and offers the score supports as optional", () => {
    const lista = requisitosPara(registro({ solicitante: { sisben: true, condiciones_especiales: ["discapacidad"] }, fuentes: ["cesantias"] }), convocatoria, HOY);
    const obligatorios = lista.filter((q) => q.obligatorio).map((q) => q.tipo);
    for (const t of ["folio_matricula", "soporte_dano", "acuerdo_pago", "certificado_residencia", "autorizacion_datos"]) expect(obligatorios).toContain(t);
    expect(lista.filter((q) => !q.obligatorio).map((q) => q.tipo).sort()).toEqual(["certificado_cesantias", "certificado_condicion", "certificado_sisben"]);
  });
});

describe("estadoRequisito", () => {
  const [identidad] = requisitosPara(registro(), convocatoria, HOY);
  const folio = requisitosPara(registro(), convocatoria, HOY).find((q) => q.tipo === "folio_matricula")!;
  const acuerdo = requisitosPara(registro(), convocatoria, HOY).find((q) => q.tipo === "acuerdo_pago")!;
  const residencia = requisitosPara(registro(), convocatoria, HOY).find((q) => q.tipo === "certificado_residencia")!;

  it("is pendiente without a document and adjunto with one (no deadline)", () => {
    expect(estadoRequisito(identidad, [], convocatoria, HOY)).toBe("pendiente");
    expect(estadoRequisito(identidad, [doc("identidad", "1144555666")], convocatoria, HOY)).toBe("adjunto");
    expect(estadoRequisito(identidad, [doc("identidad", "1100000001")], convocatoria, HOY)).toBe("pendiente");
  });

  it("needs the issue date when the requirement has a deadline", () => {
    expect(estadoRequisito(folio, [doc("folio_matricula", "hogar")], convocatoria, HOY)).toBe("sin_fecha");
  });

  it("folio de matrícula: at most 30 days before the postulación", () => {
    expect(estadoRequisito(folio, [doc("folio_matricula", "hogar", { expedido_en: "2026-10-21" })], convocatoria, HOY)).toBe("adjunto");
    expect(estadoRequisito(folio, [doc("folio_matricula", "hogar", { expedido_en: "2026-10-20" })], convocatoria, HOY)).toBe("vencido");
  });

  it("acuerdo de pago: at most 90 days before the opening", () => {
    expect(estadoRequisito(acuerdo, [doc("acuerdo_pago", "hogar", { expedido_en: "2026-08-12" })], convocatoria, HOY)).toBe("adjunto");
    expect(estadoRequisito(acuerdo, [doc("acuerdo_pago", "hogar", { expedido_en: "2026-08-11" })], convocatoria, HOY)).toBe("vencido");
  });

  it("certificado de residencia: 90 days before the postulación, capped at the closing date", () => {
    // Applied on 2026-12-20, after the closing (2026-12-10): the reference is the closing date.
    expect(estadoRequisito(residencia, [doc("certificado_residencia", "hogar", { expedido_en: "2026-09-11" })], convocatoria, "2026-12-20")).toBe("adjunto");
    expect(estadoRequisito(residencia, [doc("certificado_residencia", "hogar", { expedido_en: "2026-09-10" })], convocatoria, "2026-12-20")).toBe("vencido");
  });

  it("one valid document is enough when several were uploaded", () => {
    const docs = [doc("folio_matricula", "hogar", { expedido_en: "2026-01-01" }), doc("folio_matricula", "hogar", { expedido_en: "2026-11-01" })];
    expect(estadoRequisito(folio, docs, convocatoria, HOY)).toBe("adjunto");
  });
});

describe("fueraDeTermino", () => {
  it("marks documents received after the closing day in Bogota; the closing day is on time", () => {
    expect(fueraDeTermino("2026-12-10T23:59:00-05:00", "2026-12-10")).toBe(false);
    expect(fueraDeTermino("2026-12-11T00:01:00-05:00", "2026-12-10")).toBe(true);
    // 03:00 UTC on the 11th is still the 10th in Bogota.
    expect(fueraDeTermino("2026-12-11T03:00:00Z", "2026-12-10")).toBe(false);
  });
});

describe("faltantes with documents", () => {
  const r = registro({ integrantes: [hijo] });
  it("lists every mandatory requirement that is not adjunto, by person", () => {
    const f = faltantesDocumentos(listaDeChequeo(r, [doc("identidad", "1144555666")], convocatoria, HOY));
    expect(f).toContainEqual({ ruta: "documentos.identidad.1100000001", etiqueta: "Documento de LUIS PEREZ: Tarjeta de identidad" });
    expect(f.map((x) => x.ruta)).not.toContain("documentos.identidad.1144555666");
    expect(f.some((x) => x.ruta.startsWith("documentos.certificado_"))).toBe(true); // certificado_residencia is mandatory
    expect(f.some((x) => x.ruta === "documentos.certificado_sisben.hogar")).toBe(false);
  });
  it("adds nothing when there is no profile, so today's postulaciones keep their faltantes", () => {
    expect(faltantesDocumentos(listaDeChequeo(r, [], null, HOY))).toEqual([]);
    const completo = { solicitante: {}, hogar: { integrantes: [] }, postulacion: { modalidad: "4" as const, obligacion: null, proyecto: null, fuentes: [], recursos: {} } };
    expect(calcularFaltantes(completo, [{ ruta: "documentos.x.hogar", etiqueta: "X" }]).at(-1)).toEqual({ ruta: "documentos.x.hogar", etiqueta: "X" });
    expect(calcularFaltantes(completo)).toEqual(calcularFaltantes(completo, []));
  });
});
