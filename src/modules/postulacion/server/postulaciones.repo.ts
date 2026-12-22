// Server-only. Collections (deny-all for clients, Admin SDK only):
//   postulantes_subsidios_emergencia/{id}            one per document (id = HMAC of the document it was created with), + adjuntos/{tipo}, historial/*
//   validaciones_postulaciones_subsidio_emergencia/{codigo}  the signed validation by an official, + adjuntos/firma
//   contadores/radicado_postulaciones                 consecutive of the radicado (PSE-000001), never reused
//   configuracion/postulaciones                       { habilitado } kill switch of the public form (fail closed)
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { FieldValue, type Timestamp, type Transaction } from "firebase-admin/firestore";
import { obtenerUsuario } from "@/modules/auth/server/usuarios.repo";
import { hashConsentimiento } from "@/modules/consentimiento/server/hash";
import { derivar } from "@/modules/ciudadano/server/ciudadanos.repo";
import { leerConfig, refConfig } from "./config";
import { firmarAcceso, firmarCarga, vencimiento, verificarAcceso, verificarCarga, type Verificacion, type VigenciaDias } from "./accesoQr";
import type { AdjuntoValidado } from "@/modules/documentos/server/adjuntos.repo";
import { formatearRadicado } from "@/modules/registro/domain/radicado";
import { normalizarBusqueda } from "@/shared/busqueda";
import { adminDb } from "@/shared/firebase/admin";
import { fechaBogota, isoBogota } from "@/shared/tiempo";
import type { DatosPostulacion } from "../domain/armar";
import type { EstadoPostulacion } from "../domain/catalogos";
import { calcularFaltantes, type Faltante } from "../domain/faltantes";
import type { FilaMetrica } from "../domain/metricas";
import { DECLARACION_VERSION, textoDeclaracion, textoValidacion, VALIDACION_VERSION } from "../domain/texto";

export const COLECCION = "postulantes_subsidios_emergencia";
export const COLECCION_VALIDACIONES = "validaciones_postulaciones_subsidio_emergencia";
export const PREFIJO_RADICADO = "PSE";

const db = () => adminDb();
const col = () => db().collection(COLECCION);
const refContador = () => db().collection("contadores").doc("radicado_postulaciones");
/**
 * Postulaciones created by a test account (usuarios/{uid}.prueba = true) number from their own series, PSE-020001 on,
 * so test data never takes a real consecutive (same idea as the test citizen's FV-005001 series).
 */
export const BASE_PRUEBAS = 20_000;
const refContadorPruebas = () => db().collection("contadores").doc("radicado_postulaciones_pruebas");
const esCuentaDePrueba = async (actor: Actor | null) => !!actor && (await db().collection("usuarios").doc(actor.uid).get()).data()?.prueba === true;

