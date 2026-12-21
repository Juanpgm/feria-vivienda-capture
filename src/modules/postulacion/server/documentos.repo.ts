// Server-only. Documents of a postulación (Resolución 386): the record lives in Firestore, the file in the private S3
// bucket (same one as the visit files, prefix postulaciones/).
//   postulantes_subsidios_emergencia/{id}/documentos/{id_documento}   one per uploaded file; withdrawn ones are kept
//   configuracion/postulaciones.convocatoria                         the single active convocatoria (deadlines, profile)
// Field names follow bronze_app.documento of the SVSH system (docs/integracion-svsh/contrato-documentos.md).
//
// Upload is two steps: `prepararDocumento` validates the declared metadata and returns a presigned create-only PUT
// (type and size are signed); `confirmarDocumento` reads the stored bytes, checks them against the declared type and
// only then counts the document. A file that never passes the check never counts and is removed.
import { createHash, randomUUID } from "node:crypto";
import { FieldValue, type DocumentReference } from "firebase-admin/firestore";
import { PDFDocument } from "pdf-lib";
import type { AdjuntoValidado } from "@/modules/documentos/server/adjuntos.repo";
import { adminDb } from "@/shared/firebase/admin";
import { borrarObjeto, firmarLectura, firmarSubida, guardarObjeto, leerObjeto, SUBIDA_SEGUNDOS } from "@/shared/s3";
import { isoBogota } from "@/shared/tiempo";
import { coincideContenido, convocatoriaSchema, DocumentoError, EXTENSIONES, MAX_DOCUMENTOS, type MetaDocumento, type MimeDocumento, type RevisionPedida } from "../domain/documento";
import { calcularFaltantes } from "../domain/faltantes";
import { CONVOCATORIA_POR_DEFECTO, faltantesDocumentos, fueraDeTermino, listaDeChequeo, nombresPersonas, type Convocatoria, type DocumentoVigente } from "../domain/requisitos";
import { leerConfig, refConfig } from "./config";
import { COLECCION, PostulacionError, type Actor } from "./postulaciones.repo";

const db = () => adminDb();
const refPostulacion = (id: string) => db().collection(COLECCION).doc(id);
/** Who acts when there is no staff session: the citizen holding the upload permission of this postulación. */
const quien = (actor: Actor | null) => actor?.correo ?? "ciudadano";

// ---- convocatoria ----
/** The convocatoria an admin set, or null. */
export async function convocatoriaGuardada(): Promise<Convocatoria | null> {
  const r = convocatoriaSchema.safeParse((await leerConfig()).convocatoria);
  return r.success ? r.data : null;
}
/** The one that applies: the stored one, or the default (documents offered, nothing demanded) when there is none. */
export async function convocatoriaActual(): Promise<Convocatoria> {
  return (await convocatoriaGuardada()) ?? CONVOCATORIA_POR_DEFECTO;
}
export async function fijarConvocatoria(c: Convocatoria | null, actor: Actor) {
  await refConfig().set({ convocatoria: c, convocatoria_actualizada_en: FieldValue.serverTimestamp(), convocatoria_actualizada_por: actor.correo }, { merge: true });
  await db().collection("auditoria_enlace_postulaciones").add({ accion: "convocatoria", convocatoria: c, por_uid: actor.uid, por_correo: actor.correo, en: FieldValue.serverTimestamp() });
}

// ---- documents ----
/** Decision of an admin on a document: who took it, when, and (for a rejection) why. */
export type Revision = { estado: "validado" | "rechazado"; motivo: string | null; por: string; en: string };
export type DocumentoVista = DocumentoVigente & { id_documento: string; revision: Revision | null; nombre: string; mime: string; bytes: number; sha256: string; actor: string; origen: string; fuera_de_termino: boolean };

type Guardado = { tipo: string; nombre: string; mime: MimeDocumento; bytes: number; sha256?: string; key: string; expedido_en: string | null; recibido_en?: string; actor: string; origen: string; confirmado: boolean; retirado_en?: string | null; creado_ms?: number; /** Made by this server from the two photos. */ generado?: boolean; rechazado?: boolean; revision?: Revision };

async function guardados(ref: DocumentReference) {
  return (await ref.collection("documentos").get()).docs.map((s) => ({ id: s.id, ...(s.data() as Guardado) }));
}
/** Live set: confirmed and not withdrawn. */
const vigentes = (todos: Awaited<ReturnType<typeof guardados>>) => todos.filter((d) => d.confirmado && !d.retirado_en).map((d) => ({ ...d, recibido_en: String(d.recibido_en) }));

async function abierta(id: string) {
  const ref = refPostulacion(id);
  const d = (await ref.get()).data();
  if (!d) throw new PostulacionError(404, "Postulación no encontrada");
  if (d.estado === "valido") throw new PostulacionError(409, "La postulación ya fue validada y no se puede modificar");
  return { ref, d };
}

