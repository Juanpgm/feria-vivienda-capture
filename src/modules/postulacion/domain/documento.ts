// File rules of the documents of a postulación. Same limits as the SVSH system (docs/integracion-svsh/contrato-documentos.md):
// PDF, JPEG or PNG checked by their first bytes, 10 MiB, 60 live documents per postulación.
import { z } from "zod";
import { fechaBogota } from "@/shared/tiempo";
import { PERFILES } from "./requisitos";

export const EXTENSIONES = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" } as const;
export type MimeDocumento = keyof typeof EXTENSIONES;
export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_DOCUMENTOS = 60;

export class DocumentoError extends Error {
  constructor(
    readonly status: 409 | 413 | 415 | 422,
    message: string,
  ) {
    super(message);
  }
}

const fechaReal = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const fecha = (mensaje: string) => z.string().refine(fechaReal, mensaje);

const metaSchema = z.object({
  // Document type of the SVSH contract; the person is part of it (cedula_miembro_<documento>).
  tipo: z.string().regex(/^[a-z0-9_]{1,64}$/, "Tipo de documento inválido"),
  // No path separators nor control characters: the name is only ever shown, never used as a path.
  nombre: z.string().trim().min(1, "Falta el nombre del archivo").max(255, "El nombre del archivo es demasiado largo").regex(/^[^/\\\u0000-\u001f\u007f]+$/, "El nombre del archivo tiene caracteres no permitidos"),
  mime: z.enum(Object.keys(EXTENSIONES) as [MimeDocumento, ...MimeDocumento[]], { error: "Solo se aceptan archivos PDF, JPG o PNG" }),
  bytes: z.number().int().min(1, "El archivo está vacío"),
  expedido_en: z
    .union([z.literal(""), z.null(), fecha("Fecha de expedición inválida")])
    .optional()
    .transform((v) => v || null),
});
export type MetaDocumento = z.output<typeof metaSchema>;

/** Metadata the browser declares before uploading. The content is checked later, on the stored bytes (`coincideContenido`). */
export function leerMeta(cuerpo: unknown, hoy: string = fechaBogota()): MetaDocumento {
  const tamano = (cuerpo as { bytes?: unknown } | null)?.bytes;
  if (typeof tamano === "number" && tamano > MAX_BYTES) throw new DocumentoError(413, "El archivo supera el máximo de 10 MB");
  const r = metaSchema.safeParse(cuerpo);
  if (!r.success) {
    const enMime = r.error.issues.some((i) => i.path[0] === "mime");
    throw new DocumentoError(enMime ? 415 : 422, r.error.issues[0].message);
  }
  const e = r.data.expedido_en;
  if (e && (e > hoy || e < "1900-01-01")) throw new DocumentoError(422, e > hoy ? "La fecha de expedición no puede ser futura" : "Fecha de expedición inválida");
  return r.data;
}

export const MOTIVO_RECHAZO_MIN = 100;
export const MOTIVO_RECHAZO_MAX = 1000;
const revisionSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("validado") }),
  z.object({
    decision: z.literal("rechazado"),
    motivo: z.string({ error: "Escriba la justificación del rechazo" }).trim().min(MOTIVO_RECHAZO_MIN, `La justificación debe tener al menos ${MOTIVO_RECHAZO_MIN} caracteres`).max(MOTIVO_RECHAZO_MAX, `La justificación no puede pasar de ${MOTIVO_RECHAZO_MAX} caracteres`),
  }),
]);
export type RevisionPedida = z.output<typeof revisionSchema>;
/** What an admin sends when they review a document: validate it, or reject it with a justification of at least 100 characters. */
export function leerRevision(cuerpo: unknown): RevisionPedida {
  const r = revisionSchema.safeParse(cuerpo);
  if (!r.success) throw new DocumentoError(422, r.error.issues[0].message);
  return r.data;
}

const FIRMAS: Record<MimeDocumento, readonly number[]> = {
  "application/pdf": [0x25, 0x50, 0x44, 0x46, 0x2d], // %PDF-
  "image/jpeg": [0xff, 0xd8, 0xff],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
};
/** True when the stored bytes start as the declared type does (magic bytes). */
export const coincideContenido = (mime: MimeDocumento, datos: Uint8Array) => FIRMAS[mime].every((b, i) => datos[i] === b);

/** The single active convocatoria (configuracion/postulaciones.convocatoria): only what the deadlines need. */
export const convocatoriaSchema = z
  .object({
    nombre: z.string().trim().min(1, "Escriba el nombre de la convocatoria").max(160),
    expedicion: z.union([z.literal(""), z.null(), fecha("Fecha de expedición inválida")]).optional().transform((v) => v || null),
    apertura: fecha("Fecha de apertura inválida"),
    cierre: fecha("Fecha de cierre inválida"),
    perfil_documentos: z.union([z.literal(""), z.null(), z.enum(Object.keys(PERFILES) as [string, ...string[]], { error: "Perfil de documentos desconocido" })]).optional().transform((v) => v || null),
    exigir_documentos: z.boolean().nullish().transform((v) => v === true),
  })
  .refine((v) => v.apertura <= v.cierre, { path: ["cierre"], message: "El cierre no puede ser anterior a la apertura" });
