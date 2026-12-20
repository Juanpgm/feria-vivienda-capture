import { describe, expect, it } from "vitest";
import { calcularFaltantes } from "./faltantes";
import { estadoRequisito, faltantesDocumentos, fueraDeTermino, listaDeChequeo, requisitosPara, usa386, type Convocatoria, type DocumentoVigente } from "./requisitos";

const convocatoria: Convocatoria = { nombre: "Damnificados 2026", expedicion: "2026-11-02", apertura: "2026-11-10", cierre: "2026-12-10", perfil_documentos: "vivienda_nueva_damnificados" };
const HOY = "2026-11-20";

type Extra = { integrantes?: Record<string, unknown>[]; modalidad?: string; solicitante?: Record<string, unknown>; cesantias?: number | null };
const registro = (extra: Extra = {}) => ({
  solicitante: { numero_documento: "1144555666", nombre_completo: "ANA PEREZ", fecha_nacimiento: "1985-03-15", ocupacion: "ninguna", sisben: false, condiciones_especiales: ["ninguna"], ...extra.solicitante },
  hogar: { integrantes: extra.integrantes ?? [] },
  postulacion: { modalidad: extra.modalidad ?? "1", recursos: extra.cesantias === undefined ? {} : { cesantias: { valor: extra.cesantias } } },
});
const hijo = { numero_documento: "1100000001", nombres_apellidos: "LUIS PEREZ", fecha_nacimiento: "2015-06-01", parentesco: "hijo", ocupacion: "estudiante", condiciones_especiales: ["ninguna"] };
const conyuge = { ...hijo, numero_documento: "1100000009", nombres_apellidos: "JUAN ROA", parentesco: "conyuge", fecha_nacimiento: "1986-01-01" };
const doc = (tipo: string, expedido_en: string | null = null): DocumentoVigente => ({ tipo, expedido_en, recibido_en: "2026-11-20T10:00:00-05:00" });
const lista = (r: ReturnType<typeof registro>, c: Convocatoria | null = convocatoria) => requisitosPara(r, c, HOY);
const codigos = (r: ReturnType<typeof registro>) => lista(r).map((q) => q.codigo);
const req = (codigo: string, r = registro()) => lista(r).find((q) => q.codigo === codigo)!;

describe("usa386", () => {
  it("applies only to convocatorias issued after 2026-10-28 (opening date when the issue date is missing)", () => {
    expect(usa386(convocatoria)).toBe(true);
    expect(usa386({ ...convocatoria, expedicion: "2026-10-28" })).toBe(false);
    expect(usa386({ ...convocatoria, expedicion: null, apertura: "2026-10-29" })).toBe(true);
  });
});

