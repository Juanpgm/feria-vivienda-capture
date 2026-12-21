"use client";

// Small form-bound fields of the postulación, built on the shared Field/Select/SegmentedControl.
import { useEffect, useMemo, useState } from "react";
import { Controller, useFormContext, useWatch, type FieldValues } from "react-hook-form";
import { Combobox } from "@/shared/ui/Combobox";
import entidades from "../catalogo/entidades.json";
import type { TipoEntidad } from "../domain/catalogos";
import { formatoCop } from "@/modules/cierre-financiero/domain/smlmv";
import { CampoTexto, useError } from "@/modules/registro/ui/campos";
import { parsearIngresoCop } from "@/shared/normalizacion/texto";
import { Field } from "@/shared/ui/Field";
import { alternarSeleccion } from "@/shared/seleccionMultiple";
import { useAyuda } from "@/shared/ui/Ayuda";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { Select, type Option } from "@/shared/ui/Select";

export const SI_NO: Option[] = [
  { value: "si", label: "Sí" },
  { value: "no", label: "No" },
];

/** Money: shown and stored as plain digits (S5); the hint reads it back formatted so the person can check it. */
export function CampoMoneda({ name, label, hint, disabled }: { name: string; label: string; hint?: string; disabled?: boolean }) {
  const valor = useWatch({ name }) as string | undefined;
  const n = valor ? parsearIngresoCop(String(valor)) : null;
  return (
    <CampoTexto
      name={name}
      label={label}
      inputMode="numeric"
      autoComplete="off"
      placeholder="Ejemplo: 1500000"
      disabled={disabled}
      hint={n !== null ? `Valor: ${formatoCop(n)}` : (hint ?? "Solo números, sin puntos ni signo $")}
      normalizar={(v) => {
        const p = parsearIngresoCop(v);
        return p === null ? null : String(p);
      }}
    />
  );
}

export function CampoSelect({ name, label, options, hint, ayuda, disabled }: { name: string; label: string; options: Option[]; hint?: string; ayuda?: string; disabled?: boolean }) {
  const { register } = useFormContext<FieldValues>();
  const error = useError()(name);
  return (
    <Field label={label} hint={hint} ayuda={ayuda} error={error}>
      {(a11y) => <Select {...a11y} options={options} disabled={disabled} {...register(name)} />}
    </Field>
  );
}

export function CampoSiNo({ name, legend, options = SI_NO }: { name: string; legend: string; options?: Option[] }) {
  const { register } = useFormContext<FieldValues>();
  const error = useError()(name);
  return <SegmentedControl legend={legend} name={name} options={options} error={error} inputProps={register(name)} />;
}

type Municipio = { codigo: string; nombre: string; departamento: string };
const CALI = "76001";
let municipios: Promise<Municipio[]> | null = null;
/** The 1,122 municipios (DIVIPOLA) load once, on first use, outside the main bundle. */
function useMunicipios() {
  const [lista, setLista] = useState<Municipio[]>([]);
  useEffect(() => {
    (municipios ??= import("@/shared/catalogo/municipios.json").then((m) => m.default)).then(setLista);
  }, []);
  return lista;
}

/** Searchable municipio of Colombia; stores the DIVIPOLA code. `exterior` adds "Fuera de Colombia" (value "exterior"). */
export function CampoMunicipio({ name, label, exterior = false }: { name: string; label: string; exterior?: boolean }) {
  const { control } = useFormContext<FieldValues>();
  const error = useError()(name);
  const lista = useMunicipios();
  const opciones = useMemo(
    () => [
      ...(exterior ? [{ value: "exterior", label: "Fuera de Colombia", keywords: "exterior extranjero otro pais" }] : []),
      // Cali first and labelled as people say it, so "cali" does not land on California (Santander).
      ...lista
        .map((m) => (m.codigo === CALI ? { value: m.codigo, label: "Cali (Valle del Cauca)", keywords: m.nombre } : { value: m.codigo, label: `${m.nombre} (${m.departamento})`, keywords: `${m.nombre} ${m.departamento}` }))
        .sort((a, b) => Number(b.value === CALI) - Number(a.value === CALI)),
    ],
    [lista, exterior],
  );
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Field label={label} hint="Escriba el municipio y elíjalo de la lista" error={error}>
          {(a11y) => <Combobox {...a11y} name={field.name} options={opciones} value={field.value ?? ""} onChange={field.onChange} alDescartarTexto={field.onBlur} />}
        </Field>
      )}
    />
  );
}

const OTRA = "__otra";

/**
 * Entity of a source of resources: searchable list of the entities of Colombia of the kinds in `tipos` (Superfinanciera
 * and cajas de compensación), plus "Otra entidad" to type a name that is not listed. Stores the entity name.
 */
