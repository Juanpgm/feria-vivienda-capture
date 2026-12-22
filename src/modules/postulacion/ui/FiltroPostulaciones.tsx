"use client";

import Form from "next/form";
import { useRef } from "react";
import { controlClass } from "@/shared/ui/Field";

/** Pause after the last key before searching: one request per pause, not one per letter. */
const PAUSA_MS = 350;

/** Search and state filter of the list. It submits itself while the person types; the button and Enter do it at once. */
export function FiltroPostulaciones({ q, estado }: { q: string; estado: string }) {
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  const enviar = (form: HTMLFormElement | null, ms: number) => {
    clearTimeout(espera.current);
    espera.current = setTimeout(() => form?.requestSubmit(), ms);
  };
  return (
    <Form action="/postulaciones" replace scroll={false} role="search" onSubmit={() => clearTimeout(espera.current)} className="flex flex-wrap items-end gap-3">
      <label className="flex w-full flex-col gap-1 text-sm font-semibold sm:w-auto">
        Buscar
        <input
          name="q"
          defaultValue={q}
          placeholder="Radicado, documento o nombre"
          autoComplete="off"
          enterKeyHint="search"
          onChange={(e) => enviar(e.currentTarget.form, PAUSA_MS)}
          // On a phone the keyboard covers the table: the search key closes it.
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          className={`${controlClass} w-full sm:w-72`}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Estado
        <select name="estado" defaultValue={estado} onChange={(e) => enviar(e.currentTarget.form, 0)} className={`${controlClass} w-44`}>
          <option value="">Todos</option>
          <option value="sin_validar">Sin validar</option>
          <option value="valido">Válido</option>
        </select>
      </label>
      <button className="min-h-11 rounded-lg border border-border px-4 font-semibold">Filtrar</button>
    </Form>
  );
}