export class PostulacionError extends Error {
  constructor(
    readonly status: 401 | 403 | 404 | 409 | 422 | 429,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export type Actor = { uid: string; correo: string };
const sha = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");

/**
 * Deterministic, unguessable uuid-shaped id of a NEW postulación: two sends of the same document land on the same record.
 * The id never changes afterwards, the document number may (staff edit): who holds a number is always asked with
 * `comoTitular`, never by computing the id.
 */
export function postulacionIdDe(documento: string): string {
  const h = createHmac("sha256", derivar("postulacion-subsidio-v1")).update(documento).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function nombreDe(actor: Actor) {
  const perfil = await obtenerUsuario(actor.uid);
  return perfil?.nombre?.trim() || actor.correo.split("@")[0];
}

// e2e on the dev server only (never in a production build): opens the public page without touching the real switch.
const e2eAbierta = () => process.env.NODE_ENV !== "production" && process.env.E2E_POSTULACION_ABIERTA === "1";

// ---- public form switch ----
export async function formularioHabilitado(): Promise<boolean> {
  return e2eAbierta() || (await leerConfig()).habilitado === true;
}
export async function fijarFormulario(habilitado: boolean, actor: Actor) {
  await refConfig().set({ habilitado, actualizado_en: FieldValue.serverTimestamp(), actualizado_por_uid: actor.uid, actualizado_por_correo: actor.correo }, { merge: true });
  await db().collection("auditoria_enlace_postulaciones").add({ habilitado, por_uid: actor.uid, por_correo: actor.correo, en: FieldValue.serverTimestamp() });
}

// ---- access codes of the public QR (see accesoQr.ts) ----
const secretoQr = () => derivar("acceso-qr-postulacion-v1");
const versionQr = async () => Number((await leerConfig()).qr_version ?? 1);

/** A new access code for the poster, valid `dias` days. */
export async function emitirAccesoQr(dias: VigenciaDias) {
  const exp = vencimiento(dias);
  return { token: firmarAcceso(secretoQr(), await versionQr(), exp), exp };
}

/** Voids every QR code already issued (a new series starts). */
export async function anularAccesosQr(actor: Actor) {
  await db().runTransaction(async (tx) => {
    const v = Number((await tx.get(refConfig())).data()?.qr_version ?? 1);
    tx.set(refConfig(), { qr_version: v + 1, qr_anulado_en: FieldValue.serverTimestamp(), qr_anulado_por: actor.correo }, { merge: true });
  });
  await db().collection("auditoria_enlace_postulaciones").add({ accion: "anular_qr", por_uid: actor.uid, por_correo: actor.correo, en: FieldValue.serverTimestamp() });
}

/** The code of a scanned QR, always checked (no dev shortcut): used where the QR lands. */
export async function validarCodigoQr(token: string | undefined | null): Promise<Verificacion> {
  return verificarAcceso(secretoQr(), token, await versionQr());
}

export async function verificarAccesoPublico(token: string | undefined | null): Promise<Verificacion> {
  if (e2eAbierta()) return { ok: true, exp: Math.floor(Date.now() / 1000) + 3600 };
  return verificarAcceso(secretoQr(), token, await versionQr());
}

/** Both checks of a public request (form enabled, valid QR access) with one read of the configuration. */
export async function puertaAbierta(token: string | undefined | null): Promise<{ habilitado: boolean; acceso: boolean }> {
  if (e2eAbierta()) return { habilitado: true, acceso: true };
  const c = await refConfig().get().then((s) => s.data() ?? {});
  return { habilitado: c.habilitado === true, acceso: verificarAcceso(secretoQr(), token, Number(c.qr_version ?? 1)).ok };
}

// ---- upload permission of the citizen who just created a postulación (see accesoQr.ts) ----
const secretoCarga = () => derivar("carga-postulacion-v1");
export const emitirCarga = (id: string) => firmarCarga(secretoCarga(), id);
export const verificarCargaPublica = (token: string | undefined | null, id: string) => verificarCarga(secretoCarga(), token, id);

// ---- lookup (the first question of the form) ----
export type Consulta =
  | { existe: false; integranteDe?: undefined }
  | { existe: false; integranteDe: { id: string; radicado: string } }
  | { existe: true; id: string; radicado: string; estado: EstadoPostulacion };

/** Documents of the members of a postulación (normalized), indexed for the "already a member elsewhere" rule. */
const documentosIntegrantes = (d: DatosPostulacion) => [...new Set(d.hogar.integrantes.map((m) => m.numero_documento).filter((x): x is string => !!x))];
/** The postulación where `documento` is listed as a household member, if any. */
const comoIntegrante = (documento: string) => col().where("documentos_integrantes", "array-contains", documento).limit(2); // two: one may be the postulación being edited

/** The postulación whose applicant holds `documento`, if any. */
const comoTitular = (documento: string) => col().where("solicitante.numero_documento", "==", documento).limit(1);
const YA_INTEGRANTE = "Este documento ya hace parte del grupo familiar de otra postulación. No puede registrar una postulación propia.";

/**
 * One person, one postulación: a member cannot be the applicant of another postulación nor a member of another
 * household. Reads only (call before any write of the transaction). `propia`: the postulación being saved.
 */
async function exigirIntegrantesLibres(tx: Transaction, d: DatosPostulacion, propia: string) {
  const docs = documentosIntegrantes(d);
  if (!docs.length) return;
  const [titulares, hogares] = await Promise.all([
    tx.get(col().where("solicitante.numero_documento", "in", docs)),
    tx.get(col().where("documentos_integrantes", "array-contains-any", docs)),
  ]);
  const titular = titulares.docs.find((t) => t.id !== propia)?.data().solicitante?.numero_documento as string | undefined;
  const otro = hogares.docs.find((h) => h.id !== propia);
  const repetido = titular ?? (otro && docs.find((n) => (otro.data().documentos_integrantes as string[] | undefined)?.includes(n)));
  if (repetido) throw new PostulacionError(409, `El integrante con documento ${repetido} ya hace parte de otra postulación. Una persona solo puede estar en una postulación.`);
}

// ---- brake on public lookups, per IP. The valid QR code is the real gate; this only caps abuse, so the limit fits a
// whole event behind one Wi-Fi IP. Its own collection: it never shares the counter with the citizen login. ----
const LIMITE_CONSULTAS = 600;
const VENTANA_CONSULTAS_MS = 15 * 60_000;

/** Counts one public lookup; true when this IP is over the limit. Approximate count (no transaction) on purpose. */
export async function frenoConsulta(ip: string, ahora = Date.now()): Promise<boolean> {
  const ref = db().collection("intentos_postulacion").doc(createHash("sha256").update(ip).digest("hex").slice(0, 32));
  const d = (await ref.get()).data();
  if (!d || ahora - d.desde >= VENTANA_CONSULTAS_MS) {
    await ref.set({ n: 1, desde: ahora });
    return false;
  }
  if (d.n >= LIMITE_CONSULTAS) return true;
  await ref.update({ n: FieldValue.increment(1) });
  return false;
}

export async function consultarPorDocumento(documento: string): Promise<Consulta> {
  const propia = (await comoTitular(documento).get()).docs[0];
  if (propia) return { existe: true, id: propia.id, radicado: String(propia.data().radicado), estado: propia.data().estado as EstadoPostulacion };
  const otra = (await comoIntegrante(documento).get()).docs[0];
  return otra ? { existe: false, integranteDe: { id: otra.id, radicado: String(otra.data().radicado) } } : { existe: false };
}

/** What the public may see of a postulación (its QR page): radicado, status and dates. Never personal data. */
export async function estadoPublico(id: string) {
  const d = (await col().doc(id).get()).data();
  return d ? { radicado: String(d.radicado), estado: d.estado as EstadoPostulacion, fecha_bogota: String(d.fecha_bogota ?? ""), validado_en: (d.validado_en as string | undefined) ?? null } : null;
}

const adjuntoDoc = (a: AdjuntoValidado, por: string) => ({
  tipo: a.tipo,
  mime: a.mime,
  bytes: a.datos.length,
  sha256: createHash("sha256").update(a.datos).digest("hex"),
  datos: a.datos,
  subido_en: FieldValue.serverTimestamp(),
  subido_por: por,
});

export type Envio = {
  datos: DatosPostulacion;
  faltantes: Faltante[];
  consentimiento: { acepta_tratamiento: true; acepta_datos_sensibles: boolean; version: string };
  firma: Record<string, unknown>;
  adjuntos: AdjuntoValidado[];
  documento_legible?: boolean;
};

/**
 * Creates the postulación with its photos and signature in ONE transaction, so a record never exists without them (S16).
 * A second creation for the same document is a 409 that carries the existing radicado.
 */
export async function crearPostulacion(e: Envio, actor: Actor | null) {
  const documento = e.datos.solicitante.numero_documento;
  const nombre = actor ? await nombreDe(actor) : null;
  const por = actor ? actor.correo : "ciudadano";
  const prueba = await esCuentaDePrueba(actor);
  const contadorRef = prueba ? refContadorPruebas() : refContador();
  return db().runTransaction(async (tx) => {
    const [titular, enSuId, contador, integrante] = await Promise.all([tx.get(comoTitular(documento)), tx.get(col().doc(postulacionIdDe(documento))), tx.get(contadorRef), tx.get(comoIntegrante(documento))]);
    // The same document again (a retry after a lost answer, or a second device): the client shows the existing one.
    const existente = titular.docs[0];
    if (existente) throw new PostulacionError(409, "Ya existe una postulación con este documento", { radicado: existente.data().radicado, id: existente.id });
    // The id of this number belongs to a postulación registered with it by mistake and corrected later.
    const id = enSuId.exists ? randomUUID() : enSuId.id;
    const ref = col().doc(id);
    // A person already counted in another household cannot apply on their own.
    if (!integrante.empty) throw new PostulacionError(409, YA_INTEGRANTE);
    await exigirIntegrantesLibres(tx, e.datos, id);
    const numero = ((contador.data()?.ultimo as number | undefined) ?? (prueba ? BASE_PRUEBAS : 0)) + 1;
    const radicado = formatearRadicado(PREFIJO_RADICADO, numero);
    tx.set(contadorRef, { ultimo: numero, actualizado_en: FieldValue.serverTimestamp() });
    tx.create(ref, {
      ...e.datos,
      documentos_integrantes: documentosIntegrantes(e.datos),
      id,
      radicado,
      radicado_numero: numero,
      prueba,
      estado: "sin_validar" satisfies EstadoPostulacion,
      faltantes: e.faltantes,
      completa: e.faltantes.length === 0,
      consentimiento: { ...e.consentimiento, hash: hashConsentimiento(), aceptado_en: FieldValue.serverTimestamp() },
      declaracion: { acepta: true, version: DECLARACION_VERSION, hash: sha(`${DECLARACION_VERSION}\n${textoDeclaracion()}`) },
      firma: e.firma,
      adjuntos: e.adjuntos.map((a) => a.tipo),
      origen: actor ? "funcionario" : "publico",
      creado_por_uid: actor?.uid ?? null,
      creado_por_nombre: nombre,
      creado_en: FieldValue.serverTimestamp(),
      actualizado_en: FieldValue.serverTimestamp(),
      fecha_bogota: fechaBogota(),
    });
    for (const a of e.adjuntos) tx.set(ref.collection("adjuntos").doc(a.tipo), adjuntoDoc(a, por));
    tx.create(ref.collection("historial").doc(), { tipo: "creacion", por_uid: actor?.uid ?? null, por_nombre: nombre ?? "Ciudadano (formulario público)", en: FieldValue.serverTimestamp(), faltantes: e.faltantes.length });
    return { id, radicado };
  });
}

/**
 * Staff edit while the record is not validated (`reabrirPostulacion` first otherwise). Every field may change, the document
 * number too as long as nobody else holds it. New photos or signature replace the stored ones; the rest are kept.
 */
export async function editarPostulacion(id: string, e: Omit<Envio, "consentimiento" | "firma"> & { firma?: Record<string, unknown> }, actor: Actor) {
  const ref = col().doc(id);
  const nombre = await nombreDe(actor);
  await db().runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data();
    if (!d) throw new PostulacionError(404, "Postulación no encontrada");
    if (d.estado === "valido") throw new PostulacionError(409, "La postulación ya fue validada y no se puede modificar");
    const documento = e.datos.solicitante.numero_documento;
    if (d.solicitante?.numero_documento !== documento) {
      const [titular, integrante] = await Promise.all([tx.get(comoTitular(documento)), tx.get(comoIntegrante(documento))]);
      const otra = titular.docs.find((t) => t.id !== id);
      const campos = (m: string) => ({ campos: { "solicitante.numero_documento": [m] } });
      if (otra) throw new PostulacionError(409, `Ya existe otra postulación con este documento (${otra.data().radicado})`, campos("Ya existe otra postulación con este documento"));
      if (integrante.docs.some((t) => t.id !== id)) throw new PostulacionError(409, YA_INTEGRANTE, campos("Este documento ya hace parte del grupo familiar de otra postulación"));
    }
    await exigirIntegrantesLibres(tx, e.datos, id);
    tx.update(ref, {
      ...e.datos,
      documentos_integrantes: documentosIntegrantes(e.datos),
      faltantes: e.faltantes,
      completa: e.faltantes.length === 0,
      ...(e.firma ? { firma: e.firma } : {}),
      adjuntos: [...new Set([...(d.adjuntos ?? []), ...e.adjuntos.map((a) => a.tipo)])],
      actualizado_en: FieldValue.serverTimestamp(),
    });
    for (const a of e.adjuntos) tx.set(ref.collection("adjuntos").doc(a.tipo), adjuntoDoc(a, actor.correo));
    tx.create(ref.collection("historial").doc(), { tipo: "edicion", por_uid: actor.uid, por_nombre: nombre, en: FieldValue.serverTimestamp(), faltantes: e.faltantes.length, adjuntos: e.adjuntos.map((a) => a.tipo) });
  });
}

/**
 * Opens a validated postulación to changes. The validation certified the data as it was, so it stops being in force: its
 * record stays, marked as voided with who and when, and the postulación has to be validated again.
 */
export async function reabrirPostulacion(id: string, actor: Actor) {
  const ref = col().doc(id);
  const nombre = await nombreDe(actor);
  await db().runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data();
    if (!d) throw new PostulacionError(404, "Postulación no encontrada");
    if (d.estado !== "valido") throw new PostulacionError(409, "La postulación no está validada: ya se puede modificar");
    const refVal = d.validacion_codigo ? db().collection(COLECCION_VALIDACIONES).doc(String(d.validacion_codigo)) : null;
    const validacion = refVal && (await tx.get(refVal)).exists ? refVal : null;
    if (validacion) tx.update(validacion, { anulada: true, anulada_en: FieldValue.serverTimestamp(), anulada_por_uid: actor.uid, anulada_por_nombre: nombre });
    tx.update(ref, { estado: "sin_validar" satisfies EstadoPostulacion, validacion_codigo: FieldValue.delete(), validado_en: FieldValue.delete(), validado_por_nombre: FieldValue.delete(), actualizado_en: FieldValue.serverTimestamp() });
    tx.create(ref.collection("historial").doc(), { tipo: "reapertura", por_uid: actor.uid, por_nombre: nombre, en: FieldValue.serverTimestamp(), codigo: d.validacion_codigo ?? null });
  });
}

