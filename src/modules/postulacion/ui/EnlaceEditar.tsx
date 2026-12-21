"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { post } from "@/modules/auth/ui/post";
import { CuadroConfirmar } from "@/shared/ui/CuadroConfirmar";

type Props = { id: string; validada: boolean; /** Missing field to open the edit on. */ campo?: string; className: string; etiqueta?: string; children: ReactNode };

/** Way into the edit. A validated postulación warns first: opening it to changes voids its validation. */
export function EnlaceEditar({ id, validada, campo, className, etiqueta, children }: Props) {
  const router = useRouter();
  const [avisando, setAvisando] = useState(false);
  const destino = `/postulaciones/${id}/editar${campo ? `?campo=${encodeURIComponent(campo)}` : ""}`;
  if (!validada) return <Link href={destino} className={className} aria-label={etiqueta}>{children}</Link>;
  return (
    <>
      <button type="button" onClick={() => setAvisando(true)} className={className} aria-label={etiqueta}>{children}</button>
      {avisando && (
        <CuadroConfirmar
          titulo="Modificar una postulación validada"
          peligro
          confirmar="Anular la validación y modificar"
          onConfirmar={async () => {
            const { error } = await post(`/api/postulaciones/${id}/reabrir`);
            if (error) throw new Error(error);
            router.push(destino);
            router.refresh();
          }}
          onCerrar={() => setAvisando(false)}
        >
          <p>Esta postulación ya fue validada. Para modificarla, su validación se anula y queda como «Sin validar»: al terminar hay que validarla de nuevo.</p>
          <p className="text-sm text-muted">Queda constancia en el historial de quién la abrió y cuándo.</p>
        </CuadroConfirmar>
      )}
    </>
  );
}
