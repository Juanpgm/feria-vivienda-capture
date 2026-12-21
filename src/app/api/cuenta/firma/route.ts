import { z } from "zod";
import { archivoPrivado, respuesta } from "@/modules/auth/server/api";
import { requireSesion } from "@/modules/auth/server/sesion";
import { actualizarFirma, obtenerUsuario } from "@/modules/auth/server/usuarios.repo";
import { decodificarFirmaPng } from "@/modules/mejoramiento/domain/firmaInspector";
import { claveFirmaInspector } from "@/modules/mejoramiento/domain/fotos";
import { conVisita } from "@/modules/mejoramiento/server/api";
import { VisitaError } from "@/modules/mejoramiento/server/visitas.repo";
import { guardarObjeto, leerObjeto } from "@/shared/s3";

export const runtime = "nodejs";

const body = z.object({ firma: z.string().max(400_000) });

/**
 * Registers the person's own handwritten signature in S3 (inspectores/{uid}/firma.png). Inspectors use it on every visit;
 * everyone, to validate postulaciones. A later one gets its own key: the visits already signed keep showing theirs.
 */
export function POST(req: Request) {
  return conVisita(async () => {
    const { uid } = await requireSesion("usuario");
    const { firma } = body.parse(await req.json().catch(() => ({})));
    const r = decodificarFirmaPng(firma);
    if (!r.ok) throw new VisitaError(422, r.error);
    const primera = claveFirmaInspector(uid);
    const key = (await obtenerUsuario(uid))?.firma_key ? primera.replace(".png", `-${Date.now()}.png`) : primera;
    await guardarObjeto(key, r.bytes, "image/png");
    await actualizarFirma(uid, key);
    return respuesta(200, { ok: true });
  });
}

/** The person's own signature, nobody else's. */
export function GET() {
  return conVisita(async () => {
    const { uid } = await requireSesion("usuario");
    const key = (await obtenerUsuario(uid))?.firma_key;
    const datos = key ? await leerObjeto(key) : null;
    return datos ? archivoPrivado(datos, "image/png") : respuesta(404, { error: "No tiene una firma guardada" });
  });
}
