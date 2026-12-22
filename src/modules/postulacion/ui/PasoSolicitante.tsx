"use client";

import { useEffect, useRef, useState } from "react";
import { useFormContext, useWatch, type FieldValues } from "react-hook-form";
import { TIPOS_FOTO } from "@/modules/documentos/domain/imagen";
import { FOTO_CAPTURADA } from "@/modules/documentos/domain/schema";
import { FotoCaptura } from "@/modules/documentos/ui/FotoCaptura";
import { cargarFoto, cargarOriginal } from "@/modules/documentos/ui/fotos";
import { leerDocumento } from "@/modules/documentos/ui/leerDocumento";
import { PasoConsentimiento } from "@/modules/consentimiento/ui/PasoConsentimiento";
import { PasoInmueble, type UbicacionGeocodificada } from "@/modules/inmueble/ui/PasoInmueble";
import { CampoFecha } from "@/modules/registro/ui/CampoFecha";
import { CampoTelefono } from "@/modules/registro/ui/CampoTelefono";
import { CampoTexto, useError } from "@/modules/registro/ui/campos";
import { normalizarNombre } from "@/shared/normalizacion/texto";
import { fechaBogota } from "@/shared/tiempo";
import {
  CONDICIONES_ESPECIALES, GENEROS_SOLICITANTE, GRUPOS_SISBEN, OCUPACIONES_SOLICITANTE, SUBGRUPO_MAX, TIPOS_DOCUMENTO_SOLICITANTE, opciones,
} from "../domain/catalogos";
import { CampoCondiciones, CampoMoneda, CampoMunicipio, CampoSelect, CampoSiNo, Grupo } from "./campos";

const P = "solicitante.";
const nombre = (v: string) => (v.trim() ? normalizarNombre(v) : null);
/** Geocoder of the Alcaldía through our API (null when it cannot locate the address or is unavailable). */
async function ubicar(direccion: string): Promise<UbicacionGeocodificada | null> {
  const r = await fetch("/api/postulaciones/ubicar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ direccion }) });
  return r.ok ? ((await r.json()).ubicacion ?? null) : null;
}
const SUBGRUPOS = Array.from({ length: SUBGRUPO_MAX }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));

/** Fields the photos of the document can fill. The number is not one of them: it is fixed at entry and only compared. */
const LEIBLES = ["tipo_documento", "nombre_completo", "fecha_nacimiento", "fecha_expedicion", "lugar_expedicion"] as const;
const AVISO_LECTURA = {
  leyendo: "Leyendo los datos de su documento. Puede tardar unos segundos…",
  leido: "Tomamos estos datos de las fotos de su documento. Revíselos y corrija lo que no esté bien.",
  no_leido: "No pudimos leer los datos en las fotos. Escríbalos tal como aparecen en su documento.",
} as const;

/**
 * Step 1: photos of the identity document first (S16), read on the device to fill section 1 of the format (jefe del hogar).
 * `conAutorizacion` (creation): the data-treatment authorization comes first; nothing else is asked until it is given.
 * `fotoGuardada` (staff edit): URL of the photo the record holds; new photos are optional replacements.
 */
