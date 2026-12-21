"use client";

// Message box: a small modal that warns about what is going to happen and asks for confirmation before it does.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "./Button";

type Props = {
  titulo: string;
  children: ReactNode;
  /** Label of the confirm button. */
  confirmar: string;
  /** Red confirm button, for what cannot be undone. */
  peligro?: boolean;
  /** Runs on confirm; throws an Error with the message to show when it fails (the box stays open). */
  onConfirmar: () => Promise<void> | void;
  onCerrar: () => void;
};

export function CuadroConfirmar({ titulo, children, confirmar, peligro = false, onConfirmar, onCerrar }: Props) {
  const caja = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const id = useId();
  useEffect(() => {
    const d = caja.current;
    if (d && !d.open) d.showModal();
  }, []);

  async function aceptar() {
    setEnviando(true);
    setError("");
    try {
      await onConfirmar();
      caja.current?.close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <dialog
      ref={caja}
      aria-labelledby={id}
      onClose={onCerrar}
      onClick={(e) => e.target === e.currentTarget && !enviando && caja.current?.close()}
      className="m-auto w-[min(32rem,calc(100%-2rem))] rounded-xl border border-border bg-bg p-6 text-text backdrop:bg-black/50"
    >
      <h2 id={id} className={`text-xl font-bold ${peligro ? "text-danger" : "text-primary-strong"}`}>{titulo}</h2>
      <div className="mt-2 flex flex-col gap-2">{children}</div>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-danger">{error}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <Button variant="secondary" disabled={enviando} onClick={() => caja.current?.close()}>Cancelar</Button>
        <Button variant={peligro ? "danger" : "primary"} disabled={enviando} onClick={() => void aceptar()}>
          {enviando ? "Un momento…" : confirmar}
        </Button>
      </div>
    </dialog>
  );
}
