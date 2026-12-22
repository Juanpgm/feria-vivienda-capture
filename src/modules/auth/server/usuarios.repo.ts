import { cache } from "react";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/shared/firebase/admin";
import type { Perfil } from "../domain/perfil";
import { rolesAsignables, type Rol } from "../domain/roles";

export type EstadoUsuario = "pendiente" | "aprobado" | "rechazado";

export type Usuario = {
  correo: string;
  nombre: string;
  rol: Rol;
  esta_aprobado: boolean;
  proveedor: "password" | "google";
  /** Absent on legacy docs: derived from esta_aprobado. */
  estado?: EstadoUsuario;
  rechazado_por_correo?: string;
  motivo?: string | null;
  /** "Mi cuenta" data (optional; completed by the person). */
  celular?: string | null;
  cedula?: string | null;
  cargo?: string | null;
  /** S3 key of the person's handwritten signature (inspectors: used on every visit; everyone: to validate postulaciones). */
  firma_key?: string | null;
  /** S3 key of the person's own identity document (picture or PDF). */
  cedula_key?: string | null;
};

export const estadoDe = (u: Pick<Usuario, "esta_aprobado" | "estado">): EstadoUsuario =>
  u.esta_aprobado ? "aprobado" : u.estado === "rechazado" ? "rechazado" : "pendiente";

const col = () => adminDb().collection("usuarios");

/** Shared within one page render (layout and page ask for the same profile); read again on every request. */
export const obtenerUsuario = cache(async (uid: string): Promise<Usuario | null> => {
  const s = await col().doc(uid).get();
  return s.exists ? (s.data() as Usuario) : null;
});

