import { respuesta } from "@/modules/auth/server/api";
import { requireSesion } from "@/modules/auth/server/sesion";
import { leerRevision } from "@/modules/postulacion/domain/documento";
import { conPostulacion, idValido } from "@/modules/postulacion/server/api";
import { revisarDocumento } from "@/modules/postulacion/server/documentos.repo";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string; doc: string }> };

/** Admin or superadmin only: validates the document, or rejects it with a justification of at least 100 characters. */
export function POST(req: Request, ctx: Ctx) {
  return conPostulacion(async () => {
    const actor = await requireSesion("admin");
    const { id, doc } = await ctx.params;
    if (!idValido(id) || !idValido(doc)) return respuesta(404, { error: "Documento no encontrado" });
    const pedida = leerRevision(await req.json().catch(() => null));
    return respuesta(200, await revisarDocumento(id, doc, pedida, actor));
  });
}
