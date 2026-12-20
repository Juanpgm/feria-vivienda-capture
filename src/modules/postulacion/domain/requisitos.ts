// Documents a postulación must attach, by Resolución F.E.V. 4244.0.9.10.386-2026 (article 2, numerals 1 to 9), ported
// from `requirements_for` of the SVSH system so both apps ask for the same things under the same names
// (docs/integracion-svsh/contrato-documentos.md). Pure: no I/O, the same code runs on screen and on the server.
//
// PROVISIONAL: the `tipo` codes and `numeral` values below come from a paraphrase of the SVSH rules, not from its
// source (`backend/app/intake/requirements.py`). Check them against that file before real use; only this table changes.
import { calcularEdad } from "@/modules/composicion/domain/derivaciones";
import { fechaBogota } from "@/shared/tiempo";
import type { Faltante } from "./faltantes";

export type Convocatoria = {
  nombre: string;
  /** Issue date of the convocatoria (YYYY-MM-DD); decides which resolution applies. */
  expedicion: string | null;
  apertura: string;
  cierre: string;
  perfil_documentos: string | null;
};

/** The 386 applies to convocatorias issued after this date (opening date when the issue date is unknown). */
export const VIGENCIA_386 = "2026-10-28";
export const usa386 = (c: Convocatoria) => (c.expedicion ?? c.apertura) > VIGENCIA_386;

/** A document must not be issued more than `dias` days before its reference date. */
type Plazo = { dias: number; desde: "apertura" | "postulacion" };
type Persona = { numero_documento?: unknown; fecha_nacimiento?: unknown; ocupacion?: unknown; condiciones_especiales?: unknown; parentesco?: unknown };
type Registro = {
  solicitante: Persona & { nombre_completo?: unknown; sisben?: unknown };
  hogar: { integrantes: readonly (Persona & { nombres_apellidos?: unknown })[] };
  postulacion: { modalidad: string; fuentes: readonly string[] };
};
type Fila = {
  tipo: string;
  etiqueta: string;
  /** Numeral of article 2 that asks for it; null = PROVISIONAL, to be filled from the SVSH source. */
  numeral: string | null;
  obligatorio: boolean;
  plazo?: Plazo;
  /** Household rows: asked once when the record matches. */
  hogar?: (r: Registro) => boolean;
  /** Person rows: asked for each person (applicant and members) that matches. */
  persona?: (p: Persona) => boolean;
};

const HOGAR = "hogar";
const siempre = () => true;
const conCondicion = (p: Persona) => Array.isArray(p.condiciones_especiales) && p.condiciones_especiales.some((c) => c !== "ninguna");

/** Profile -> the modalities it applies to and its rows. A new modality is a new entry here, not new code. */
export const PERFILES: Record<string, { modalidades: readonly string[]; filas: readonly Fila[] }> = {
  vivienda_nueva_damnificados: {
    modalidades: ["1"],
    filas: [
      { tipo: "identidad", etiqueta: "Documento de identidad", numeral: null, obligatorio: true, persona: siempre },
      { tipo: "matrimonio_union", etiqueta: "Registro de matrimonio o declaración de unión marital", numeral: null, obligatorio: true, hogar: (r) => r.hogar.integrantes.some((m) => m.parentesco === "conyuge") },
      { tipo: "ingresos_empleado", etiqueta: "Certificado laboral del empleador", numeral: null, obligatorio: true, plazo: { dias: 90, desde: "apertura" }, persona: (p) => p.ocupacion === "empleado" },
      { tipo: "ingresos_independiente", etiqueta: "Soporte de ingresos como independiente", numeral: null, obligatorio: true, persona: (p) => p.ocupacion === "independiente" },
      { tipo: "folio_matricula", etiqueta: "Folio de matrícula inmobiliaria", numeral: null, obligatorio: true, plazo: { dias: 30, desde: "postulacion" }, hogar: siempre },
      { tipo: "soporte_dano", etiqueta: "Soporte del daño de la vivienda", numeral: null, obligatorio: true, hogar: siempre },
      { tipo: "acuerdo_pago", etiqueta: "Acuerdo de pago o soporte de financiación", numeral: null, obligatorio: true, plazo: { dias: 90, desde: "apertura" }, hogar: siempre },
      { tipo: "certificado_residencia", etiqueta: "Certificado de residencia", numeral: null, obligatorio: true, plazo: { dias: 90, desde: "postulacion" }, hogar: siempre },
      { tipo: "autorizacion_datos", etiqueta: "Autorización de tratamiento de datos", numeral: null, obligatorio: true, hogar: siempre },
      // Score supports: never mandatory.
      { tipo: "certificado_sisben", etiqueta: "Certificado del Sisbén", numeral: null, obligatorio: false, hogar: (r) => r.solicitante.sisben === true },
      { tipo: "certificado_condicion", etiqueta: "Certificado de la condición especial", numeral: null, obligatorio: false, persona: conCondicion },
      { tipo: "certificado_cesantias", etiqueta: "Certificado de cesantías", numeral: null, obligatorio: false, hogar: (r) => r.postulacion.fuentes.includes("cesantias") },
    ],
  },
};

