import { ALLOWED_EMAIL_DOMAIN } from "@/shared/config";

export const ROLES = ["usuario", "inspector", "admin", "superadmin"] as const;
export type Rol = (typeof ROLES)[number];

export const COOKIE_SESION = "sesion";

export const esRol = (v: unknown): v is Rol => ROLES.includes(v as Rol);

/** True when `actual` is at least `minimo` (usuario < inspector < admin < superadmin). */
export const tieneRol = (actual: Rol, minimo: Rol) => ROLES.indexOf(actual) >= ROLES.indexOf(minimo);

/** Roles an admin may assign and manage; superadmin manages every role. */
const GESTIONADOS_POR_ADMIN: readonly Rol[] = ["usuario", "inspector"];

export function puedeGestionar(actor: Rol, objetivo: Rol): boolean {
  if (actor === "superadmin") return true;
  return actor === "admin" && GESTIONADOS_POR_ADMIN.includes(objetivo);
}

/** Roles `actor` may give to someone else (role selector in Usuarios). */
export const rolesAsignables = (actor: Rol): Rol[] => ROLES.filter((r) => puedeGestionar(actor, r));

export const ETIQUETA_ROL: Record<Rol, string> = {
  usuario: "Usuario",
  inspector: "Inspector",
  admin: "Administrador",
  superadmin: "Superadministrador",
};

export type ResultadoPermiso = "ok" | "propia" | "rol";

/** Approve / reject check: nobody acts on their own account, and the actor must manage the target's role. */
export function permisoSobreUsuario(actor: { uid: string; rol: Rol }, objetivo: { uid: string; rol: Rol }): ResultadoPermiso {
  if (actor.uid === objetivo.uid) return "propia";
  return puedeGestionar(actor.rol, objetivo.rol) ? "ok" : "rol";
}

export const MOTIVO_MAX = 200;
/** Shortest reason accepted for deleting an account (it is mandatory there). */
export const MOTIVO_MIN = 10;

export const MENSAJE_RECHAZADO = "Su solicitud no fue aprobada. Comuníquese con un administrador.";

/** Used only by the Google rule: the institutional domain is required for Google sign-in, not for email+password. */
export const correoEnDominio = (correo: string | undefined | null): boolean =>
  !!correo && correo.trim().toLowerCase().endsWith(`@${ALLOWED_EMAIL_DOMAIN}`);

/**
 * Pages an unapproved (pending) Google session may see; first entry is the landing they are redirected to.
 * "/dashboard" is a placeholder: phase 4 only has to add the page and call the guard with `soloLectura`.
 */
export const RUTAS_SOLO_LECTURA = ["/", "/dashboard"] as const;

export type RechazoAcceso = "dominio" | "no_verificado" | "proveedor";

/**
 * Provider-based admission rule (server-side, from the verified ID token's `firebase.sign_in_provider`).
 * google.com: institutional domain + verified email. password: any domain. Anything else: rejected.
 * Returns null when admitted (approval is still checked separately).
 */
export function rechazoPorProveedor(
  proveedor: string | undefined,
  correo: string | undefined | null,
  emailVerificado: boolean | undefined,
): RechazoAcceso | null {
  if (proveedor === "password") return null;
  if (proveedor !== "google.com") return "proveedor";
  if (!correoEnDominio(correo)) return "dominio";
  return emailVerificado === true ? null : "no_verificado";
}
