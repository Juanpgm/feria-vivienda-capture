import { respuesta } from "@/modules/auth/server/api";
import { tieneRol } from "@/modules/auth/domain/roles";
import { accesoCarga, conPostulacion, idValido } from "@/modules/postulacion/server/api";
import { chequeo } from "@/modules/postulacion/server/documentos.repo";

export const runtime = "nodejs";

/** Checklist of required documents. The citizen sees the state of each requirement, never the files nor who sent them. */
export function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return conPostulacion(async () => {
    const { id } = await ctx.params;
    if (!idValido(id)) return respuesta(404, { error: "Postulación no encontrada" });
    const sesion = await accesoCarga(req, id);
    const c = await chequeo(id);
    return respuesta(200, sesion ? { ...c, puede_revisar: tieneRol(sesion.rol, "admin") } : { convocatoria: c.convocatoria, exigir_documentos: c.exigir_documentos, requisitos: c.requisitos, personas: c.personas, editable: c.editable });
  });
}
