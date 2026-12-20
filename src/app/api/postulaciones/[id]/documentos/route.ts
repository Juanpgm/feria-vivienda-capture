import { respuesta } from "@/modules/auth/server/api";
import { leerMeta } from "@/modules/postulacion/domain/documento";
import { accesoCarga, conPostulacion, idValido } from "@/modules/postulacion/server/api";
import { prepararDocumento } from "@/modules/postulacion/server/documentos.repo";

export const runtime = "nodejs";

/** Step 1 of an upload: declares the file and gets the presigned URL to send it (staff, or the citizen of this postulación). */
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return conPostulacion(async () => {
    const { id } = await ctx.params;
    if (!idValido(id)) return respuesta(404, { error: "Postulación no encontrada" });
    const sesion = await accesoCarga(req, id);
    return respuesta(201, await prepararDocumento(id, leerMeta(await req.json().catch(() => ({}))), sesion));
  });
}