const aIso = (t: unknown) => ((t as Timestamp | undefined)?.toDate ? isoBogota((t as Timestamp).toDate()) : null);

/** Everything the unified per-person view shows (no image bytes). */
export async function obtenerPostulacion(id: string) {
  const ref = col().doc(id);
  const [snap, historial] = await Promise.all([ref.get(), ref.collection("historial").orderBy("en", "desc").limit(100).get()]);
  const d = snap.data();
  if (!d) return null;
  const validacion = d.validacion_codigo ? (await db().collection(COLECCION_VALIDACIONES).doc(String(d.validacion_codigo)).get()).data() : undefined;
  return {
    ...d,
    id,
    adjuntos: d.adjuntos ?? [],
    // Once validated the list is no longer kept up to date: work it out from the record, so a gap is still seen.
    faltantes: d.estado === "valido" ? calcularFaltantes(d as never, [], d.adjuntos ?? []) : (d.faltantes ?? []),
    creado_en: aIso(d.creado_en),
    actualizado_en: aIso(d.actualizado_en),
    consentimiento: { ...d.consentimiento, aceptado_en: aIso(d.consentimiento?.aceptado_en) },
    historial: historial.docs.map((h) => ({ id: h.id, tipo: String(h.data().tipo), por_nombre: String(h.data().por_nombre ?? ""), en: aIso(h.data().en), faltantes: h.data().faltantes as number | undefined, accion: h.data().accion as string | undefined, documento: h.data().documento_nombre as string | undefined })),
    validacion: validacion ? { ...validacion, creado_en: aIso(validacion.creado_en) } : null,
  } as unknown as PostulacionVista;
}

