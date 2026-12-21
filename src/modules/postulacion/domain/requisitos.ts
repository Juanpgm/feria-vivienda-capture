// Documents a postulación must attach, by Resolución F.E.V. 4244.0.9.10.386-2026 (article 2, numerals 1 to 9).
// Port of `backend/app/intake/requirements.py` of the SVSH system (the definitive one): same requirement codes,
// numerals, document types, deadlines and state priority, so a document received here means the same thing there
// (docs/integracion-svsh/contrato-documentos.md). Pure: no I/O, the same code runs on screen and on the server.
//
// A requirement is met by ANY of its options (a folio de matrícula OR a proof of possession); a document is matched to
// requirements by its type alone, so one document can meet two of them (the subsidy letter: spouse bond and funding).
// The person is part of the code (`cedula_miembro_<documento>`), as in the SVSH.
import { calcularEdad } from "@/modules/composicion/domain/derivaciones";
import { fechaBogota } from "@/shared/tiempo";
import { CONDICIONES_ESPECIALES, MODALIDADES } from "./catalogos";
import type { Faltante } from "./faltantes";

export type Convocatoria = {
  nombre: string;
  /** Issue date of the convocatoria (YYYY-MM-DD); decides which resolution applies. */
  expedicion: string | null;
  apertura: string;
  cierre: string;
  perfil_documentos: string | null;
  /** When true, a missing mandatory document blocks the validation. Without a stored convocatoria it is on; a stored one carries its own switch. */
  exigir_documentos?: boolean;
  /** No real dates: nothing is measured against an opening or a closing. Only the default convocatoria sets it. */
  sin_fechas?: boolean;
};

/** The 386 applies to convocatorias issued after this date (opening date when the issue date is unknown). */
export const VIGENCIA_386 = "2026-10-28";
export const usa386 = (c: Convocatoria) => (c.expedicion ?? c.apertura) > VIGENCIA_386;

/**
 * What applies while no convocatoria is stored: the documents of the profile are asked for every modality and a
 * missing one keeps the postulación incomplete, with no deadlines. Setting a convocatoria replaces it.
 */
export const CONVOCATORIA_POR_DEFECTO: Convocatoria = {
  nombre: "",
  expedicion: null,
  apertura: "2026-10-29",
  cierre: "9999-12-31",
  perfil_documentos: "vivienda_nueva_damnificados",
  exigir_documentos: true,
  sin_fechas: true,
};

type Referencia = "apertura" | "postulacion";
/** One document type that meets a requirement. With `max_dias`, it must not be issued more than that before its reference date. */
export type Opcion = { tipo: string; etiqueta: string; max_dias?: number; referencia?: Referencia };
export type Requisito = {
  codigo: string;
  etiqueta: string;
  opciones: readonly Opcion[];
  /** Numeral of article 2 that asks for it; null for the supports of what the household declares. */
  numeral: number | null;
  /** Everything listed is mandatory: the minimum of article 2 always, a support only when its condition is declared. */
  obligatorio: boolean;
  motivo: string;
  /** Who it belongs to, to group the list on screen: the person's document number, or "hogar". Not part of the SVSH model. */
  persona: string;
};

type Persona = { numero_documento?: unknown; fecha_nacimiento?: unknown; ocupacion?: unknown; condiciones_especiales?: unknown; condicion_otra?: unknown; parentesco?: unknown };
type Registro = {
  solicitante: Persona & { sisben?: unknown; sisben_grupo?: unknown; nombre_completo?: unknown };
  hogar: { integrantes: readonly (Persona & { nombres_apellidos?: unknown })[] };
  postulacion: { modalidad: string; recursos?: Partial<Record<string, { valor?: number | null } | undefined>> };
};

const HOGAR = "hogar";
const requisito = (codigo: string, etiqueta: string, opciones: readonly Opcion[], numeral: number | null, motivo = "", persona = HOGAR): Requisito => ({ codigo, etiqueta, opciones, numeral, obligatorio: true, motivo, persona });
/** A requirement met by one document type, whose type is the requirement code. */
const unico = (codigo: string, etiqueta: string, numeral: number | null, motivo = "", persona = HOGAR, limite: Pick<Opcion, "max_dias" | "referencia"> = {}) =>
  requisito(codigo, etiqueta, [{ tipo: codigo, etiqueta, ...limite }], numeral, motivo, persona);

const CARTA_SFV: Opcion = { tipo: "carta_asignacion_sfv", etiqueta: "Carta de asignación del Subsidio Familiar de Vivienda (Gobierno Nacional o Caja)" };
/**
 * Numerals 1 and 2. The SVSH asks one or the other by the applicant's civil status (married / marital union); this
 * app's format has a single answer for both ("casado o unión marital"), so it accepts either document. The type of the
 * document received keeps the distinction.
 */
