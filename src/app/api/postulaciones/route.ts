import { respuesta } from "@/modules/auth/server/api";
import { conPostulacion, puertaPublica } from "@/modules/postulacion/server/api";
import { entradaCreacion, MAX_CUERPO } from "@/modules/postulacion/server/entrada";
import { adjuntarIdentidad, recalcularFaltantes } from "@/modules/postulacion/server/documentos.repo";
import { crearPostulacion, emitirCarga } from "@/modules/postulacion/server/postulaciones.repo";

export const runtime = "nodejs";

/** Creates a postulación: data, ID photos and signature in one request (public while the form is enabled, or staff). */
export function POST(req: Request) {
  return conPostulacion(async () => {
    const { sesion, rechazo } = await puertaPublica(req);
    if (rechazo) return rechazo;
    if (Number(req.headers.get("content-length") ?? 0) > MAX_CUERPO) return respuesta(413, { error: "El envío es demasiado grande. Tome las fotos de nuevo." });
    const envio = entradaCreacion(await req.json().catch(() => ({})));
    const creada = await crearPostulacion(envio, sesion);
    // A document the device could read counts as attached from the start. Best effort: if it fails, the documents step asks for it.
    if (envio.documento_legible) await adjuntarIdentidad(creada.id, envio.adjuntos, sesion).catch(() => undefined);
    // The required documents of the convocatoria count as pending from the start.
    // Best effort: the postulación is already stored, and the list is rebuilt again on every later change and before validating.
    await recalcularFaltantes(creada.id).catch(() => undefined);
    // The citizen gets a short permission to attach documents to THIS postulación only; staff use their session.
    return respuesta(201, sesion ? creada : { ...creada, carga: emitirCarga(creada.id) });
  });
}