export type Requisito = {
  tipo: string;
  /** Document number of the person it belongs to, or "hogar". */
  persona: string;
  nombre_persona: string | null;
  etiqueta: string;
  numeral: string | null;
  obligatorio: boolean;
  plazo: Plazo | null;
};

/** Identity document a person holds at their age (registro civil under 7, tarjeta de identidad under 18). */
function etiquetaIdentidad(p: Persona, hoy: string) {
  const edad = typeof p.fecha_nacimiento === "string" && p.fecha_nacimiento ? calcularEdad(p.fecha_nacimiento, hoy) : 18;
  return edad < 7 ? "Registro civil de nacimiento" : edad < 18 ? "Tarjeta de identidad" : "Cédula de ciudadanía";
}

/** The requirements of this record. Empty without a convocatoria under the 386, without a profile, or for a modality the profile does not cover. */
export function requisitosPara(r: Registro, c: Convocatoria | null, hoy: string = fechaBogota()): Requisito[] {
  const perfil = c?.perfil_documentos ? PERFILES[c.perfil_documentos] : undefined;
  if (!c || !perfil || !usa386(c) || !perfil.modalidades.includes(r.postulacion.modalidad)) return [];
  const personas = [
    { p: r.solicitante as Persona, nombre: r.solicitante.nombre_completo },
    ...r.hogar.integrantes.map((m) => ({ p: m as Persona, nombre: m.nombres_apellidos })),
  ].filter((x) => typeof x.p.numero_documento === "string" && x.p.numero_documento);
  const out: Requisito[] = [];
  for (const f of perfil.filas) {
    const base = { tipo: f.tipo, numeral: f.numeral, obligatorio: f.obligatorio, plazo: f.plazo ?? null };
    if (f.hogar?.(r)) out.push({ ...base, persona: HOGAR, nombre_persona: null, etiqueta: f.etiqueta });
    if (f.persona)
      for (const { p, nombre } of personas)
        if (f.persona(p)) out.push({ ...base, persona: String(p.numero_documento), nombre_persona: nombre ? String(nombre) : null, etiqueta: f.tipo === "identidad" ? etiquetaIdentidad(p, hoy) : f.etiqueta });
  }
  return out;
}

export type DocumentoVigente = { tipo: string; persona: string; expedido_en: string | null; recibido_en: string };
export type EstadoRequisito = "adjunto" | "vencido" | "sin_fecha" | "pendiente";

const restarDias = (fecha: string, dias: number) => new Date(Date.parse(`${fecha}T00:00:00Z`) - dias * 86_400_000).toISOString().slice(0, 10);

/**
 * State of one requirement given the live documents. With a deadline, the issue date is compared against the opening
 * of the convocatoria or the date of the postulación (this one capped at the closing date).
 */
export function estadoRequisito(q: Requisito, documentos: readonly DocumentoVigente[], c: Convocatoria, fechaPostulacion: string): EstadoRequisito {
  const suyos = documentos.filter((d) => d.tipo === q.tipo && d.persona === q.persona);
  if (!suyos.length) return "pendiente";
  if (!q.plazo) return "adjunto";
  const referencia = q.plazo.desde === "apertura" ? c.apertura : fechaPostulacion < c.cierre ? fechaPostulacion : c.cierre;
  const limite = restarDias(referencia, q.plazo.dias);
  if (suyos.some((d) => d.expedido_en && d.expedido_en >= limite)) return "adjunto";
  return suyos.some((d) => d.expedido_en) ? "vencido" : "sin_fecha";
}

/** Received after the closing day, in Bogota time (the closing day is on time). A mark only: computed on read, blocks nothing. */
export const fueraDeTermino = (recibidoEn: string, cierre: string) => fechaBogota(new Date(recibidoEn)) > cierre;

export type ItemChequeo = Requisito & { estado: EstadoRequisito };

export function listaDeChequeo(r: Registro, documentos: readonly DocumentoVigente[], c: Convocatoria | null, fechaPostulacion: string, hoy: string = fechaBogota()): ItemChequeo[] {
  return c ? requisitosPara(r, c, hoy).map((q) => ({ ...q, estado: estadoRequisito(q, documentos, c, fechaPostulacion) })) : [];
}

const NOTA: Record<EstadoRequisito, string> = { adjunto: "", pendiente: "", vencido: " (fecha de expedición vencida)", sin_fecha: " (falta la fecha de expedición)" };

/** Mandatory requirements that are not attached, as `faltantes` (article 4, paragraph 2: they block the validation). */
export function faltantesDocumentos(lista: readonly ItemChequeo[]): Faltante[] {
  return lista
    .filter((q) => q.obligatorio && q.estado !== "adjunto")
    .map((q) => ({
      ruta: `documentos.${q.tipo}.${q.persona}`,
      etiqueta: `${q.persona === HOGAR ? "Documento del hogar" : `Documento de ${q.nombre_persona ?? q.persona}`}: ${q.etiqueta}${NOTA[q.estado]}`,
    }));
}