describe("requisitosPara (same codes, numerals and options as the SVSH requirements_for)", () => {
  it("is empty without a convocatoria, without a profile, before the 386 or for another modality", () => {
    expect(lista(registro(), null)).toEqual([]);
    expect(lista(registro(), { ...convocatoria, perfil_documentos: null })).toEqual([]);
    expect(lista(registro(), { ...convocatoria, expedicion: "2024-05-01" })).toEqual([]);
    expect(lista(registro({ modalidad: "4" }))).toEqual([]);
  });

  it("a single applicant: identity, then the five household requirements, in the SVSH order", () => {
    expect(lista(registro()).map((q) => [q.codigo, q.numeral])).toEqual([
      ["cedula_titular", 3], ["propiedad_inmueble_afectado", 5], ["afectacion_sismo", 6], ["recursos_vivienda", 7], ["certificado_vecindad", 8], ["autorizacion_datos", 9],
    ]);
    expect(lista(registro()).every((q) => q.obligatorio)).toBe(true);
  });

  it("asks the identity document of every member, keyed by document number and labelled by age and name", () => {
    const bebe = { ...hijo, numero_documento: "1100000002", nombres_apellidos: "SARA PEREZ", fecha_nacimiento: "2022-01-01" };
    const ids = lista(registro({ integrantes: [hijo, bebe] })).filter((q) => q.numeral === 3);
    expect(ids.map((q) => [q.codigo, q.etiqueta, q.persona])).toEqual([
      ["cedula_titular", "Cédula de ciudadanía del titular", "1144555666"],
      ["cedula_miembro_1100000001", "Tarjeta de identidad de LUIS PEREZ", "1100000001"],
      ["cedula_miembro_1100000002", "Registro civil de nacimiento de SARA PEREZ", "1100000002"],
    ]);
    // Single-option requirements: the document type is the requirement code.
    expect(ids.map((q) => q.opciones.map((o) => o.tipo))).toEqual([["cedula_titular"], ["cedula_miembro_1100000001"], ["cedula_miembro_1100000002"]]);
  });

  it("keys a member by position when the document number is not 3 to 15 digits", () => {
    expect(codigos(registro({ integrantes: [{ ...hijo, numero_documento: "AB123" }] }))).toContain("cedula_miembro_pos1");
  });

  it("with a spouse, asks the marriage or union document first; the subsidy letter also satisfies it", () => {
    expect(codigos(registro())).not.toContain("vinculo_conyugal");
    const [primero] = lista(registro({ integrantes: [conyuge] }));
    expect(primero).toMatchObject({ codigo: "vinculo_conyugal", obligatorio: true, persona: "hogar" });
    expect(primero.opciones.map((o) => o.tipo)).toEqual(["registro_matrimonio", "declaracion_union_marital", "carta_asignacion_sfv"]);
  });

  it("asks income proof by occupation, for the applicant and each member (numeral 4)", () => {
    const r = registro({ solicitante: { ocupacion: "empleado" }, integrantes: [{ ...hijo, fecha_nacimiento: "1990-01-01", ocupacion: "independiente" }] });
    expect(req("certificacion_laboral_titular", r)).toMatchObject({ numeral: 4, etiqueta: "Certificación laboral de titular", opciones: [{ max_dias: 90, referencia: "apertura" }] });
    expect(req("declaracion_ingresos_miembro_1100000001", r)).toMatchObject({ numeral: 4, etiqueta: "Declaración juramentada de ingresos de LUIS PEREZ (formato FEV)" });
    expect(req("declaracion_ingresos_miembro_1100000001", r).opciones[0].max_dias).toBeUndefined();
    expect(codigos(registro()).some((c) => c.startsWith("certificacion_laboral") || c.startsWith("declaracion_ingresos"))).toBe(false);
  });

  it("offers the alternatives of each household requirement, with their own deadlines", () => {
    expect(req("propiedad_inmueble_afectado").opciones).toMatchObject([{ tipo: "folio_matricula", max_dias: 30, referencia: "postulacion" }, { tipo: "prueba_posesion" }]);
    expect(req("afectacion_sismo").opciones.map((o) => o.tipo)).toEqual(["registro_damnificados", "orden_demolicion"]);
    expect(req("recursos_vivienda").opciones.map((o) => o.tipo)).toEqual(["carta_asignacion_sfv", "certificado_ahorro_programado", "certificacion_credito", "constancia_cuota_inicial", "soporte_fondo_milagro", "acuerdo_pago"]);
    expect(req("recursos_vivienda").opciones.at(-1)).toMatchObject({ max_dias: 90, referencia: "apertura" });
    expect(req("certificado_vecindad").opciones).toMatchObject([{ tipo: "certificado_vecindad", max_dias: 90, referencia: "postulacion" }]);
  });

  it("offers score supports as optional: Sisbén, the conditions of anyone in the household, cesantías with a value", () => {
    const r = registro({ solicitante: { sisben: true, sisben_grupo: "B", condiciones_especiales: ["victima_conflicto", "veterano_fuerza_publica", "indigena"] }, integrantes: [{ ...hijo, condiciones_especiales: ["discapacidad"] }], cesantias: 1_000_000 });
    const opcionales = lista(r).filter((q) => !q.obligatorio);
    expect(opcionales.map((q) => q.codigo)).toEqual(["certificado_sisben", "certificado_discapacidad", "certificado_victima_conflicto", "certificado_fuerza_publica", "certificado_cesantias"]);
    expect(opcionales.every((q) => q.numeral === null && q.motivo === "Soporte para el puntaje")).toBe(true);
    expect(codigos(registro({ cesantias: 0 }))).not.toContain("certificado_cesantias");
    expect(codigos(registro({ solicitante: { sisben: true, sisben_grupo: null } }))).not.toContain("certificado_sisben");
  });

  it("the condition that covers two SVSH supports offers both documents", () => {
    const r = registro({ solicitante: { condiciones_especiales: ["madre_padre_comunitario"] } });
    expect(req("certificado_madre_comunitaria", r).opciones.map((o) => o.tipo)).toEqual(["certificado_madre_comunitaria", "soporte_cuidador_discapacidad"]);
  });
});