export type Validacion = {
  codigo_validacion: string; funcionario_nombre: string; funcionario_correo: string; validado_en: string; folios_anexos: number | null; texto_version: string;
};
export type PostulacionVista = DatosPostulacion & {
  id: string; radicado: string; estado: EstadoPostulacion; faltantes: Faltante[]; origen: string; adjuntos: string[]; prueba?: boolean;
  firma: Record<string, unknown>; consentimiento: Record<string, unknown>; declaracion: Record<string, unknown>;
  creado_en: string | null; actualizado_en: string | null; creado_por_nombre: string | null;
  historial: { id: string; tipo: string; por_nombre: string; en: string | null; faltantes?: number; accion?: string; documento?: string }[];
  validacion: Validacion | null;
};

export type FilaPostulacion = {
  id: string; radicado: string; nombre: string; documento: string; modalidad: string; estado: EstadoPostulacion; faltantes: number; creado_en: string | null; origen: string; prueba: boolean;
};

/** Newest first. ponytail: one bounded scan (500) filtered in memory; paginate with a cursor when volume grows. */
export async function listarPostulaciones({ estado, q }: { estado?: string; q?: string } = {}): Promise<FilaPostulacion[]> {
  // Filtered in memory (no composite index to deploy).
  const snap = await col().orderBy("radicado_numero", "desc").limit(500).select("radicado", "solicitante.nombre_completo", "solicitante.numero_documento", "postulacion.modalidad", "estado", "faltantes", "creado_en", "origen", "prueba").get();
  const filas = snap.docs.map((s) => {
    const d = s.data();
    return {
      id: s.id, radicado: String(d.radicado), nombre: String(d.solicitante?.nombre_completo ?? ""), documento: String(d.solicitante?.numero_documento ?? ""),
      modalidad: String(d.postulacion?.modalidad ?? ""), estado: d.estado as EstadoPostulacion, faltantes: Array.isArray(d.faltantes) ? d.faltantes.length : 0,
      creado_en: aIso(d.creado_en), origen: String(d.origen ?? ""), prueba: d.prueba === true,
    };
  });
  const t = normalizarBusqueda(q ?? "");
  const porEstado = estado === "sin_validar" || estado === "valido" ? filas.filter((f) => f.estado === estado) : filas;
  return t ? porEstado.filter((f) => f.radicado.toLowerCase().includes(t) || f.documento.toLowerCase().includes(t.replace(/[^a-z0-9]/g, "")) || normalizarBusqueda(f.nombre).includes(t)) : porEstado;
}

