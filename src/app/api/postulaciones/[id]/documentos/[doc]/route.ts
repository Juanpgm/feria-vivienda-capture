import { respuesta } from "@/modules/auth/server/api";
import { requireSesion } from "@/modules/auth/server/sesion";
import { conPostulacion, idValido } from "@/modules/postulacion/server/api";
import { eliminarDocumento, enlaceDocumento } from "@/modules/postulacion/server/documentos.repo";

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

/** Staff only: deletes a document for good (file and record; the historial keeps who and when). `?motivo=reemplazo` when a new file takes its place. */
export function DELETE(req: Request, ctx: Ctx) {
  return conPostulacion(async () => {
    const actor = await requireSesion("usuario");
    const { id, doc } = await ctx.params;
    if (!idValido(id) || !idValido(doc)) return respuesta(404, { error: "Documento no encontrado" });
    const reemplazo = new URL(req.url).searchParams.get("motivo") === "reemplazo";
    return respuesta(200, await eliminarDocumento(id, doc, actor, reemplazo ? "reemplazar" : "eliminar"));
  });
}
