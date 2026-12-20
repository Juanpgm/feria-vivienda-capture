// Server-only. configuracion/postulaciones: the public form switch, the QR series and the convocatoria.
import { cache } from "react";
import { adminDb } from "@/shared/firebase/admin";

export const refConfig = () => adminDb().collection("configuracion").doc("postulaciones");

/**
 * Shared by everything rendered in one page, so a page reads the document once. Never kept between requests: switching
 * the form off, voiding the QR codes or changing the convocatoria takes effect on the next one.
 */
export const leerConfig = cache(async (): Promise<Record<string, unknown>> => (await refConfig().get()).data() ?? {});