describe("estadoRequisito", () => {
  const identidad = req("cedula_titular");
  const propiedad = req("propiedad_inmueble_afectado");
  const recursos = req("recursos_vivienda");
  const vecindad = req("certificado_vecindad");

  it("is pendiente without a document of one of its types and adjunto with one (no deadline)", () => {
    expect(estadoRequisito(identidad, [], convocatoria, HOY)).toBe("pendiente");
    expect(estadoRequisito(identidad, [doc("cedula_titular")], convocatoria, HOY)).toBe("adjunto");
    expect(estadoRequisito(identidad, [doc("cedula_miembro_1100000001")], convocatoria, HOY)).toBe("pendiente");
  });

  it("any option satisfies the requirement, each under its own deadline", () => {
    expect(estadoRequisito(propiedad, [doc("prueba_posesion")], convocatoria, HOY)).toBe("adjunto");
    expect(estadoRequisito(propiedad, [doc("folio_matricula")], convocatoria, HOY)).toBe("sin_fecha");
  });

  it("folio de matrícula: at most 30 days before the postulación", () => {
    expect(estadoRequisito(propiedad, [doc("folio_matricula", "2026-10-21")], convocatoria, HOY)).toBe("adjunto");
    expect(estadoRequisito(propiedad, [doc("folio_matricula", "2026-10-20")], convocatoria, HOY)).toBe("vencido");
  });

  it("acuerdo de pago: at most 90 days before the opening", () => {
    expect(estadoRequisito(recursos, [doc("acuerdo_pago", "2026-08-12")], convocatoria, HOY)).toBe("adjunto");
    expect(estadoRequisito(recursos, [doc("acuerdo_pago", "2026-08-11")], convocatoria, HOY)).toBe("vencido");
  });

  it("certificado de vecindad: 90 days before the postulación, capped at the closing date", () => {
    // Applied on 2026-12-20, after the closing (2026-12-10): the reference is the closing date.
    expect(estadoRequisito(vecindad, [doc("certificado_vecindad", "2026-09-11")], convocatoria, "2026-12-20")).toBe("adjunto");
    expect(estadoRequisito(vecindad, [doc("certificado_vecindad", "2026-09-10")], convocatoria, "2026-12-20")).toBe("vencido");
  });

  it("with several documents the best state wins: adjunto, then sin_fecha, then vencido (SVSH priority)", () => {
    const viejo = doc("folio_matricula", "2026-01-01");
    expect(estadoRequisito(propiedad, [viejo, doc("folio_matricula", "2026-11-01")], convocatoria, HOY)).toBe("adjunto");
    expect(estadoRequisito(propiedad, [viejo, doc("folio_matricula")], convocatoria, HOY)).toBe("sin_fecha");
  });

  it("one subsidy letter satisfies both the spouse bond and the funding requirement", () => {
    const r = registro({ integrantes: [conyuge] });
    const l = listaDeChequeo(r, [doc("carta_asignacion_sfv")], convocatoria, HOY, HOY);
    expect(l.filter((q) => q.estado === "adjunto").map((q) => q.codigo)).toEqual(["vinculo_conyugal", "recursos_vivienda"]);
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
  const r = registro({ integrantes: [hijo], solicitante: { sisben: true, sisben_grupo: "A" } });
  it("lists every mandatory requirement that is not adjunto under documentos.<codigo>, as the SVSH does", () => {
    const f = faltantesDocumentos(listaDeChequeo(r, [doc("cedula_titular"), doc("folio_matricula")], convocatoria, HOY, HOY));
    expect(f).toContainEqual({ ruta: "documentos.cedula_miembro_1100000001", etiqueta: "Documento: Tarjeta de identidad de LUIS PEREZ" });
    expect(f).toContainEqual({ ruta: "documentos.propiedad_inmueble_afectado", etiqueta: "Documento: Propiedad o posesión del inmueble afectado por el sismo (falta la fecha de expedición)" });
    expect(f.map((x) => x.ruta)).not.toContain("documentos.cedula_titular");
    expect(f.map((x) => x.ruta)).not.toContain("documentos.certificado_sisben"); // optional
  });
  it("adds nothing when there is no profile, so today's postulaciones keep their faltantes", () => {
    expect(faltantesDocumentos(listaDeChequeo(r, [], null, HOY))).toEqual([]);
    const completo = { solicitante: {}, hogar: { integrantes: [] }, postulacion: { modalidad: "4" as const, obligacion: null, proyecto: null, fuentes: [], recursos: {} } };
    expect(calcularFaltantes(completo, [{ ruta: "documentos.x", etiqueta: "X" }]).at(-1)).toEqual({ ruta: "documentos.x", etiqueta: "X" });
    expect(calcularFaltantes(completo)).toEqual(calcularFaltantes(completo, []));
  });
});
