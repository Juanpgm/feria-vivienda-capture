"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useFieldArray, useFormContext, useWatch, type FieldValues } from "react-hook-form";
import { calcularEdad } from "@/modules/composicion/domain/derivaciones";
import { derivarIngreso, formatoCop, RANGOS_SMLMV } from "@/modules/cierre-financiero/domain/smlmv";
import { CampoFecha } from "@/modules/registro/ui/CampoFecha";
import { CampoTexto, useError } from "@/modules/registro/ui/campos";
import { normalizarDocumento, normalizarNombre, parsearIngresoCop } from "@/shared/normalizacion/texto";
import { fechaBogota } from "@/shared/tiempo";
import { Button } from "@/shared/ui/Button";
import {
  CONDICIONES_ESPECIALES, ESTADO_CIVIL_CONYUGE, ESTADOS_CIVILES, IDENTIDADES_GENERO, MAX_INTEGRANTES, OCUPACIONES_INTEGRANTE, PARENTESCOS, TIPOS_DOCUMENTO_INTEGRANTE, opciones, tipoDocumentoPorEdad,
} from "../domain/catalogos";
import { INTEGRANTE_VACIO } from "../domain/formulario";
import { CampoCondiciones, CampoMoneda, CampoSelect } from "./campos";

const pesos = (v: unknown) => (typeof v === "string" ? (parsearIngresoCop(v) ?? 0) : 0);
type Fila = Record<string, unknown>;
/** The member being edited in the dialog: `antes` is what to restore if the dialog is cancelled on an existing row. */
type Abierto = { i: number; nuevo: boolean; antes?: Fila };

/**
 * Step 2: section 2 of the format. The members are a compact table (name, kinship and document, income); adding or
 * editing one opens a dialog with all the fields of the format. The applicant is not repeated here.
 */