/** The checklist of a postulación and (for staff) its live documents. */
export async function chequeo(id: string) {
  const ref = refPostulacion(id);
  const [snap, todos, c] = await Promise.all([ref.get(), guardados(ref), convocatoriaActual()]);
  const d = snap.data();
  if (!d) throw new PostulacionError(404, "Postulación no encontrada");
  const docs = vigentes(todos);
  const documentos: DocumentoVista[] = docs.map((x) => ({
    id_documento: x.id, revision: x.revision ?? null, tipo: x.tipo, nombre: x.nombre, mime: x.mime, bytes: x.bytes, sha256: String(x.sha256), expedido_en: x.expedido_en,
    recibido_en: String(x.recibido_en), actor: x.actor, origen: x.origen, fuera_de_termino: !c.sin_fechas && fueraDeTermino(String(x.recibido_en), c.cierre),
  }));
  return {
    convocatoria: c.sin_fechas ? null : { nombre: c.nombre, apertura: c.apertura, cierre: c.cierre, exigir_documentos: c.exigir_documentos === true },
    exigir_documentos: c.exigir_documentos === true,
    requisitos: listaDeChequeo(d as never, documentos, c, String(d.fecha_bogota)),
    personas: nombresPersonas(d as never),
    documentos,
    editable: d.estado !== "valido",
  };
}

/**
 * Rewrites `faltantes` of a postulación with its data and its documents as they are now. Called after every change of
 * documents, after create/edit, and right before validating (so a record saved before the convocatoria existed, or
 * between two writes, is never validated on a stale list).
 */
export async function recalcularFaltantes(id: string) {
  const ref = refPostulacion(id);
  const [snap, todos, c] = await Promise.all([ref.get(), guardados(ref), convocatoriaActual()]);
  const d = snap.data();
  if (!d || d.estado === "valido") return;
  // Documents count as missing only while the convocatoria demands them; otherwise they are received and shown, nothing more.
  const lista = c.exigir_documentos ? listaDeChequeo(d as never, vigentes(todos), c, String(d.fecha_bogota)) : [];
  const faltantes = calcularFaltantes(d as never, faltantesDocumentos(lista), (d.adjuntos as string[] | undefined) ?? []);
  await ref.update({ faltantes, completa: faltantes.length === 0 });
  return faltantes;
}

/** Step 1: validated metadata -> a record waiting for its file, and the presigned PUT to send it. */
export async function prepararDocumento(id: string, meta: MetaDocumento, actor: Actor | null, ahora = Date.now()) {
  const { ref, d } = await abierta(id);
  const [todos, c] = await Promise.all([guardados(ref), convocatoriaActual()]);
  // Only document types this postulación is asked for (the type names the person, so only its own people).
  const pedido = listaDeChequeo(d as never, [], c, String(d.fecha_bogota)).some((q) => q.opciones.some((o) => o.tipo === meta.tipo));
  if (!pedido) throw new DocumentoError(422, "Este documento no hace parte de los requisitos de la postulación");
  // The cap counts live documents, plus uploads still in flight: a prepared record holds a slot only while its upload
  // link lives, so abandoned or failed uploads free themselves and can never lock the postulación.
  // ponytail: approximate cap (no transaction); expired and rejected records stay as small rows, bounded by the per-IP brake.
  const enCurso = (x: Guardado) => !x.confirmado && !x.rechazado && ahora - (x.creado_ms ?? 0) < SUBIDA_SEGUNDOS * 1000;
  if (todos.filter((x) => (x.confirmado && !x.retirado_en) || enCurso(x)).length >= MAX_DOCUMENTOS) throw new DocumentoError(409, `La postulación ya tiene el máximo de ${MAX_DOCUMENTOS} documentos`);
  const idDocumento = randomUUID();
  const key = `postulaciones/${id}/documentos/${idDocumento}.${EXTENSIONES[meta.mime]}`;
  // Sign first: if the link cannot be issued, no record is left behind.
  const subida = await firmarSubida(key, meta.mime, meta.bytes);
  const registro: Guardado = { ...meta, key, actor: quien(actor), origen: actor ? "funcionario" : "publico", confirmado: false, creado_ms: ahora };
  await ref.collection("documentos").doc(idDocumento).set({ ...registro, creado_en: FieldValue.serverTimestamp() });
  return { id_documento: idDocumento, ...subida };
}

