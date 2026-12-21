"use client";

// Staff edit: what is still missing for validation, live, with a link to each field (S11 "subsanar").
import { useWatch } from "react-hook-form";
import { TIPOS_FOTO } from "@/modules/documentos/domain/imagen";
import { FOTO_CAPTURADA } from "@/modules/documentos/domain/schema";
import { armarDatos, type Valores } from "../domain/armar";
import { faltantesAdjuntos } from "../domain/faltantes";

/** Step of the form that holds a field path ("solicitante.x" and the photos -> 0, "hogar.x" -> 1, "postulacion.x" and the signature -> 2). */
export const pasoDeCampo = (ruta: string) => (ruta.startsWith("hogar.") ? 1 : /^(postulacion|firma|declaracion)\.|^adjuntos\.firma$/.test(ruta) ? 2 : 0);

/**
 * Moves the focus to the control of `ruta` once its step is on screen. Some controls appear a moment later (location
 * after the address search, lazy catalogs), so it retries for a few seconds. What is not a single control (a photo, the
 * signature, a document to attach) declares its path in `data-campo`; the fields of a household member live in a dialog,
 * opened first through its button (`data-integrante`).
 */
export function enfocarCampo(ruta: string) {
  let intentos = 0;
  const integrante = /^hogar\.integrantes\.(\d+)\./.exec(ruta)?.[1];
  const buscar = () => {
    const el = document.querySelector<HTMLElement>(`[name="${CSS.escape(ruta)}"], [data-campo="${CSS.escape(ruta)}"]`);
    if (el && !el.hasAttribute("disabled")) {
      el.focus({ preventScroll: true });
      // Still hidden (its tab is opening): it takes no focus yet.
      if (document.activeElement === el) return el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    if (integrante && !document.querySelector("dialog[open]")) document.querySelector<HTMLElement>(`[data-integrante="${integrante}"]`)?.click();
    if (++intentos < 30) setTimeout(buscar, 150);
  };
  setTimeout(buscar, 50);
}

/** `adjuntos`: pictures the record already holds; the ones loaded in this edit count too. */
export function PorCompletar({ alIr, adjuntos }: { alIr: (ruta: string) => void; adjuntos: readonly string[] }) {
  const v = (useWatch() ?? {}) as Valores;
  const r = armarDatos(v);
  const presentes = [...adjuntos, ...TIPOS_FOTO.filter((t) => v.documentos?.[t] === FOTO_CAPTURADA), ...(v.firma?.imagen ? ["firma"] : [])];
  // A stored record may lack something the form demands today: its message says what to do.
  const faltantes = [...faltantesAdjuntos(presentes), ...(r.ok ? r.faltantes : Object.entries(r.errores).map(([ruta, etiqueta]) => ({ ruta, etiqueta })))];
  if (!faltantes.length)
    return (
      <p role="status" className="mb-6 rounded-lg border border-success p-3 font-semibold text-success">
        Ya no falta ningún dato obligatorio. Guarde los cambios para poder validar la postulación.
      </p>
    );
  return (
    <section aria-labelledby="por-completar" className="mb-6 rounded-lg border-2 border-warning-text bg-warning-bg p-4 text-warning-text">
      <h2 id="por-completar" className="font-bold">Por completar: {faltantes.length} dato(s)</h2>
      <ul className="mt-2 flex flex-wrap gap-2">
        {faltantes.map((f) => (
          <li key={f.ruta}>
            <button type="button" onClick={() => alIr(f.ruta)} className="min-h-9 rounded-full border border-warning-text/40 bg-bg px-3 text-sm font-semibold text-text hover:border-warning-text">
              {f.etiqueta}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
