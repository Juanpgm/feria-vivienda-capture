import { respuesta } from "@/modules/auth/server/api";
import { requireSesion } from "@/modules/auth/server/sesion";
import { conPostulacion, idValido } from "@/modules/postulacion/server/api";
import { enlaceDocumento, retirarDocumento } from "@/modules/postulacion/server/documentos.repo";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string; doc: string }> };

/** Staff only: a short-lived link to see the document. Each request is logged. */
export function GET(req: Request, ctx: Ctx) {
  return conPostulacion(async () => {
    const actor = await requireSesion("usuario");
    const { id, doc } = await ctx.params;
    if (!idValido(id) || !idValido(doc)) return respuesta(404, { error: "Documento no encontrado" });
    return respuesta(200, await enlaceDocumento(id, doc, actor, req.headers.get("user-agent") ?? ""));
  });
}

/** Staff only: withdraws a document (it stops counting; the file is kept). */
export function DELETE(_req: Request, ctx: Ctx) {
  return conPostulacion(async () => {
    const actor = await requireSesion("usuario");
    const { id, doc } = await ctx.params;
    if (!idValido(id) || !idValido(doc)) return respuesta(404, { error: "Documento no encontrado" });
    return respuesta(200, await retirarDocumento(id, doc, actor));
  });
}