/** Admins see only the accounts they manage (usuario, inspector); superadmins see everyone. */
export async function listarUsuarios(actor: Rol) {
  const q = actor === "superadmin" ? col() : col().where("rol", "in", rolesAsignables(actor));
  const snap = await q.limit(500).get();
  return snap.docs
    // An upload in flight while its account was deleted leaves a document with only the file key: not an account.
    .filter((d) => d.data().rol)
    .map((d) => {
      const u = d.data() as Usuario & { rechazado_en?: { toDate(): Date } };
      const estado = estadoDe(u);
      return {
        uid: d.id,
        nombre: u.nombre,
        correo: u.correo,
        rol: u.rol,
        estado,
        ...(estado === "rechazado" && {
          rechazado_por_correo: u.rechazado_por_correo ?? null,
          rechazado_en: u.rechazado_en?.toDate().toISOString() ?? null,
          motivo: u.motivo ?? null,
        }),
      };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** Creates the users doc. Approved ones record who approved them (admin-created). */
export async function crearUsuario(uid: string, u: Usuario, aprobador?: string) {
  await col()
    .doc(uid)
    .create({
      ...u,
      estado: u.esta_aprobado ? "aprobado" : "pendiente",
      creado_en: FieldValue.serverTimestamp(),
      actualizado_en: FieldValue.serverTimestamp(),
      ...(u.esta_aprobado ? { aprobado_en: FieldValue.serverTimestamp(), id_usuario_aprobador: aprobador ?? null } : {}),
    });
  if (u.esta_aprobado) await auditar(uid, "creado_aprobado", aprobador, u.rol);
}

export async function aprobarUsuario(uid: string, rol: Rol, aprobador: string) {
  await col().doc(uid).update({
    rol,
    esta_aprobado: true,
    estado: "aprobado",
    aprobado_en: FieldValue.serverTimestamp(),
    id_usuario_aprobador: aprobador,
    // Reconsidering a rejection clears it (the audit trail keeps the history).
    rechazado_en: FieldValue.delete(),
    rechazado_por_uid: FieldValue.delete(),
    rechazado_por_correo: FieldValue.delete(),
    motivo: FieldValue.delete(),
    actualizado_en: FieldValue.serverTimestamp(),
  });
  await auditar(uid, "aprobado", aprobador, rol);
}

/** Approved account -> new role. The caller updates claims and revokes the session. */
export async function cambiarRol(uid: string, rol: Rol, actor: string) {
  await col().doc(uid).update({ rol, actualizado_en: FieldValue.serverTimestamp() });
  await auditar(uid, "rol_cambiado", actor, rol);
}

export async function actualizarPerfil(uid: string, perfil: Perfil) {
  // merge: also works for an account whose users doc is missing (update() would fail with NOT_FOUND).
  await col().doc(uid).set({ ...perfil, actualizado_en: FieldValue.serverTimestamp() }, { merge: true });
}

/** The person's own identity document was stored in S3 under `key`. */
export async function actualizarCedula(uid: string, key: string) {
  await col().doc(uid).set({ cedula_key: key, cedula_registrada_en: FieldValue.serverTimestamp(), actualizado_en: FieldValue.serverTimestamp() }, { merge: true });
}

/** The person's signature was stored in S3 under `key`. */
export async function actualizarFirma(uid: string, key: string) {
  await col().doc(uid).set({ firma_key: key, firma_registrada_en: FieldValue.serverTimestamp(), actualizado_en: FieldValue.serverTimestamp() }, { merge: true });
}

export type SolicitudRol = {
  uid: string;
  nombre: string;
  correo: string;
  rol_actual: Rol;
  rol_solicitado: Rol;
  motivo: string;
  estado: "pendiente" | "aprobada" | "rechazada";
};

const solicitudes = () => adminDb().collection("solicitudes_rol");

/** One open request per person (doc id = uid); a resolved one may be replaced by a new request. */
export async function crearSolicitudRol(uid: string, s: Omit<SolicitudRol, "uid" | "estado">): Promise<"creada" | "ya_pendiente"> {
  const ref = solicitudes().doc(uid);
  return adminDb().runTransaction(async (tx) => {
    const actual = await tx.get(ref);
    if (actual.exists && actual.data()?.estado === "pendiente") return "ya_pendiente";
    tx.set(ref, { ...s, uid, estado: "pendiente", creada_en: FieldValue.serverTimestamp() });
    return "creada";
  });
}

/** The pending request of `uid`, or null. */
export async function obtenerSolicitud(uid: string): Promise<SolicitudRol | null> {
  const s = await solicitudes().doc(uid).get();
  return s.exists && s.data()?.estado === "pendiente" ? (s.data() as SolicitudRol) : null;
}

export async function listarSolicitudes(): Promise<SolicitudRol[]> {
  const snap = await solicitudes().where("estado", "==", "pendiente").limit(200).get();
  return snap.docs.map((d) => d.data() as SolicitudRol);
}

/**
 * Closes a pending request and writes its audit entry atomically. Returns false when it was no longer pending
 * (another admin resolved it first), so two concurrent decisions cannot both land.
 */
export async function resolverSolicitud(uid: string, estado: "aprobada" | "rechazada", actor: string, motivo: string | null) {
  const ref = solicitudes().doc(uid);
  return adminDb().runTransaction(async (tx) => {
    const [s, u] = await Promise.all([tx.get(ref), tx.get(col().doc(uid))]);
    if (s.data()?.estado !== "pendiente") return false;
    tx.update(ref, { estado, resuelta_por_uid: actor, respuesta: motivo, resuelta_en: FieldValue.serverTimestamp() });
    tx.set(col().doc(uid).collection("auditoria").doc(), {
      accion: `solicitud_rol_${estado}`,
      rol: (u.data()?.rol as Rol | undefined) ?? "usuario",
      ...(motivo ? { motivo } : {}),
      id_usuario_actor: actor,
      en: FieldValue.serverTimestamp(),
    });
    return true;
  });
}

export type ResultadoRechazo = "rechazado" | "ya_rechazado" | "aprobado" | "no_existe";

/**
 * Pending -> rejected. Keeps the doc and the Auth user (history). Idempotent: an already rejected user is left
 * untouched (no second audit entry). An approved user is not touched: revoking access is a different action.
 */
export async function rechazarUsuario(
  uid: string,
  actor: { uid: string; correo: string },
  motivo?: string,
): Promise<ResultadoRechazo> {
  const ref = col().doc(uid);
  const snap = await ref.get();
  if (!snap.exists) return "no_existe";
  const u = snap.data() as Usuario;
  if (u.esta_aprobado) return "aprobado";
  if (u.estado === "rechazado") return "ya_rechazado";
  const texto = motivo?.trim() || null;
  await ref.update({
    esta_aprobado: false,
    estado: "rechazado",
    rechazado_en: FieldValue.serverTimestamp(),
    rechazado_por_uid: actor.uid,
    rechazado_por_correo: actor.correo,
    motivo: texto,
    actualizado_en: FieldValue.serverTimestamp(),
  });
  await auditar(uid, "rechazado", actor.uid, u.rol, texto);
  return "rechazado";
}

/** Who deleted which account, when and why. Outside the account, because its document goes away. */
export async function auditarEliminacion(uid: string, u: Usuario, actor: { uid: string; correo: string }, motivo: string) {
  await adminDb().collection("auditoria_borrado_usuarios").add({
    usuario_uid: uid,
    nombre: u.nombre,
    correo: u.correo,
    rol: u.rol,
    motivo,
    por_uid: actor.uid,
    por_correo: actor.correo,
    en: FieldValue.serverTimestamp(),
  });
}

/** The account and its open role request. Its `auditoria` stays: who approved it and changed its role is history. */
export async function borrarUsuario(uid: string) {
  await adminDb().batch().delete(solicitudes().doc(uid)).delete(col().doc(uid)).commit();
}

/** Append-only record of who changed whom and when (AUTH-8). */
async function auditar(uid: string, accion: string, actor: string | undefined, rol: Rol, motivo?: string | null) {
  await col().doc(uid).collection("auditoria").add({
    accion,
    rol,
    ...(motivo ? { motivo } : {}),
    id_usuario_actor: actor ?? null,
    en: FieldValue.serverTimestamp(),
  });
}
