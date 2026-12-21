"use client";

// Signature of the postulación: drawn on screen or taken from a file that holds it.
// There is no manual verification here. Like the registro signature, it is sealed over the data and dropped when the
// data changes afterwards.
import { useEffect, useState } from "react";
import { useFormContext, useWatch, type FieldValues } from "react-hook-form";
import { FIRMA_VACIA, firmaVigente, selloDeDatos } from "@/modules/firma/domain/schema";
import { CapturaFirma, type OrigenFirma } from "@/modules/firma/ui/CapturaFirma";
import { useError } from "@/modules/registro/ui/campos";
import { Button } from "@/shared/ui/Button";

const P = "firma";

export function FirmaPostulacion() {
  const { setValue, getValues } = useFormContext<FieldValues>();
  const errores = useError();
  const error = errores("firma.metodo_firma") ?? errores("firma.imagen");
  const valores = useWatch() as Record<string, Record<string, unknown>>;
  const firma = valores.firma ?? {};
  const registrada = !!firma.metodo_firma && !!firma.sello;
  const vigente = registrada && firmaVigente(valores);

  // Data edited after signing: the signature no longer covers what is on screen.
  useEffect(() => {
    if (registrada && !vigente) setValue(P, { ...FIRMA_VACIA, obsoleta: true }, { shouldDirty: true });
  }, [registrada, vigente, setValue]);

  const guardar = (url: string, origen: OrigenFirma) =>
    setValue(P, url ? { ...FIRMA_VACIA, metodo_firma: "dibujada", imagen: url, origen, sello: selloDeDatos(getValues()) } : { ...FIRMA_VACIA }, { shouldDirty: true, shouldValidate: !!url });

  return (
    <section aria-labelledby="firma-titulo" data-campo="adjuntos.firma" tabIndex={-1} className="flex scroll-mt-24 flex-col gap-4 border-t border-border pt-8">
      <div>
        <h3 id="firma-titulo" className="text-lg font-bold text-primary-strong">Firma del solicitante</h3>
        <p className="mt-1 max-w-prose text-sm text-muted">Firme con el dedo, el mouse o un lápiz. Si no puede firmar en pantalla, suba una foto, un escaneo o un PDF con su firma.</p>
      </div>
      {firma.obsoleta === true && (
        <p role="alert" className="rounded-lg bg-warning-bg p-3 font-medium text-warning-text">
          Los datos cambiaron después de firmar, por eso la firma se borró. Firme de nuevo.
        </p>
      )}

      <CapturaFirma valor={vigente ? String(firma.imagen) : ""} origen={firma.origen === "imagen" ? "imagen" : "pantalla"} onCambio={guardar} alt="Firma del solicitante" error={error} />
    </section>
  );
}

/**
 * Staff edit: the signature the record holds, and the chance to take another one. It is not sealed over the data: the
 * official corrects data the applicant already signed for, and every edit is in the history with its author.
 */
export function FirmaGuardada({ guardada }: { guardada?: string }) {
  const { setValue } = useFormContext<FieldValues>();
  const firma = (useWatch({ name: P }) ?? {}) as Record<string, unknown>;
  const [cambiar, setCambiar] = useState(!guardada || !!firma.imagen);
  const poner = (url: string, origen: OrigenFirma) => setValue(P, url ? { ...FIRMA_VACIA, metodo_firma: "dibujada", imagen: url, origen } : { ...FIRMA_VACIA }, { shouldDirty: true });
  return (
    <section aria-labelledby="firma-titulo" data-campo="adjuntos.firma" tabIndex={-1} className="flex scroll-mt-24 flex-col items-start gap-4 border-t border-border pt-8 focus:outline-2 focus:outline-offset-4 focus:outline-primary">
      <h3 id="firma-titulo" className="text-lg font-bold text-primary-strong">Firma del solicitante</h3>
      {guardada && !cambiar && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- private, uncached image behind the session */}
          <img src={guardada} alt="Firma guardada del solicitante" className="h-28 w-56 rounded-lg border border-border bg-white object-contain" />
          <Button variant="secondary" onClick={() => setCambiar(true)}>Cargar otra firma</Button>
        </>
      )}
      {cambiar && (
        <>
          <p className="max-w-prose text-sm text-muted">{guardada ? "La firma nueva reemplaza a la guardada cuando guarde los cambios." : "Esta postulación no tiene firma: regístrela aquí."}</p>
          <div className="w-full">
            <CapturaFirma valor={String(firma.imagen ?? "")} origen={firma.origen === "imagen" ? "imagen" : "pantalla"} onCambio={poner} alt="Firma del solicitante" />
          </div>
          {guardada && (
            <Button
              variant="secondary"
              onClick={() => {
                poner("", "pantalla");
                setCambiar(false);
              }}
            >
              Conservar la firma guardada
            </Button>
          )}
        </>
      )}
    </section>
  );
}