export function PasoHogar() {
  const { control, setValue, getValues, trigger, clearErrors, formState } = useFormContext<FieldValues>();
  const error = useError();
  const { fields, append, remove } = useFieldArray({ control, name: "hogar.integrantes" });
  const integrantes = (useWatch({ name: "hogar.integrantes" }) as Fila[] | undefined) ?? [];
  const ingresoSolicitante = useWatch({ name: "solicitante.ingreso_mensual" });
  const nombreSolicitante = String(useWatch({ name: "solicitante.nombre_completo" }) ?? "").trim();
  const documentoSolicitante = [String(useWatch({ name: "solicitante.tipo_documento" }) ?? "").toUpperCase(), String(useWatch({ name: "solicitante.numero_documento" }) ?? "")].filter(Boolean).join(" ");
  const total = pesos(ingresoSolicitante) + integrantes.reduce((s, m) => s + pesos(m.ingresos), 0);
  const rango = RANGOS_SMLMV.find((r) => r.codigo === derivarIngreso(total).rango_ingresos_smlmv);
  const [abierto, setAbierto] = useState<Abierto | null>(null);
  const conErrores = integrantes.map((_, i) => !!(formState.errors.hogar as { integrantes?: unknown[] } | undefined)?.integrantes?.[i]);

  // A spouse or partner is married or in a marital union: fill it in (the field is then fixed).
  const conyuges = integrantes.map((m, i) => (m.parentesco === "conyuge" && m.estado_civil !== ESTADO_CIVIL_CONYUGE ? i : -1)).filter((i) => i >= 0).join(",");
  useEffect(() => {
    for (const i of conyuges ? conyuges.split(",") : []) setValue(`hogar.integrantes.${i}.estado_civil`, ESTADO_CIVIL_CONYUGE, { shouldDirty: true });
  }, [conyuges, setValue]);

  function agregar() {
    const i = fields.length;
    append({ ...INTEGRANTE_VACIO }, { shouldFocus: false });
    setAbierto({ i, nuevo: true });
  }
  function editar(i: number) {
    setAbierto({ i, nuevo: false, antes: structuredClone(getValues(`hogar.integrantes.${i}`)) });
  }
  /** Closing without saving: a new row never existed, an existing one goes back to how it was. */
  function descartar({ i, nuevo, antes }: Abierto) {
    if (nuevo) remove(i);
    else if (antes) setValue(`hogar.integrantes.${i}`, antes, { shouldDirty: true });
    clearErrors(`hogar.integrantes.${i}`);
  }
  async function guardar(otro: boolean) {
    if (!abierto || !(await trigger(`hogar.integrantes.${abierto.i}`))) return false;
    setAbierto(null);
    if (otro) requestAnimationFrame(agregar);
    return true;
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-muted">Agréguelos en este orden: cónyuge o compañero(a), hijos y otros familiares. Usted ya aparece primero, como jefe del hogar.</p>
      {error("hogar.integrantes") && <p role="alert" className="font-medium text-danger">{error("hogar.integrantes")}</p>}
      {conErrores.some(Boolean) && <p role="alert" className="font-medium text-danger">Complete los datos de los integrantes marcados.</p>}

      <div className="overflow-hidden rounded-xl border border-border bg-bg">
          <table className="w-full border-collapse text-left">
            <caption className="sr-only">Integrantes del grupo familiar</caption>
            <thead className="bg-surface text-sm text-muted">
              <tr>
                <th scope="col" className="p-3 font-semibold">Integrante</th>
                <th scope="col" className="hidden p-3 text-right font-semibold sm:table-cell">Ingresos al mes</th>
                <th scope="col" className="w-0 p-3"><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              <tr className="bg-surface/60 align-middle">
                <td className="min-w-0 p-3">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="truncate font-semibold text-primary-strong">{nombreSolicitante || "Postulante"}</span>
                    <Rol destacado>Postulante</Rol>
                  </span>
                  <span className="block truncate text-sm text-muted">{["Jefe del hogar", documentoSolicitante].filter(Boolean).join(" · ")}</span>
                  <span className="block text-sm tabular-nums sm:hidden">{pesos(ingresoSolicitante) ? formatoCop(pesos(ingresoSolicitante)) : "-"} al mes</span>
                </td>
                <td className="hidden whitespace-nowrap p-3 text-right tabular-nums sm:table-cell">{pesos(ingresoSolicitante) ? formatoCop(pesos(ingresoSolicitante)) : "-"}</td>
                <td className="p-3 text-sm text-muted sm:text-right">Se edita en «Usted»</td>
              </tr>
              {fields.map((f, i) => {
                const m = integrantes[i] ?? {};
                const nombre = String(m.nombres_apellidos ?? "").trim();
                const parentesco = PARENTESCOS[String(m.parentesco ?? "") as keyof typeof PARENTESCOS];
                const detalle = [String(m.tipo_documento ?? "").toUpperCase(), String(m.numero_documento ?? "")].filter(Boolean).join(" ");
                const ingresos = m.ingresos === "" || m.ingresos === undefined ? "-" : formatoCop(pesos(m.ingresos));
                return (
                  <tr key={f.id} className="border-t border-border align-middle">
                    <td className="min-w-0 p-3">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="truncate font-semibold text-primary-strong">{nombre || `Integrante ${i + 1}`}</span>
                        {parentesco && <Rol>{parentesco}</Rol>}
                      </span>
                      <span className="block truncate text-sm text-muted">{detalle || "Sin datos"}</span>
                      <span className="block text-sm tabular-nums sm:hidden">{ingresos} al mes</span>
                      {conErrores[i] && <span className="text-sm font-semibold text-danger">Faltan datos</span>}
                    </td>
                    <td className="hidden whitespace-nowrap p-3 text-right tabular-nums sm:table-cell">{ingresos}</td>
                    <td className="p-3">
                      <div className="flex flex-col items-stretch gap-1.5 sm:flex-row sm:justify-end sm:gap-2">
                        <Button variant="secondary" className="min-h-10 px-3 text-sm" data-integrante={i} onClick={() => editar(i)} aria-label={`Modificar integrante ${i + 1}`}>Editar</Button>
                        <Button variant="secondary" className="min-h-10 px-3 text-sm" onClick={() => remove(i)} aria-label={`Quitar integrante ${i + 1}`}>Quitar</Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
      </div>

      {fields.length < MAX_INTEGRANTES ? (
        <button
          type="button"
          onClick={agregar}
          className="flex min-h-14 items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border font-semibold text-primary hover:border-primary hover:bg-surface"
        >
          + Agregar integrante
        </button>
      ) : (
        <p className="text-sm text-muted">El formato admite hasta {MAX_INTEGRANTES} integrantes.</p>
      )}

      <div role="status" className="rounded-lg border border-border bg-surface p-4">
        <p className="text-sm font-semibold text-muted">Total ingresos del grupo familiar (incluye al solicitante)</p>
        <p className="text-2xl font-bold tabular-nums text-primary-strong">{formatoCop(total)}</p>
        <p className="text-sm text-muted">
          {fields.length + 1} {fields.length ? "personas" : "persona"}, {rango?.etiqueta}
        </p>
      </div>

      {abierto && (
        <DialogoIntegrante
          key={`${abierto.i}-${abierto.nuevo}`}
          abierto={abierto}
          puedeOtro={fields.length < MAX_INTEGRANTES}
          alGuardar={guardar}
          alDescartar={() => {
            descartar(abierto);
            setAbierto(null);
          }}
          alQuitar={() => {
            remove(abierto.i);
            clearErrors("hogar.integrantes");
            setAbierto(null);
          }}
        />
      )}
    </div>
  );
}

/** Role of a person of the household, as a badge: the applicant stands out (filled), the rest show their kinship. */
function Rol({ children, destacado = false }: { children: React.ReactNode; destacado?: boolean }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${destacado ? "bg-primary text-on-primary" : "border border-border bg-surface text-muted"}`}>
      {children}
    </span>
  );
}

/** All the fields of one member, as compact as the format allows. Saving checks only this member. */
function DialogoIntegrante({ abierto, puedeOtro, alGuardar, alDescartar, alQuitar }: {
  abierto: Abierto; puedeOtro: boolean; alGuardar: (otro: boolean) => Promise<boolean>; alDescartar: () => void; alQuitar: () => void;
}) {
  const { getValues, setValue } = useFormContext<FieldValues>();
  const dialogo = useRef<HTMLDialogElement>(null);
  const tituloId = useId();
  const cerrando = useRef(false);
  const P = `hogar.integrantes.${abierto.i}.`;
  const parentesco = useWatch({ name: P + "parentesco" });
  const nacimiento = useWatch({ name: P + "fecha_nacimiento" }) as string | undefined;
  const edad = nacimiento && /^\d{4}-\d{2}-\d{2}$/.test(nacimiento) && nacimiento <= fechaBogota() ? calcularEdad(nacimiento, fechaBogota()) : null;
  const sugerido = useRef("");

  useEffect(() => dialogo.current?.showModal(), []);

  // Suggestions that save a tap. The document type follows the age (R.C. under 7, T.I. under 18, C.C. from 18) while the
  // person has not picked another one; a minor is single when nothing is chosen.
  useEffect(() => {
    if (edad === null) return;
    const actual = String(getValues(P + "tipo_documento") ?? "");
    const tipo = tipoDocumentoPorEdad(edad);
    if (!actual || actual === sugerido.current) {
      setValue(P + "tipo_documento", tipo, { shouldDirty: true });
      sugerido.current = tipo;
    }
    if (edad < 18 && !getValues(P + "estado_civil")) setValue(P + "estado_civil", "soltero");
  }, [edad, P, getValues, setValue]);

  async function guardar(otro: boolean) {
    if (cerrando.current) return;
    cerrando.current = true;
    if (await alGuardar(otro)) return;
    cerrando.current = false;
    requestAnimationFrame(() => dialogo.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  }

  return (
    <dialog
      ref={dialogo}
      aria-labelledby={tituloId}
      // Escape or the backdrop: nothing was saved.
      onClose={() => {
        if (!cerrando.current) alDescartar();
      }}
      className="m-0 h-dvh max-h-none w-full max-w-none flex-col bg-bg p-0 text-text backdrop:bg-black/50 open:flex sm:m-auto sm:h-auto sm:max-h-[calc(100dvh-3rem)] sm:w-[min(44rem,calc(100%-2rem))] sm:rounded-xl sm:border sm:border-border"
    >
      <header className="flex items-center justify-between gap-2 border-b border-border p-3">
        <h2 id={tituloId} className="text-lg font-bold text-primary-strong">
          {abierto.nuevo ? "Agregar" : "Editar"} integrante {abierto.i + 1}
        </h2>
        <Button variant="secondary" className="min-h-10 px-3" onClick={() => dialogo.current?.close()}>Cancelar</Button>
      </header>

      {/* Short labels so every one fits on a line and the two columns line up; the dialog title already says "integrante". */}
      <div className="grid min-h-0 flex-1 content-start gap-x-4 gap-y-5 overflow-y-auto p-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <CampoTexto name={P + "nombres_apellidos"} label="Nombre completo" autoComplete="off" normalizar={(v) => (v.trim() ? normalizarNombre(v) : null)} />
        </div>
        <CampoSelect name={P + "parentesco"} label="Parentesco" options={opciones(PARENTESCOS)} />
        <CampoFecha
          name={P + "fecha_nacimiento"}
          label="Fecha de nacimiento"
          ayuda="Día, mes y año de nacimiento de esta persona. Con ella se calcula la edad y se sugiere el tipo de documento."
          hint={edad === null ? undefined : `Edad: ${edad < 1 ? "menos de 1 año" : edad === 1 ? "1 año" : `${edad} años`}`}
          max={fechaBogota()}
          mensajeMax="La fecha de nacimiento no puede ser futura"
        />
        <CampoSelect
          name={P + "tipo_documento"}
          label="Tipo de documento"
          ayuda="Mayores de 18 años: C.C. o C.E. Menores: registro civil (R.C.), tarjeta de identidad (T.I.) o NUIP (M.E.). Se sugiere según la edad; puede cambiarlo."
          options={opciones(TIPOS_DOCUMENTO_INTEGRANTE)}
        />
        <CampoTexto
          name={P + "numero_documento"}
          label="Número de documento"
          ayuda="El número del documento de esta persona, sin puntos ni espacios. Para menores, el NUIP o el número de la tarjeta de identidad."
          inputMode="numeric"
          normalizar={(v) => normalizarDocumento(v) || null}
        />
        <CampoSelect
          name={P + "estado_civil"}
          label="Estado civil"
          options={opciones(ESTADOS_CIVILES)}
          disabled={parentesco === "conyuge"}
          hint={parentesco === "conyuge" ? "Para cónyuge o compañero(a) es casado(a) o unión marital de hecho." : undefined}
        />
        <CampoSelect name={P + "ocupacion"} label="Ocupación" ayuda="A qué se dedica principalmente esta persona: hogar, empleado, pensionado, estudiante, independiente o desempleado." options={opciones(OCUPACIONES_INTEGRANTE)} />
        <CampoSelect name={P + "identidad_genero"} label="Identidad de género" options={opciones(IDENTIDADES_GENERO)} />
        <CampoMoneda name={P + "ingresos"} label="Ingresos al mes" hint="Escriba 0 si no tiene" />
        <div className="sm:col-span-2">
          <CampoCondiciones name={P + "condiciones_especiales"} nombreOtra={P + "condicion_otra"} label="Condición especial" options={opciones(CONDICIONES_ESPECIALES)} hint="Marque todas las que apliquen. Si marca alguna, es posible que le pidamos un documento que la soporte." />
        </div>
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t border-border p-3">
        {!abierto.nuevo && (
          <Button
            variant="secondary"
            className="mr-auto min-h-11"
            onClick={() => {
              cerrando.current = true;
              dialogo.current?.close();
              alQuitar();
            }}
          >
            Quitar integrante
          </Button>
        )}
        {abierto.nuevo && puedeOtro && (
          <Button variant="secondary" className="min-h-11" onClick={() => void guardar(true)}>Guardar y agregar otro</Button>
        )}
        <Button className="ml-auto min-h-11" onClick={() => void guardar(false)}>Guardar</Button>
      </footer>
    </dialog>
  );
}