const VINCULO = requisito(
  "vinculo_conyugal",
  "Registro civil de matrimonio o declaración de la unión marital de hecho",
  [
    { tipo: "registro_matrimonio", etiqueta: "Registro civil de matrimonio" },
    { tipo: "declaracion_union_marital", etiqueta: "Escritura pública, acta de conciliación o sentencia de la unión marital" },
    CARTA_SFV,
  ],
  1,
  "Cónyuge o compañero(a) en el hogar. La carta de asignación del subsidio familiar exime",
);
const DEL_HOGAR: readonly Requisito[] = [
  requisito("propiedad_inmueble_afectado", "Propiedad o posesión del inmueble afectado por el sismo", [
    { tipo: "folio_matricula", etiqueta: "Folio de matrícula inmobiliaria", max_dias: 30, referencia: "postulacion" },
    { tipo: "prueba_posesion", etiqueta: "Prueba de posesión material (Ley 1561 de 2012, artículo 11)" },
  ], 5),
  requisito("afectacion_sismo", "Afectación de la vivienda por el sismo del 10 de agosto de 2026", [
    { tipo: "registro_damnificados", etiqueta: "Registro Único de Damnificados (RUD) - EDAN" },
    { tipo: "orden_demolicion", etiqueta: "Acto que ordena la demolición o documento equivalente" },
  ], 6),
  requisito("recursos_vivienda", "Recursos para la adquisición de la vivienda", [
    CARTA_SFV,
    { tipo: "certificado_ahorro_programado", etiqueta: "Certificado de cuenta de ahorro programado" },
    { tipo: "certificacion_credito", etiqueta: "Certificación de crédito bancario, FNA u otra entidad" },
    { tipo: "constancia_cuota_inicial", etiqueta: "Constancia de aportes a la cuota inicial" },
    { tipo: "soporte_fondo_milagro", etiqueta: "Soporte del Fondo Milagro" },
    { tipo: "acuerdo_pago", etiqueta: "Acuerdo de pago autenticado con el oferente del proyecto", max_dias: 90, referencia: "apertura" },
  ], 7),
  requisito("certificado_vecindad", "Certificado de vecindad con el tiempo de residencia en Cali", [{ tipo: "certificado_vecindad", etiqueta: "Certificado de vecindad", max_dias: 90, referencia: "postulacion" }], 8),
  requisito("autorizacion_datos", "Autorización de tratamiento de datos personales firmada por el jefe de hogar", [{ tipo: "autorizacion_datos", etiqueta: "Formato de autorización firmado" }], 9),
];

/**
 * Supports of what a person declares, in the SVSH order. Left: the special conditions of this app's format that call
 * for each one. Asked only from the person who declares the condition, and then mandatory (decision of the Secretaría,
 * 2026-12-20; in the SVSH they are optional score supports asked about the applicant only). The applicant's document
 * keeps the SVSH type; a member's adds their key. Conditions of the format with no SVSH support (indígena, LGBTI, ...)
 * ask for nothing: no rule names a document for them.
 */
const SOPORTES: readonly (readonly [readonly string[], string, string, Opcion?])[] = [
  [["discapacidad"], "certificado_discapacidad", "Certificado de discapacidad"],
  [["victima_conflicto"], "certificado_victima_conflicto", "Certificado de víctima (RUV)"],
  [["mujer_victima_vbg"], "soporte_violencia_genero", "Soporte de víctima de violencia de género"],
  [["campesino"], "soporte_poblacion_campesina", "Soporte de población campesina"],
  [["desmovilizado"], "certificado_reincorporado", "Certificado de reincorporación o desmovilización"],
  [["reciclador"], "certificado_reciclador", "Certificado de reciclador"],
  [["docente_oficial"], "certificado_vinculacion_oficial", "Certificado de docente oficial"],
  [["empleado_publico"], "certificado_vinculacion_distrito", "Certificado de empleado público o trabajador oficial"],
  [["sector_salud"], "certificado_servidor_salud", "Certificado de servidor de la salud"],
  [["miembro_jal"], "certificado_junta_local", "Certificado de miembro de JAL"],
  [["miembro_jac"], "certificado_junta_comunal", "Certificado de miembro de JAC"],
  [["fuerza_publica", "veterano_fuerza_publica"], "certificado_fuerza_publica", "Certificado de miembro o veterano de la Fuerza Pública"],
  [["deportista_alto_rendimiento"], "certificado_deportista", "Certificado de deportista de alto rendimiento"],
  // One condition of the format covers two SVSH supports: either document is accepted.
  [["madre_padre_comunitario"], "certificado_madre_comunitaria", "Certificado de madre o padre comunitario", { tipo: "soporte_cuidador_discapacidad", etiqueta: "Soporte de cuidador de persona con discapacidad" }],
];

