import { z } from "zod";
import { MOTIVO_MAX, MOTIVO_MIN, permisoSobreUsuario } from "@/modules/auth/domain/roles";
import { conErrores, respuesta } from "@/modules/auth/server/api";
import { requireSesion } from "@/modules/auth/server/sesion";
import { auditarEliminacion, borrarUsuario, obtenerUsuario } from "@/modules/auth/server/usuarios.repo";
import { adminAuth } from "@/shared/firebase/admin";
import { borrarObjeto } from "@/shared/s3";

const body = z.object({ motivo: z.string().trim().min(MOTIVO_MIN).max(MOTIVO_MAX) });

export const runtime = "nodejs";

/**
 * Deletes an approved account for good; same role rules as approval, and nobody deletes their own. The audit entry goes
 * first (without it nothing is deleted), then the access (its session cookie stops verifying at once), then the data, so
 * an attempt that stops halfway can be repeated. What the person registered stays, with their name; their signature
 * too, because the visits they signed show it. A refused account is not deleted: it could register again.
 */
export function POST(req: Request, ctx: { params: Promise<{ uid: string }> }) {
  return conErrores(async () => {
    const actor = await requireSesion("admin");
    const { uid } = await ctx.params;
    const { motivo } = body.parse(await req.json().catch(() => ({})));

    const objetivo = await obtenerUsuario(uid);
    if (!objetivo) return respuesta(404, { error: "Usuario no encontrado" });
    const permiso = permisoSobreUsuario(actor, { uid, rol: objetivo.rol });
    if (permiso === "propia") return respuesta(403, { error: "No puede eliminar su propia cuenta" });
    if (permiso === "rol") return respuesta(403, { error: "No puede eliminar una cuenta con ese rol" });
    if (!objetivo.esta_aprobado) return respuesta(409, { error: "Solo se eliminan cuentas aprobadas; esta puede quedar como no aprobada" });

    await auditarEliminacion(uid, objetivo, { uid: actor.uid, correo: actor.correo }, motivo);
    await adminAuth().deleteUser(uid).catch((e: { code?: string }) => {
      if (e.code !== "auth/user-not-found") throw e;
    });
    await borrarUsuario(uid);
    if (objetivo.cedula_key) await borrarObjeto(objetivo.cedula_key).catch(() => console.error("identity document of a deleted account left in S3", uid));
    return respuesta(200, { ok: true });
  });
}
