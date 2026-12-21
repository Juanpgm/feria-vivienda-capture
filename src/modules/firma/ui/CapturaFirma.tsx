"use client";

// The signature wherever the app asks for one: drawn on screen or taken from a file (JPG, PNG, PDF), where it is found,
// cropped and framed. A drawn signature is received with every stroke: no other button is needed for it to count.
import { useRef, useState } from "react";
import { Button } from "@/shared/ui/Button";
import { ErrorFirma, leerFirma, TIPOS_ARCHIVO_FIRMA } from "./leerFirma";
import { PadFirma } from "./PadFirma";

export type OrigenFirma = "pantalla" | "imagen";
const MODOS: Record<OrigenFirma, string> = { pantalla: "Firmar en pantalla", imagen: "Subir archivo de la firma" };

type Props = {
  /** Data URL of the current signature, "" when there is none. */
  valor: string;
  origen?: OrigenFirma;
  /** `""` when the signature is erased. */
  onCambio: (dataUrl: string, origen: OrigenFirma) => void;
  /** Alternative text of the picture ("Firma del solicitante"). */
  alt: string;
  error?: string;
};

export function CapturaFirma({ valor, origen = "pantalla", onCambio, alt, error }: Props) {
  const [abierta, setAbierta] = useState(!valor);
  const [modo, setModo] = useState<OrigenFirma>(origen);
  const [problema, setProblema] = useState("");
  const [leyendo, setLeyendo] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);
  // Dropped from outside (the data changed after signing): the strokes on screen go with it, so nobody believes the
  // signature is still there.
  const [emitido, setEmitido] = useState(valor);
  const [hoja, setHoja] = useState(0);
  if (!valor && emitido) {
    setEmitido("");
    setAbierta(true);
    setHoja(hoja + 1);
  }

  const emitir = (url: string, desde: OrigenFirma) => {
    setEmitido(url);
    onCambio(url, desde);
  };

  async function alElegir(e: React.ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0];
    e.target.value = "";
    if (!archivo) return;
    setProblema("");
    setLeyendo(true);
    try {
      emitir(await leerFirma(archivo), "imagen");
      setAbierta(false);
    } catch (x) {
      setProblema(x instanceof ErrorFirma ? x.message : "No se pudo leer el archivo. Intente de nuevo.");
    } finally {
      setLeyendo(false);
    }
  }

  const registrada = (
    <p role="status" className="font-semibold text-success">
      Firma registrada{origen === "imagen" ? " (archivo)" : ""}.
    </p>
  );

  if (valor && !abierta)
    return (
      <div className="flex flex-col items-start gap-3">
        {registrada}
        {/* eslint-disable-next-line @next/next/no-img-element -- local data URL */}
        <img src={valor} alt={alt} className="h-28 w-56 rounded-lg border border-border bg-white object-contain" />
        <Button
          variant="secondary"
          onClick={() => {
            setAbierta(true);
            emitir("", origen);
          }}
        >
          Firmar de nuevo
        </Button>
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      <div role="radiogroup" aria-label="Cómo firma" className="flex w-full max-w-xl rounded-lg border border-border bg-surface p-1">
        {(Object.keys(MODOS) as OrigenFirma[]).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={modo === m}
            onClick={() => {
              if (m === modo) return;
              setModo(m);
              setProblema("");
              if (valor) emitir("", m); // the strokes leave the screen: they stop counting
            }}
            className={`min-h-11 flex-1 rounded-md px-3 text-sm font-semibold ${modo === m ? "bg-bg text-primary-strong shadow-sm" : "text-muted"}`}
          >
            {MODOS[m]}
          </button>
        ))}
      </div>
      {modo === "pantalla" ? (
        <>
          <PadFirma
            key={hoja}
            onDibujo={(url) => {
              if (url || valor) emitir(url, "pantalla");
            }}
            onConfirmar={(url) => {
              emitir(url, "pantalla");
              setAbierta(false);
            }}
          />
          {valor && registrada}
        </>
      ) : (
        <div className="flex max-w-xl flex-col gap-3">
          <p className="text-sm text-muted">
            Suba una foto, un escaneo o un PDF (JPG, PNG o PDF) donde se vea la firma sobre papel claro. La buscamos en la hoja y la recortamos: revise el
            resultado antes de continuar.
          </p>
          <input ref={entrada} type="file" accept={TIPOS_ARCHIVO_FIRMA} className="sr-only" aria-label="Archivo de la firma" onChange={alElegir} />
          <div>
            <Button onClick={() => entrada.current?.click()} disabled={leyendo}>{leyendo ? "Buscando la firma…" : "Elegir archivo de la firma"}</Button>
          </div>
        </div>
      )}
      {(problema || error) && (
        <p role="alert" className="text-sm font-medium text-danger">
          {problema || error}
        </p>
      )}
    </div>
  );
}