export function PasoSolicitante({ borradorId, documentoFijo, conAutorizacion, fotoGuardada }: { borradorId: string; documentoFijo: boolean; conAutorizacion: boolean; fotoGuardada?: (tipo: string) => string | undefined }) {
  const error = useError();
  const [genero, ocupacion, caja, sisben, nacimiento] = useWatch({ name: [P + "genero", P + "ocupacion", P + "caja_compensacion", P + "sisben", P + "lugar_nacimiento"] }) as string[];
  const { getValues, setValue } = useFormContext<FieldValues>();
  const [frente, reverso] = (useWatch({ name: ["documentos.documento_frente", "documentos.documento_reverso"] }) as string[]).map((v) => v === FOTO_CAPTURADA);
  const [lectura, setLectura] = useState<keyof typeof AVISO_LECTURA | null>(null);
  // On creation the identification fields wait for the photos: what can be read is not asked. An edit shows them as they are.
  const pedirDatos = !conAutorizacion || (frente && reverso && lectura !== "leyendo");

  /** Runs after the person stores or removes a photo: with both sides, reads them and fills what it finds. */
  const turno = useRef(0);
  // A reading still running when the person leaves the step writes nothing.
  useEffect(() => () => void turno.current++, []);
  async function alCambiarFoto() {
    const mio = ++turno.current; // a photo changed while reading: the older reading is dropped
    const completas = TIPOS_FOTO.every((t) => getValues(`documentos.${t}`) === FOTO_CAPTURADA);
    setValue("documentos.legible", false);
    if (!conAutorizacion || !completas) return setLectura(null);
    setLectura("leyendo");
    try {
      const [f, r] = await Promise.all(TIPOS_FOTO.map((t) => cargarFoto(borradorId, t)));
      if (!f || !r) throw new Error("sin fotos");
      const { coincide, ...datos } = await leerDocumento(cargarOriginal(borradorId, "documento_frente") ?? f.blob, cargarOriginal(borradorId, "documento_reverso") ?? r.blob, String(getValues(P + "numero_documento") ?? ""));
      if (mio !== turno.current) return;
      for (const campo of LEIBLES) if (datos[campo]) setValue(P + campo, datos[campo], { shouldDirty: true, shouldValidate: true });
      setValue("documentos.legible", coincide, { shouldDirty: true });
      setLectura(LEIBLES.some((c) => datos[c]) ? "leido" : "no_leido");
    } catch {
      // No engine (old browser, no memory, no network for its files): the form works as before, typed by hand.
      if (mio === turno.current) setLectura("no_leido");
    }
  }
  const [tratamiento, sensibles] = useWatch({ name: ["consentimiento.acepta_tratamiento", "consentimiento.acepta_datos_sensibles"] }) as boolean[];
  const autorizado = !conAutorizacion || (tratamiento === true && sensibles === true);

  return (
    <div className="flex flex-col gap-8">
      {conAutorizacion && (
        <Grupo titulo="Autorización de tratamiento de datos" columnas={false}>
          <PasoConsentimiento plegable />
          {!autorizado && (
            <p role="status" className="rounded-lg border border-border bg-surface p-3 text-sm font-medium">
              Para continuar con el registro debe autorizar el tratamiento de sus datos personales y de sus datos sensibles.
            </p>
          )}
        </Grupo>
      )}
      {autorizado && (
      <>
      <Grupo titulo="Identificación" descripcion={conAutorizacion ? "Empiece por las fotos de su documento de identidad: de ellas tomamos sus datos para que no tenga que escribirlos." : "Puede corregir cualquier dato y volver a cargar las fotos del documento."}>
        <div className="flex flex-col gap-6 sm:col-span-2">
          <div className="rounded-lg border border-border bg-surface p-4">
            <p className="font-semibold">{conAutorizacion ? "Sin las dos fotos no se puede registrar la postulación." : "Las fotos guardadas se conservan mientras no cargue otras."}</p>
            <p className="mt-1 text-sm text-muted">
              Primero la parte de adelante (donde sale la foto) y después la de atrás. Con buena luz, sin reflejos y el documento completo dentro del marco.
              Solo el personal autorizado de la Secretaría puede verlas.
            </p>
          </div>
          {TIPOS_FOTO.map((tipo) => (
            <FotoCaptura
              key={tipo}
              borradorId={borradorId}
              tipo={tipo}
              errorFormulario={error(`documentos.${tipo}`)}
              guardada={fotoGuardada?.(tipo)}
              bloqueada={conAutorizacion && tipo === "documento_reverso" && !frente ? "Primero tome la foto de la parte de adelante." : undefined}
              alCambiar={() => void alCambiarFoto()}
            />
          ))}
          <p role="status" className={lectura ? "rounded-lg border border-border bg-surface p-3 text-sm font-medium" : "sr-only"}>
            {lectura ? AVISO_LECTURA[lectura] : ""}
          </p>
        </div>
        {pedirDatos && (
          <>
            <div className="sm:col-span-2">
              <CampoTexto name={P + "nombre_completo"} label="Nombre completo" autoComplete="name" normalizar={nombre} />
            </div>
            <CampoSelect name={P + "tipo_documento"} label="Tipo de documento del solicitante" options={opciones(TIPOS_DOCUMENTO_SOLICITANTE)} />
            <CampoTexto name={P + "numero_documento"} label="Número de documento" readOnly={documentoFijo} hint={documentoFijo ? "Es el documento con el que inició la postulación." : "Si lo corrige, la postulación se consulta con el número nuevo."} />
            <CampoMunicipio name={P + "lugar_expedicion"} label="Lugar de expedición" />
            <CampoFecha name={P + "fecha_expedicion"} label="Fecha de expedición" max={fechaBogota()} mensajeMax="La fecha de expedición no puede ser futura" />
            <CampoFecha name={P + "fecha_nacimiento"} label="Fecha de nacimiento" max={fechaBogota()} mensajeMax="La fecha de nacimiento debe ser anterior a hoy" />
            <CampoMunicipio name={P + "lugar_nacimiento"} label="Lugar de nacimiento" exterior />
            {nacimiento === "exterior" && <CampoTexto name={P + "lugar_nacimiento_otro"} label="País y ciudad de nacimiento" normalizar={nombre} />}
            <CampoSelect name={P + "genero"} label="Género" options={opciones(GENEROS_SOLICITANTE)} />
            {genero === "otro" && <CampoTexto name={P + "genero_otro"} label="¿Cuál género?" />}
          </>
        )}
      </Grupo>

      <Grupo titulo="Contacto" descripcion="Para avisarle cómo va su postulación.">
        <CampoTelefono name={P + "telefono"} label="Teléfono o celular" etiquetaPais="Código de país del teléfono" regionInicial="CO" />
        <CampoTexto name={P + "correo"} label="Correo electrónico" type="email" autoComplete="email" inputMode="email" />
        <div className="sm:col-span-2">
          <CampoSiNo name={P + "notificacion_electronica"} legend="¿Autoriza recibir notificaciones por medios electrónicos?" />
        </div>
      </Grupo>

      <Grupo titulo="Domicilio actual" columnas={false} descripcion="Escriba la dirección como la conoce. La convertimos al formato catastral y con ella ubicamos la comuna, el barrio y el estrato.">
        <PasoInmueble prefijo={P} etiquetaDireccion="Dirección de domicilio actual" ubicar={ubicar} />
        <div className="grid gap-4 sm:grid-cols-2">
          <CampoTexto name={P + "anios_residencia"} label="Tiempo de residencia en Cali (años)" inputMode="numeric" />
        </div>
      </Grupo>

      <Grupo titulo="Trabajo e ingresos" descripcion="Lo que usted gana al mes. Los ingresos del resto del hogar se piden en el siguiente paso.">
        <CampoSelect name={P + "ocupacion"} label="Ocupación" options={opciones(OCUPACIONES_SOLICITANTE)} />
        <CampoMoneda name={P + "ingreso_mensual"} label="Ingreso mensual del solicitante" />
        {ocupacion === "empleado" && (
          <>
            <CampoTexto name={P + "empresa"} label="Empresa donde labora" />
            <CampoTelefono name={P + "telefono_empresa"} label="Teléfono de la empresa (opcional)" etiquetaPais="Código de país del teléfono de la empresa" regionInicial="CO" />
          </>
        )}
      </Grupo>

      <Grupo titulo="Afiliaciones y condiciones" descripcion="Caja de compensación, Sisbén y condiciones que pueden dar prioridad a su hogar.">
        <CampoSiNo name={P + "caja_compensacion"} legend="¿Está afiliado a una caja de compensación?" />
        {caja === "si" ? <CampoTexto name={P + "caja_cual"} label="¿Cuál caja de compensación?" /> : <span />}
        <CampoSiNo name={P + "sisben"} legend="¿Está afiliado al Sisbén?" />
        {sisben === "si" ? (
          <div className="grid grid-cols-2 gap-3">
            <CampoSelect name={P + "sisben_grupo"} label="Grupo Sisbén IV" options={opciones(GRUPOS_SISBEN)} />
            <CampoSelect name={P + "sisben_subgrupo"} label="Subgrupo Sisbén IV" options={SUBGRUPOS} />
          </div>
        ) : <span />}
        <div className="sm:col-span-2">
          <CampoCondiciones name={P + "condiciones_especiales"} nombreOtra={P + "condicion_otra"} label="Condición especial del solicitante" options={opciones(CONDICIONES_ESPECIALES)} hint="Marque todas las que apliquen. Si marca alguna, es posible que le pidamos un documento que la soporte." />
        </div>
      </Grupo>
      </>
      )}
    </div>
  );
}
