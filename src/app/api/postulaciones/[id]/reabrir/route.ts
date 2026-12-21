import { respuesta } from "@/modules/auth/server/api";
import { requireSesion } from "@/modules/auth/server/sesion";
import { conPostulacion, idValido } from "@/modules/postulacion/server/api";
import { recalcularFaltantes } from "@/modules/postulacion/server/documentos.repo";
import { reabrirPostulacion } from "@/modules/postulacion/server/postulaciones.repo";

export const runtime = "nodejs";

/** Any approved official opens a validated postulación to changes, so every field can be corrected; its validation is voided. */
export function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return conPostulacion(async () => {
    const actor = await requireSesion("usuario");
    const { id } = await ctx.params;
    if (!idValido(id)) return respuesta(404, { error: "Postulación no encontrada" });
    await reabrirPostulacion(id, actor);
    return respuesta(200, { id, faltantes: await recalcularFaltantes(id) });
  });
}
