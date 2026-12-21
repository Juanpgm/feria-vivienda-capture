// What a stored postulación still lacks before an official can validate it (S8/S11/S13).
// Creation only needs the essentials (schema.ts); validation needs everything listed here. One function, used by the
// summary on screen, by the server on every save (stored as `faltantes`) and by the validation guard.
import { FUENTES_RECURSOS, MODALIDAD_DEUDORES, MODALIDADES_CON_CIERRE, MODALIDADES_CON_PROYECTO, type FuenteRecurso, type Modalidad } from "./catalogos";

export type Faltante = { ruta: string; etiqueta: string };

type Registro = {
  solicitante: Record<string, unknown>;
  hogar: { integrantes: readonly Record<string, unknown>[] };
  postulacion: {
    modalidad: Modalidad;
    obligacion: Record<string, unknown> | null;
    proyecto: Record<string, unknown> | null;
    fuentes: readonly string[];
    recursos: Partial<Record<string, { valor: number | null } | undefined>>;
  };
};

const SOLICITANTE: Record<string, string> = {
  tipo_documento: "Tipo de documento",
  numero_documento: "Número de documento",
  lugar_expedicion: "Lugar de expedición del documento",
  fecha_expedicion: "Fecha de expedición del documento",
  fecha_nacimiento: "Fecha de nacimiento",
  lugar_nacimiento: "Lugar de nacimiento",
  telefono: "Teléfono o celular",
  correo: "Correo electrónico",
  ingreso_mensual: "Ingreso mensual del solicitante",
  genero: "Género",
  ocupacion: "Ocupación",
  direccion: "Dirección de domicilio",
  codigo_division: "Comuna o corregimiento",
  id_barrio_vereda: "Barrio o vereda",
  estrato: "Estrato",
  anios_residencia: "Tiempo de residencia en Cali",
  notificacion_electronica: "Autorización de notificación electrónica",
  caja_compensacion: "Afiliación a caja de compensación",
  sisben: "Afiliación al Sisbén",
};
const INTEGRANTE: Record<string, string> = {
  nombres_apellidos: "nombre completo",
  fecha_nacimiento: "fecha de nacimiento",
  tipo_documento: "tipo de documento",
  numero_documento: "número de documento",
  parentesco: "parentesco",
  estado_civil: "estado civil",
  ocupacion: "ocupación",
  identidad_genero: "identidad de género",
  ingresos: "ingresos mensuales (0 si no tiene)",
};
const OBLIGACION: Record<string, string> = {
  entidad_acreedora: "Entidad acreedora",
  numero_obligacion: "Número de obligación o crédito",
  saldo_adeudado: "Saldo total adeudado",
  estado: "Estado de la obligación",
};
const PROYECTO: Record<string, string> = { nombre: "Nombre del proyecto de vivienda", constructora: "Nombre de la constructora" };

/** Pictures every postulación carries, stored apart from the data. */
const ADJUNTOS: Record<string, string> = {
  documento_frente: "Foto del frente del documento de identidad",
  documento_reverso: "Foto del reverso del documento de identidad",
  firma: "Firma del solicitante",
};

const falta = (v: unknown) => v === null || v === undefined || v === "";
const lista = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : []);

/** Missing pictures among the ones a postulación has (`adjuntos`: the types it holds). */
export const faltantesAdjuntos = (adjuntos: readonly string[]): Faltante[] =>
  Object.entries(ADJUNTOS).filter(([k]) => !adjuntos.includes(k)).map(([k, etiqueta]) => ({ ruta: `adjuntos.${k}`, etiqueta }));

/**
 * `documentos`: mandatory documents still missing (requisitos.ts `faltantesDocumentos`); listed after the data.
 * `adjuntos`: types of the pictures it holds; when they are not known (the form values alone), they are not reported.
 */
