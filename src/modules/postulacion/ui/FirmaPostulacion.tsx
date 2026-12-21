"use client";

// Signature of the postulación: drawn on screen or taken from a file that holds it.
// There is no manual verification here. Like the registro signature, it is sealed over the data and dropped when the
// data changes afterwards.
import { useEffect } from "react";
import { useFormContext, useWatch, type FieldValues } from "react-hook-form";
import { FIRMA_VACIA, firmaVigente, selloDeDatos } from "@/modules/firma/domain/schema";
import { CapturaFirma, type OrigenFirma } from "@/modules/firma/ui/CapturaFirma";
import { useError } from "@/modules/registro/ui/campos";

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
    <section aria-labelledby="firma-titulo" className="flex flex-col gap-4 border-t border-border pt-8">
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