/**
 * Admin+ only (checked by the route). Deletes the postulación with its photos, signature, history and access logs, and its
 * validation if any. The audit entry is written FIRST: if it cannot be written, nothing is deleted. The radicado is not
 * reused (the counter is left as is).
 */
export async function borrarPostulacion(id: string, motivo: string, actor: Actor) {
  const ref = col().doc(id);
  const d = (await ref.get()).data();
  if (!d) throw new PostulacionError(404, "Postulación no encontrada");
  await db().collection("auditoria_borrado_postulaciones").add({
    postulacion_id: id,
    radicado: d.radicado ?? null,
    documento: d.solicitante?.numero_documento ?? null,
    nombre: d.solicitante?.nombre_completo ?? null,
    estado: d.estado ?? null,
    validacion_codigo: d.validacion_codigo ?? null,
    motivo,
    por_uid: actor.uid,
    por_correo: actor.correo,
    por_nombre: await nombreDe(actor),
    en: FieldValue.serverTimestamp(),
  });
  // The one in force and the ones voided by a reopening.
  const validaciones = await db().collection(COLECCION_VALIDACIONES).where("postulacion_id", "==", id).get();
  for (const v of validaciones.docs) await db().recursiveDelete(v.ref);
  await db().recursiveDelete(ref);
  cache = null;
  return { radicado: String(d.radicado) };
}