/** Profile -> the modalities of this app it covers. The requirements themselves are `requisitosPara`. */
/** For now every modality asks for the same documents, so the profile covers all of them. */
export const PERFILES: Record<string, { modalidades: readonly string[] }> = { vivienda_nueva_damnificados: { modalidades: Object.keys(MODALIDADES) } };

const esFecha = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
function etiquetaIdentidad(p: Persona, hoy: string) {
  if (!esFecha(p.fecha_nacimiento) || p.fecha_nacimiento > hoy) return "Documento de identidad";
  const edad = calcularEdad(p.fecha_nacimiento, hoy);
  return edad < 7 ? "Registro civil de nacimiento" : edad < 18 ? "Tarjeta de identidad" : "Cédula de ciudadanía";
}
/** Key of each member inside the codes: the document number when it is 3 to 15 digits and not repeated, else its position. */
function llavesIntegrantes(integrantes: readonly Persona[]): string[] {
  const llaves: string[] = [];
  integrantes.forEach((m, i) => {
    const numero = String(m.numero_documento ?? "").trim();
    const llave = /^[0-9]{3,15}$/.test(numero) ? numero : `pos${i + 1}`;
    llaves.push(llaves.includes(llave) ? `pos${i + 1}` : llave);
  });
  return llaves;
}
function ingresos(p: Persona, sufijo: string, nombre: string, persona: string): Requisito[] {
  if (p.ocupacion === "empleado") return [unico(`certificacion_laboral_${sufijo}`, `Certificación laboral de ${nombre}`, 4, "Integrante que trabaja como empleado", persona, { max_dias: 90, referencia: "apertura" })];
  if (p.ocupacion === "independiente") return [unico(`declaracion_ingresos_${sufijo}`, `Declaración juramentada de ingresos de ${nombre} (formato FEV)`, 4, "Integrante que trabaja como independiente", persona)];
  return [];
}

function soportes(p: Persona, sufijo: string, nombre: string, persona: string): Requisito[] {
  const suyas = Array.isArray(p.condiciones_especiales) ? (p.condiciones_especiales as string[]) : [];
  // «Otro»: the person wrote which one; its support is asked like the rest, naming it.
  const cual = String(p.condicion_otra ?? "").trim();
  const deOtro = suyas.includes("otro") && cual ? [requisito(`soporte_condicion_otro${sufijo}`, `Soporte de la condición «${cual}» de ${nombre}`, [{ tipo: `soporte_condicion_otro${sufijo}`, etiqueta: "Soporte de la condición especial" }], null, `Declaró otra condición: ${cual}`, persona)] : [];
  return [...SOPORTES.flatMap(([de, tipo, etiqueta, otra]) => {
    const declarada = de.find((cond) => suyas.includes(cond));
    if (!declarada) return [];
    const opciones = [{ tipo, etiqueta }, ...(otra ? [otra] : [])].map((o) => ({ ...o, tipo: o.tipo + sufijo }));
    return [requisito(tipo + sufijo, `${etiqueta} de ${nombre}`, opciones, null, `Declaró: ${CONDICIONES_ESPECIALES[declarada as keyof typeof CONDICIONES_ESPECIALES] ?? declarada}`, persona)];
  }), ...deOtro];
}

