import { z } from "zod";
import { respuesta } from "@/modules/auth/server/api";
import { requireSesion } from "@/modules/auth/server/sesion";
import { convocatoriaSchema } from "@/modules/postulacion/domain/documento";
import { conPostulacion } from "@/modules/postulacion/server/api";
import { fijarConvocatoria } from "@/modules/postulacion/server/documentos.repo";

export const runtime = "nodejs";

/** Admin+ only: sets (or clears, with null) the active convocatoria that drives the document requirements. */
export function PUT(req: Request) {
  return conPostulacion(async () => {
    const actor = await requireSesion("admin");
    const { convocatoria } = z.object({ convocatoria: convocatoriaSchema.nullable() }).parse(await req.json().catch(() => ({})));
    await fijarConvocatoria(convocatoria, actor);
    return respuesta(200, { convocatoria });
  });
}
