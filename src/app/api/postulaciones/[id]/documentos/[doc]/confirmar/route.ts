import { respuesta } from "@/modules/auth/server/api";
import { accesoCarga, conPostulacion, idValido } from "@/modules/postulacion/server/api";
import { confirmarDocumento } from "@/modules/postulacion/server/documentos.repo";

export const runtime = "nodejs";

/** Step 2 of an upload: the server checks the stored file and counts it. */
export function POST(req: Request, ctx: { params: Promise<{ id: string; doc: string }> }) {
  return conPostulacion(async () => {
    const { id, doc } = await ctx.params;
    if (!idValido(id) || !idValido(doc)) return respuesta(404, { error: "Documento no encontrado" });
    const sesion = await accesoCarga(req, id);
    return respuesta(200, await confirmarDocumento(id, doc, sesion));
  });
}
