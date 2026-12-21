import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { CiudadanoError } from "@/modules/ciudadano/server/sesion";
import { SesionError } from "./sesion";

export const respuesta = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status });

/** A private file served to its owner: never cached, never interpreted as another type. */
export const archivoPrivado = (datos: Uint8Array, mime: string) =>
  new NextResponse(new Uint8Array(datos), { headers: { "Content-Type": mime, "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });

/** Maps known failures to JSON errors (Spanish); unknown ones are logged without PII. */
export async function conErrores(fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof SesionError || e instanceof CiudadanoError) return respuesta(e.status, { error: e.message });
    if (e instanceof ZodError) {
      // Dotted paths ("solicitante.telefono_1") so nested schemas map to form fields.
      const campos: Record<string, string[]> = {};
      for (const i of e.issues) (campos[i.path.join(".")] ??= []).push(i.message);
      return respuesta(422, { error: "Datos inválidos", campos });
    }
    const code = (e as { code?: string }).code;
    if (code === "auth/email-already-exists") return respuesta(409, { error: "El correo ya está registrado" });
    // The message is logged only for plain Errors (our own structural hints and Firebase SDK messages); never for
    // SyntaxError, whose text can quote the parsed input.
    const err = e as Error;
    console.error("api error", code ?? err.name, err.name === "Error" ? String(err.message).slice(0, 240) : "");
    return respuesta(500, { error: "Error interno" });
  }
}