export function CampoEntidad({ name, label, tipos }: { name: string; label: string; tipos: readonly TipoEntidad[] }) {
  const { control, setValue } = useFormContext<FieldValues>();
  const error = useError()(name);
  const valor = (useWatch({ name }) as string | undefined) ?? "";
  const opciones = useMemo(() => entidades.filter((e) => (tipos as string[]).includes(e.tipo)).map((e) => ({ value: e.nombre, label: e.nombre, keywords: e.keywords })), [tipos]);
  // Free text when "Otra" was chosen or a saved name is not in the list.
  const [otra, setOtra] = useState(() => !!valor && !opciones.some((o) => o.value === valor));
  if (!tipos.length || otra)
    return (
      <div className="flex flex-col gap-1">
        <CampoTexto name={name} label={label} hint={tipos.length ? "Escriba el nombre de la entidad" : undefined} />
        {tipos.length > 0 && (
          <button type="button" onClick={() => { setOtra(false); setValue(name, "", { shouldDirty: true }); }} className="self-start text-sm font-semibold text-primary underline underline-offset-2">
            Elegir de la lista de entidades
          </button>
        )}
      </div>
    );
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Field label={label} hint="Escriba para buscar la entidad; si no está, elija «Otra entidad»" error={error}>
          {(a11y) => (
            <Combobox
              {...a11y}
              name={field.name}
              options={[...opciones, { value: OTRA, label: "Otra entidad (escribir el nombre)", keywords: "otra otro no esta" }]}
              value={field.value ?? ""}
              limite={200}
              onChange={(v) => {
                if (v !== OTRA) return field.onChange(v);
                setOtra(true);
                field.onChange("");
              }}
              alDescartarTexto={field.onBlur}
            />
          )}
        </Field>
      )}
    />
  );
}

/**
 * Special conditions as a list of checkboxes that is seen whole, with «Ninguna» first. Choosing «Ninguna» locks the rest
 * (uncheck it to choose others); choosing «Otro» asks which one, in `nombreOtra`. Every box is a large touch target.
 */
export function CampoCondiciones({ name, nombreOtra, label, options, hint }: { name: string; nombreOtra: string; label: string; options: Option[]; hint?: string }) {
  const { control } = useFormContext<FieldValues>();
  const error = useError()(name);
  const ayuda = useAyuda(label);
  const ninguna = options.find((o) => o.value === "ninguna");
  const demas = options.filter((o) => o.value !== "ninguna");
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => {
        const valor = (field.value as string[]) ?? [];
        const sinCondicion = valor.includes("ninguna");
        const caja = (o: Option, bloqueada: boolean) => (
          <label
            key={o.value}
            className={`flex min-h-12 items-center gap-3 rounded-lg border border-border px-3 py-2 has-checked:border-2 has-checked:border-primary has-checked:bg-surface ${bloqueada ? "cursor-not-allowed opacity-45" : "cursor-pointer hover:bg-surface"}`}
          >
            <input type="checkbox" className="check" data-campo={o === ninguna ? name : undefined} disabled={bloqueada} checked={valor.includes(o.value)} onChange={(e) => field.onChange(alternarSeleccion(valor, o.value, e.target.checked, "ninguna"))} onBlur={field.onBlur} />
            <span className="font-medium leading-snug">{o.label}</span>
          </label>
        );
        return (
          <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={hint ? `${name}-hint` : undefined}>
            <legend className="flex items-center gap-1 text-sm font-semibold">
              {label}
              {ayuda.boton}
            </legend>
            {ayuda.panel}
            {hint && <p id={`${name}-hint`} className="text-sm text-muted">{hint}</p>}
            {ninguna && caja(ninguna, false)}
            <div className="grid gap-2 sm:grid-cols-2">{demas.map((o) => caja(o, sinCondicion))}</div>
            {valor.includes("otro") && <CampoTexto name={nombreOtra} label="¿Cuál otra condición especial?" />}
            {error && <p role="alert" className="text-sm font-medium text-danger">{error}</p>}
          </fieldset>
        );
      }}
    />
  );
}

/** A block of questions: title, one line saying why it is asked, and the fields. Blocks are separated by a hairline. */
export function Grupo({ titulo, descripcion, children, columnas = true }: { titulo: string; descripcion?: string; children: React.ReactNode; columnas?: boolean }) {
  return (
    <section className="flex flex-col gap-5 border-t border-border pt-8 first:border-t-0 first:pt-0">
      <div>
        <h3 className="text-lg font-bold text-primary-strong">{titulo}</h3>
        {descripcion && <p className="mt-1 max-w-prose text-sm text-muted">{descripcion}</p>}
      </div>
      {columnas ? <div className="grid gap-5 sm:grid-cols-2">{children}</div> : children}
    </section>
  );
}
