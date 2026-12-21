"use client";

// "Mi cuenta": the person's own signature and identity document. Only they can load and see them.
import { useRef, useState } from "react";
import { ErrorFoto, procesarArchivo } from "@/modules/documentos/ui/procesarImagen";
import { CapturaFirma } from "@/modules/firma/ui/CapturaFirma";
import { Button } from "@/shared/ui/Button";
import { post } from "./post";

const MAX_PDF = 4 * 1024 * 1024;

function Mensaje({ error, ok }: { error: string; ok: string }) {
  return (
    <div aria-live="polite">
      {error && <p role="alert" className="text-sm font-medium text-danger">{error}</p>}
      {ok && <p className="text-sm font-medium text-success">{ok}</p>}
    </div>
  );
}

export function MiFirma({ guardada }: { guardada: boolean }) {
  const [version, setVersion] = useState(guardada ? 1 : 0); // 0: none stored; it also refreshes the picture
  const [cambiar, setCambiar] = useState(!guardada);
  const [firma, setFirma] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  async function guardar() {
    setOcupado(true);
    setError("");
    const r = await post("/api/cuenta/firma", { firma });
    setOcupado(false);
    if (r.error) return setError(r.error);
    setFirma("");
    setVersion(version + 1);
    setCambiar(false);
    setOk("Firma guardada.");
  }

  return (
    <div className="flex flex-col items-start gap-4">
      <p className="text-sm text-muted">Guárdela una vez y úsela para validar postulaciones. Puede cambiarla cuando quiera.</p>
      {cambiar ? (
        <>
          <div className="w-full">
            <CapturaFirma valor={firma} onCambio={setFirma} alt="Vista previa de su firma" />
          </div>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => void guardar()} disabled={ocupado || !firma}>{ocupado ? "Guardando…" : "Guardar firma"}</Button>
            {version > 0 && (
              <Button
                variant="secondary"
                disabled={ocupado}
                onClick={() => {
                  setFirma("");
                  setCambiar(false);
                }}
              >
                Cancelar
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- private, uncached image behind the session */}
          <img src={`/api/cuenta/firma?v=${version}`} alt="Su firma guardada" className="h-28 w-56 rounded-lg border border-border bg-white object-contain" />
          <Button
            variant="secondary"
            onClick={() => {
              setOk("");
              setCambiar(true);
            }}
          >
            Cambiar mi firma
          </Button>
        </>
      )}
      <Mensaje error={error} ok={ok} />
    </div>
  );
}

export function MiCedula({ guardada }: { guardada: boolean }) {
  const entrada = useRef<HTMLInputElement>(null);
  const [tiene, setTiene] = useState(guardada);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  async function subir(archivo: File) {
    setOcupado(true);
    setError("");
    setOk("");
    try {
      const esPdf = archivo.type === "application/pdf";
      if (esPdf && archivo.size > MAX_PDF) throw new ErrorFoto("El archivo supera el máximo de 4 MB.");
      // A phone photo is reduced on the device, as the photos of a postulación are.
      const cuerpo = esPdf ? archivo : (await procesarArchivo(archivo)).blob;
      const res = await fetch("/api/cuenta/cedula", { method: "POST", body: cuerpo }).catch(() => null);
      if (!res?.ok) throw new ErrorFoto((await res?.json().catch(() => null))?.error ?? "No hay conexión. Intente de nuevo.");
      setTiene(true);
      setOk("Cédula guardada.");
    } catch (e) {
      setError(e instanceof ErrorFoto ? e.message : "No se pudo leer el archivo. Intente con otro.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-4">
      <p className="text-sm text-muted">{tiene ? "Su cédula está guardada. Puede cargar otra para reemplazarla." : "Aún no ha cargado su cédula."} Archivo JPG, PNG o PDF.</p>
      <input
        ref={entrada}
        type="file"
        accept="image/jpeg,image/png,application/pdf"
        aria-label="Archivo de su cédula"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void subir(f);
        }}
      />
      <div className="flex flex-wrap items-center gap-4">
        <Button variant={tiene ? "secondary" : "primary"} disabled={ocupado} onClick={() => entrada.current?.click()}>
          {ocupado ? "Guardando…" : tiene ? "Cargar otra cédula" : "Cargar mi cédula"}
        </Button>
        {tiene && (
          <a href="/api/cuenta/cedula" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2">
            Ver mi cédula
          </a>
        )}
      </div>
      <Mensaje error={error} ok={ok} />
    </div>
  );
}