/** Step 2: the file is in the bucket; check its real content and count it. Idempotent. */
export async function confirmarDocumento(id: string, idDocumento: string, actor: Actor | null) {
  const { ref } = await abierta(id);
  const refDoc = ref.collection("documentos").doc(idDocumento);
  const g = (await refDoc.get()).data() as Guardado | undefined;
  if (!g || g.retirado_en || g.rechazado) throw new PostulacionError(404, "Documento no encontrado");
  if (!g.confirmado) {
    // The cap is checked again here: a slot reserved at prepare expires, so the reservation alone does not bound how
    // many prepared uploads could be confirmed later.
    if (vigentes(await guardados(ref)).length >= MAX_DOCUMENTOS) {
      await borrarObjeto(g.key);
      await refDoc.update({ rechazado: true });
      throw new DocumentoError(409, `La postulación ya tiene el máximo de ${MAX_DOCUMENTOS} documentos`);
    }
    const datos = await leerObjeto(g.key);
    if (!datos) throw new DocumentoError(409, "El archivo todavía no se ha recibido. Intente subirlo de nuevo.");
    if (datos.length !== g.bytes || !coincideContenido(g.mime, datos)) {
      await borrarObjeto(g.key);
      // The record is kept, marked: its upload link may still store another file under this key, and the key must stay
      // known so that deleting the postulación removes it too. A rejected record never counts and cannot be confirmed.
      await refDoc.update({ rechazado: true });
      throw new DocumentoError(415, "El contenido del archivo no corresponde a un PDF, JPG o PNG válido");
    }
    const recibido = isoBogota();
    await refDoc.update({ confirmado: true, sha256: createHash("sha256").update(datos).digest("hex"), recibido_en: recibido, recibido_ts: FieldValue.serverTimestamp() });
    await ref.collection("historial").add({ tipo: "documento", accion: "subir", documento_tipo: g.tipo, por_uid: actor?.uid ?? null, por_nombre: actor?.correo ?? "Ciudadano (formulario público)", en: FieldValue.serverTimestamp() });
  }
  return { id_documento: idDocumento, faltantes: await recalcularFaltantes(id) };
}

/** File name of the PDF made here from the two photos. A person's file may be named the same: `generado` tells them apart. */
const NOMBRE_IDENTIDAD = "documento-identidad.pdf";

/**
 * The two photos of the applicant's document, joined in one PDF (a page per side) and counted as the identity
 * requirement, so a document already read on the device is not asked again in the documents step. Server-built from
 * images this request already validated, so there is no upload to confirm. Adds nothing (and the step asks for the
 * document as usual) without both sides, with a format a PDF cannot hold, when the postulación is not asked for it, or
 * when it already has one (other than `salvo`, the one about to be replaced). Tells whether it added the document.
 */
export async function adjuntarIdentidad(id: string, adjuntos: readonly AdjuntoValidado[], actor: Actor | null, salvo?: string): Promise<boolean> {
  const tipo = "cedula_titular";
  const fotos = (["documento_frente", "documento_reverso"] as const).map((t) => adjuntos.find((a) => a.tipo === t));
  // pdf-lib embeds JPEG and PNG only.
  if (!fotos.every((f): f is AdjuntoValidado => !!f && f.mime !== "image/webp")) return false;
  const { ref, d } = await abierta(id);
  const [todos, c] = await Promise.all([guardados(ref), convocatoriaActual()]);
  const pedido = listaDeChequeo(d as never, [], c, String(d.fecha_bogota)).some((q) => q.codigo === tipo);
  if (!pedido || vigentes(todos).some((x) => x.tipo === tipo && x.id !== salvo)) return false;
  const pdf = await PDFDocument.create();
  for (const f of fotos) {
    const imagen = f.mime === "image/png" ? await pdf.embedPng(f.datos) : await pdf.embedJpg(f.datos);
    pdf.addPage([imagen.width, imagen.height]).drawImage(imagen, { x: 0, y: 0, width: imagen.width, height: imagen.height });
  }
  const datos = await pdf.save();
  const idDocumento = randomUUID();
  const key = `postulaciones/${id}/documentos/${idDocumento}.pdf`;
  // File first: a record never points at a file that is not there.
  await guardarObjeto(key, datos, "application/pdf");
  const registro: Guardado = {
    tipo, nombre: NOMBRE_IDENTIDAD, mime: "application/pdf", bytes: datos.length, expedido_en: null, key,
    actor: quien(actor), origen: actor ? "funcionario" : "publico", confirmado: true, creado_ms: Date.now(), generado: true,
    sha256: createHash("sha256").update(datos).digest("hex"), recibido_en: isoBogota(),
  };
  await ref.collection("documentos").doc(idDocumento).set({ ...registro, creado_en: FieldValue.serverTimestamp(), recibido_ts: FieldValue.serverTimestamp() });
  await ref.collection("historial").add({ tipo: "documento", accion: "subir", documento_tipo: tipo, por_uid: actor?.uid ?? null, por_nombre: actor?.correo ?? "Ciudadano (formulario público)", en: FieldValue.serverTimestamp() });
  return true;
}