/** Display name of each person of the checklist, keyed like `Requisito.persona` (the applicant by document number, each member by their key). */
export function nombresPersonas(r: Registro): Record<string, string> {
  const nombres: Record<string, string> = { [String(r.solicitante.numero_documento ?? "titular")]: String(r.solicitante.nombre_completo ?? "").trim() };
  llavesIntegrantes(r.hogar.integrantes).forEach((llave, i) => (nombres[llave] = String(r.hogar.integrantes[i].nombres_apellidos ?? "").trim() || `Integrante ${i + 1}`));
  return nombres;
}
/** The requirements of this record. Empty without a convocatoria under the 386, without a profile, or for a modality the profile does not cover. */
export function requisitosPara(r: Registro, c: Convocatoria | null, hoy: string = fechaBogota()): Requisito[] {
  const perfil = c?.perfil_documentos ? PERFILES[c.perfil_documentos] : undefined;
  if (!c || !perfil || !usa386(c) || !perfil.modalidades.includes(r.postulacion.modalidad)) return [];
  const titular = String(r.solicitante.numero_documento ?? "titular");
  const llaves = llavesIntegrantes(r.hogar.integrantes);
  const miembros = r.hogar.integrantes.map((m, i) => ({ m, llave: llaves[i], nombre: String(m.nombres_apellidos ?? "").trim() || `miembro ${i + 1}` }));
  const out: Requisito[] = [];
  if (r.hogar.integrantes.some((m) => m.parentesco === "conyuge")) out.push(VINCULO);
  out.push(unico("cedula_titular", "Documento de identificación del titular", 3, "", titular));
  for (const { m, llave, nombre } of miembros) out.push(unico(`cedula_miembro_${llave}`, `${etiquetaIdentidad(m, hoy)} de ${nombre}`, 3, "Miembro del hogar", llave));
  out.push(...ingresos(r.solicitante, "titular", "titular", titular));
  for (const { m, llave, nombre } of miembros) out.push(...ingresos(m, `miembro_${llave}`, nombre, llave));
  out.push(...DEL_HOGAR);

  if (r.solicitante.sisben === true && typeof r.solicitante.sisben_grupo === "string" && "ABCD".includes(r.solicitante.sisben_grupo))
    out.push(unico("certificado_sisben", "Certificado del Sisbén IV", null, "Declaró estar en el Sisbén", titular));
  out.push(...soportes(r.solicitante, "", "titular", titular));
  for (const { m, llave, nombre } of miembros) out.push(...soportes(m, `_miembro_${llave}`, nombre, llave));
  if ((r.postulacion.recursos?.cesantias?.valor ?? 0) > 0) out.push(unico("certificado_cesantias", "Certificado del fondo de cesantías", null, "Declaró cesantías como fuente de recursos"));
  return out;
}

export type DocumentoVigente = { tipo: string; expedido_en: string | null; recibido_en: string };
export type EstadoRequisito = "adjunto" | "vencido" | "sin_fecha" | "pendiente";

const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
/** Best state first, as the SVSH checklist: one good document is enough; an undated one is nearer to good than an expired one. */
const PRIORIDAD: readonly EstadoRequisito[] = ["adjunto", "sin_fecha", "vencido"];

/**
 * State of one requirement given the live documents. A deadline compares the issue date against the opening of the
 * convocatoria or the date of the postulación (this one capped at the closing date).
 */
export function estadoRequisito(q: Requisito, documentos: readonly DocumentoVigente[], c: Convocatoria, fechaPostulacion: string): EstadoRequisito {
  const postulacion = fechaPostulacion < c.cierre ? fechaPostulacion : c.cierre;
  const hallados = new Set<EstadoRequisito>();
  for (const o of q.opciones)
    for (const d of documentos) {
      if (d.tipo !== o.tipo) continue;
      if (o.max_dias === undefined || c.sin_fechas) hallados.add("adjunto");
      else if (!d.expedido_en) hallados.add("sin_fecha");
      else hallados.add(diasEntre(d.expedido_en, o.referencia === "apertura" ? c.apertura : postulacion) > o.max_dias ? "vencido" : "adjunto");
    }
  return PRIORIDAD.find((e) => hallados.has(e)) ?? "pendiente";
}

/** Received after the closing day, in Bogota time (the closing day is on time). A mark only: computed on read, blocks nothing. */
export const fueraDeTermino = (recibidoEn: string, cierre: string) => fechaBogota(new Date(recibidoEn)) > cierre;

export type ItemChequeo = Requisito & { estado: EstadoRequisito };

export function listaDeChequeo(r: Registro, documentos: readonly DocumentoVigente[], c: Convocatoria | null, fechaPostulacion: string, hoy: string = fechaBogota()): ItemChequeo[] {
  return c ? requisitosPara(r, c, hoy).map((q) => ({ ...q, estado: estadoRequisito(q, documentos, c, fechaPostulacion) })) : [];
}

const NOTA: Record<EstadoRequisito, string> = { adjunto: "", pendiente: "", vencido: " (fecha de expedición vencida)", sin_fecha: " (falta la fecha de expedición)" };

/** Mandatory requirements that are not attached, as `faltantes` (article 4, paragraph 2: they block the validation). Same path as the SVSH. */
export function faltantesDocumentos(lista: readonly ItemChequeo[]): Faltante[] {
  return lista.filter((q) => q.obligatorio && q.estado !== "adjunto").map((q) => ({ ruta: `documentos.${q.codigo}`, etiqueta: `Documento: ${q.etiqueta}${NOTA[q.estado]}` }));
}