// ponytail: per-instance 60 s cache of one projected full scan; move to counters when volume grows past a few thousand.
let cache: { en: number; filas: FilaMetrica[] } | null = null;
export async function filasMetricas(): Promise<FilaMetrica[]> {
  if (cache && Date.now() - cache.en < 60_000) return cache.filas;
  const snap = await col()
    .select("estado", "fecha_bogota", "origen", "faltantes", "solicitante.nombre_division", "solicitante.estrato", "solicitante.genero", "solicitante.condiciones_especiales",
      "solicitante.sisben", "solicitante.sisben_grupo", "solicitante.caja_compensacion", "hogar.personas", "hogar.rango_ingresos_smlmv", "postulacion.modalidad",
      "postulacion.recursos", "postulacion.total_aportes", "validado_por_nombre", "prueba")
    .get();
  // Test-account postulaciones (PSE-020001 series) never count in the metrics.
  cache = { en: Date.now(), filas: snap.docs.map((d) => d.data()).filter((d) => d.prueba !== true) as FilaMetrica[] };
  return cache.filas;
}

const CODIGO_ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
export const nuevoCodigoValidacion = (radicadoNumero: number) =>
  `VAL-${String(radicadoNumero).padStart(6, "0")}-${[...randomBytes(6)].map((b) => CODIGO_ALFABETO[b % CODIGO_ALFABETO.length]).join("")}`;