/**
 * After an edit brought new photos of the document: the joined PDF this server made of the old ones is made again. A
 * document a person attached by hand is never touched, and nothing is added where there was none. The old one goes only
 * once the new one is stored.
 */
export async function renovarIdentidad(id: string, actor: Actor) {
  const { ref } = await abierta(id);
  const propio = vigentes(await guardados(ref)).find((x) => x.tipo === "cedula_titular" && x.generado === true);
  if (!propio) return;
  const fotos = await Promise.all((["documento_frente", "documento_reverso"] as const).map(async (tipo) => ({ tipo, d: (await ref.collection("adjuntos").doc(tipo).get()).data() })));
  const adjuntos = fotos.flatMap(({ tipo, d }) => (d ? [{ tipo, mime: d.mime, datos: Buffer.from(d.datos) } as AdjuntoValidado] : []));
  if (adjuntos.length < 2 || adjuntos.some((a) => a.mime === "image/webp")) return;
  if (await adjuntarIdentidad(id, adjuntos, actor, propio.id)) await eliminarDocumento(id, propio.id, actor, "reemplazar");
}

/**
 * Staff only. Deletes a document for good, as a delete or as the first half of a replacement: the file leaves the
 * bucket and the record leaves the postulación. What stays is the trace, in the historial: who, when, and which file
 * (name, type, SHA-256). Order: file first (idempotent), then the trace, then the record, so a failure in between
 * leaves a record that can simply be deleted again and never a trace of something that still exists.
 */
export async function eliminarDocumento(id: string, idDocumento: string, actor: Actor, accion: "eliminar" | "reemplazar" = "eliminar") {
  const { ref } = await abierta(id);
  const refDoc = ref.collection("documentos").doc(idDocumento);
  const g = (await refDoc.get()).data() as Guardado | undefined;
  if (!g || !g.confirmado) throw new PostulacionError(404, "Documento no encontrado");
  await borrarObjeto(g.key);
  await ref.collection("historial").add({ tipo: "documento", accion, documento_tipo: g.tipo, documento_nombre: g.nombre, documento_sha256: g.sha256 ?? null, por_uid: actor.uid, por_nombre: actor.correo, en: FieldValue.serverTimestamp() });
  await refDoc.delete();
  return { id_documento: idDocumento, faltantes: await recalcularFaltantes(id) };
}

/** Admin only (the route checks the role). Validates or rejects one live document; the last decision stands and every one is in the historial. */
export async function revisarDocumento(id: string, idDocumento: string, pedida: RevisionPedida, actor: Actor) {
  const { ref } = await abierta(id);
  const refDoc = ref.collection("documentos").doc(idDocumento);
  const g = (await refDoc.get()).data() as Guardado | undefined;
  if (!g || !g.confirmado || g.retirado_en) throw new PostulacionError(404, "Documento no encontrado");
  const revision: Revision = { estado: pedida.decision, motivo: pedida.decision === "rechazado" ? pedida.motivo : null, por: actor.correo, en: isoBogota() };
  await refDoc.update({ revision });
  await ref.collection("historial").add({ tipo: "documento", accion: pedida.decision === "validado" ? "validar" : "rechazar", documento_tipo: g.tipo, documento_nombre: g.nombre, motivo: revision.motivo, por_uid: actor.uid, por_nombre: actor.correo, en: FieldValue.serverTimestamp() });
  return { id_documento: idDocumento, revision };
}

/** Staff only. Short-lived link to see a document. The access is logged BEFORE the link exists. */
export async function enlaceDocumento(id: string, idDocumento: string, actor: Actor, userAgent: string) {
  const ref = refPostulacion(id);
  const g = (await ref.collection("documentos").doc(idDocumento).get()).data() as Guardado | undefined;
  if (!g || !g.confirmado) throw new PostulacionError(404, "Documento no encontrado");
  await ref.collection("accesos_adjuntos").add({ uid: actor.uid, correo: actor.correo, tipo: `documento:${idDocumento}`, accedido_en: FieldValue.serverTimestamp(), user_agent: userAgent.slice(0, 200) });
  return { url: await firmarLectura(g.key), nombre: g.nombre, mime: g.mime };
}

/**
 * Keys of every file of a postulación (withdrawn and unconfirmed included), read BEFORE the postulación is deleted;
 * `borrarArchivos` removes them once the audited delete went through, so no personal file outlives its record.
 */
export async function llavesDe(id: string): Promise<string[]> {
  return (await guardados(refPostulacion(id))).map((d) => d.key);
}
export const borrarArchivos = (llaves: readonly string[]) => Promise.all(llaves.map((k) => borrarObjeto(k)));