export function calcularFaltantes(r: Registro, documentos: readonly Faltante[] = [], adjuntos?: readonly string[]): Faltante[] {
  const out: Faltante[] = adjuntos ? faltantesAdjuntos(adjuntos) : [];
  const s = r.solicitante;
  // Records from before the single name field hold `nombres` + `apellidos`.
  if (falta(s.nombre_completo) && falta(s.nombres)) out.push({ ruta: "solicitante.nombre_completo", etiqueta: "Nombre completo" });
  for (const [k, etiqueta] of Object.entries(SOLICITANTE)) if (falta(s[k])) out.push({ ruta: `solicitante.${k}`, etiqueta });
  if (s.lugar_nacimiento === "exterior" && falta(s.lugar_nacimiento_otro)) out.push({ ruta: "solicitante.lugar_nacimiento_otro", etiqueta: "País o ciudad de nacimiento" });
  if (s.genero === "otro" && falta(s.genero_otro)) out.push({ ruta: "solicitante.genero_otro", etiqueta: "Cuál género" });
  if (s.caja_compensacion === true && falta(s.caja_cual)) out.push({ ruta: "solicitante.caja_cual", etiqueta: "Cuál caja de compensación" });
  if (s.sisben === true && (falta(s.sisben_grupo) || falta(s.sisben_subgrupo))) out.push({ ruta: "solicitante.sisben_grupo", etiqueta: "Grupo y subgrupo del Sisbén" });

  if (s.ocupacion === "empleado" && falta(s.empresa)) out.push({ ruta: "solicitante.empresa", etiqueta: "Empresa donde labora" });
  if (!lista(s.condiciones_especiales).length) out.push({ ruta: "solicitante.condiciones_especiales", etiqueta: "Condición especial (o «Ninguna»)" });
  if (lista(s.condiciones_especiales).includes("otro") && falta(s.condicion_otra)) out.push({ ruta: "solicitante.condicion_otra", etiqueta: "Cuál otra condición especial" });

  r.hogar.integrantes.forEach((m, i) => {
    const quien = `Integrante ${i + 1}`;
    for (const [k, etiqueta] of Object.entries(INTEGRANTE)) if (falta(m[k])) out.push({ ruta: `hogar.integrantes.${i}.${k}`, etiqueta: `${quien}: ${etiqueta}` });
    if (!lista(m.condiciones_especiales).length) out.push({ ruta: `hogar.integrantes.${i}.condiciones_especiales`, etiqueta: `${quien}: condición especial (o «Ninguna»)` });
    if (lista(m.condiciones_especiales).includes("otro") && falta(m.condicion_otra)) out.push({ ruta: `hogar.integrantes.${i}.condicion_otra`, etiqueta: `${quien}: cuál otra condición especial` });
  });

  const p = r.postulacion;
  if (p.modalidad === MODALIDAD_DEUDORES) {
    const o = p.obligacion ?? {};
    for (const [k, etiqueta] of Object.entries(OBLIGACION)) if (falta(o[k])) out.push({ ruta: `postulacion.${k === "estado" ? "estado_obligacion" : k}`, etiqueta });
    if (o.autoriza_giro !== true) out.push({ ruta: "postulacion.autoriza_giro", etiqueta: "Autorización de giro al acreedor" });
  }
  if (MODALIDADES_CON_PROYECTO.includes(p.modalidad)) {
    const pr = p.proyecto ?? {};
    for (const [k, etiqueta] of Object.entries(PROYECTO)) if (falta(pr[k])) out.push({ ruta: `postulacion.${k === "nombre" ? "proyecto_nombre" : k}`, etiqueta });
    if (falta(pr.tipo_vivienda)) out.push({ ruta: "postulacion.tipo_vivienda", etiqueta: "Tipo de proyecto (VIS o VIP)" });
    else if (!pr[pr.tipo_vivienda === "vis" ? "valor_vis" : "valor_vip"]) out.push({ ruta: `postulacion.valor_${pr.tipo_vivienda}`, etiqueta: `Valor de la solución de vivienda ${String(pr.tipo_vivienda).toUpperCase()}` });
  }
  for (const f of p.fuentes) if (falta(p.recursos[f]?.valor)) out.push({ ruta: `postulacion.recursos.${f}.valor`, etiqueta: `Valor de: ${FUENTES_RECURSOS[f as FuenteRecurso]?.etiqueta ?? f}` });
  if (MODALIDADES_CON_CIERRE.includes(p.modalidad) && !p.fuentes.some((f) => (p.recursos[f]?.valor ?? 0) > 0))
    out.push({ ruta: "postulacion.fuentes", etiqueta: "Al menos una fuente de recursos con valor (cierre financiero)" });
  return [...out, ...documentos];
}