/**
 * Validates a complete postulación (S13). One transaction: creates the validation record (signed by the official),
 * moves the postulación to "valido" and logs it. Refuses incomplete or already validated records.
 */
export async function validarPostulacion(id: string, v: { folios_anexos: number | null; firma: AdjuntoValidado }, actor: Actor, userAgent: string) {
  const ref = col().doc(id);
  const nombre = await nombreDe(actor);
  return db().runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data();
    if (!d) throw new PostulacionError(404, "Postulación no encontrada");
    if (d.estado === "valido") throw new PostulacionError(409, "La postulación ya fue validada", { codigo: d.validacion_codigo });
    if (Array.isArray(d.faltantes) && d.faltantes.length) throw new PostulacionError(422, "La postulación tiene datos obligatorios sin completar", { faltantes: d.faltantes });
    const codigo = nuevoCodigoValidacion(Number(d.radicado_numero));
    const validadoEn = isoBogota();
    const refVal = db().collection(COLECCION_VALIDACIONES).doc(codigo);
    tx.create(refVal, {
      codigo_validacion: codigo,
      postulacion_id: id,
      radicado: d.radicado,
      documento_postulante: d.solicitante?.numero_documento ?? null,
      nombre_postulante: d.solicitante?.nombre_completo ?? null,
      funcionario_uid: actor.uid,
      funcionario_nombre: nombre,
      funcionario_correo: actor.correo,
      validado_en: validadoEn,
      creado_en: FieldValue.serverTimestamp(),
      folios_anexos: v.folios_anexos,
      confirmacion_paquete_completo: true,
      texto_version: VALIDACION_VERSION,
      texto_hash: sha(`${VALIDACION_VERSION}\n${textoValidacion()}`),
      firma_sha256: createHash("sha256").update(v.firma.datos).digest("hex"),
      user_agent: userAgent.slice(0, 200),
    });
    tx.set(refVal.collection("adjuntos").doc("firma"), adjuntoDoc(v.firma, actor.correo));
    tx.update(ref, { estado: "valido" satisfies EstadoPostulacion, validacion_codigo: codigo, validado_en: validadoEn, validado_por_nombre: nombre, actualizado_en: FieldValue.serverTimestamp() });
    tx.create(ref.collection("historial").doc(), { tipo: "validacion", por_uid: actor.uid, por_nombre: nombre, en: FieldValue.serverTimestamp(), codigo });
    return { codigo, validado_en: validadoEn, funcionario_nombre: nombre };
  });
}
