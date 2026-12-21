import { archivoPrivado, conErrores, respuesta } from "@/modules/auth/server/api";
import { requireSesion } from "@/modules/auth/server/sesion";
import { actualizarCedula, obtenerUsuario } from "@/modules/auth/server/usuarios.repo";
import { claveCedula } from "@/modules/mejoramiento/domain/fotos";
import { coincideContenido, EXTENSIONES, type MimeDocumento } from "@/modules/postulacion/domain/documento";
import { guardarObjeto, leerObjeto } from "@/shared/s3";

export const runtime = "nodejs";

/** Below the 4.5 MB a request body may have on Vercel. */
const MAX = 4 * 1024 * 1024;
const tipoDe = (datos: Uint8Array) => (Object.keys(EXTENSIONES) as MimeDocumento[]).find((m) => coincideContenido(m, datos));

/** The person's own identity document (JPG, PNG or PDF, known by its bytes). A new one replaces the previous. */
export function POST(req: Request) {
  return conErrores(async () => {
    const { uid } = await requireSesion("usuario");
    if (Number(req.headers.get("content-length")) > MAX) return respuesta(413, { error: "El archivo supera el máximo de 4 MB" });
    const datos = new Uint8Array(await req.arrayBuffer());
    if (datos.length > MAX) return respuesta(413, { error: "El archivo supera el máximo de 4 MB" });
    const mime = tipoDe(datos);
    if (!mime) return respuesta(415, { error: "Solo se aceptan archivos PDF, JPG o PNG" });
    const key = claveCedula(uid);
    await guardarObjeto(key, datos, mime);
    await actualizarCedula(uid, key);
    return respuesta(200, { ok: true });
  });
}

/** The person's own document, nobody else's. */
export function GET() {
  return conErrores(async () => {
    const { uid } = await requireSesion("usuario");
    const key = (await obtenerUsuario(uid))?.cedula_key;
    const datos = key ? await leerObjeto(key) : null;
    const mime = datos && tipoDe(datos);
    return mime ? archivoPrivado(datos, mime) : respuesta(404, { error: "No tiene una cédula guardada" });
  });
}
