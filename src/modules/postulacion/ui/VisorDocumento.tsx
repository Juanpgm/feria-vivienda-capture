"use client";

// Modal viewer of one document of a postulación (PDF or image, from its short-lived link) with, for admins, the
// "Validar" / "Rechazar" decision. Each decision asks for confirmation in a small message box; a rejection also asks
// for its justification (at least 100 characters), which is stored with the user who rejected.
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/shared/ui/Button";
import { TextArea } from "@/shared/ui/Field";
import { IconoCerrar } from "@/shared/ui/Iconos";
import { MOTIVO_RECHAZO_MAX, MOTIVO_RECHAZO_MIN } from "../domain/documento";

export type RevisionVista = { estado: "validado" | "rechazado"; motivo: string | null; por: string; en: string };
type Decision = "validado" | "rechazado";

type Props = {
  nombre: string;
  /** What the document is for, e.g. the requirement it meets. */
  titulo: string;
  url: string;
  mime: string;
  revision: RevisionVista | null;
  /** Only admins and superadmins review. */
  puedeRevisar: boolean;
  /** Sends the decision; throws an Error with the message to show when it fails. */
  onRevisar: (decision: Decision, motivo: string) => Promise<void>;
  onCerrar: () => void;
};

export function VisorDocumento({ nombre, titulo, url, mime, revision, puedeRevisar, onRevisar, onCerrar }: Props) {
  const visor = useRef<HTMLDialogElement>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const idTitulo = useId();
  useEffect(() => {
    const d = visor.current;
    if (d && !d.open) d.showModal();
  }, []);

  return (
    <>
      <dialog
        ref={visor}
        aria-labelledby={idTitulo}
        onClose={onCerrar}
        onClick={(e) => e.target === e.currentTarget && visor.current?.close()} // click on the backdrop
        className="m-auto flex h-[min(92vh,56rem)] w-[min(64rem,calc(100%-1.5rem))] flex-col overflow-hidden rounded-xl border border-border bg-bg p-0 text-text backdrop:bg-black/60 open:flex"
      >
        <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-3">
          <div className="min-w-0">
            <h2 id={idTitulo} className="text-lg font-bold leading-snug text-primary-strong">{titulo}</h2>
            <p className="break-all text-sm text-muted">{nombre}</p>
          </div>
          <button type="button" onClick={() => visor.current?.close()} aria-label="Cerrar" className="grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface hover:text-text">
            <IconoCerrar className="size-5" />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 place-items-center bg-surface">
          {mime.startsWith("image/") ? (
            // eslint-disable-next-line @next/next/no-img-element -- presigned S3 link, short-lived: nothing to optimise
            <img src={url} alt={titulo} className="max-h-full max-w-full object-contain" />
          ) : (
            <iframe src={url} title={titulo} className="size-full border-0 bg-white" />
          )}
        </div>

        <footer className="flex flex-col gap-3 border-t border-border px-5 py-3">
          {revision && (
            <p role="status" className={`rounded-lg p-3 text-sm ${revision.estado === "validado" ? "bg-success/15 text-success" : "bg-danger/15 text-danger"}`}>
              <strong>{revision.estado === "validado" ? "Documento validado" : "Documento rechazado"}</strong> por {revision.por} el {revision.en.slice(0, 10)}.
              {revision.motivo && <span className="mt-1 block whitespace-pre-line text-text">{revision.motivo}</span>}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {puedeRevisar && (
              <>
                <Button variant="danger" onClick={() => setDecision("rechazado")}>Rechazar</Button>
                <Button onClick={() => setDecision("validado")}>Validar</Button>
              </>
            )}
            <Button variant="secondary" onClick={() => visor.current?.close()}>Cerrar</Button>
          </div>
        </footer>
      </dialog>

      {decision && <CuadroDecision decision={decision} titulo={titulo} onRevisar={onRevisar} onCerrar={() => setDecision(null)} />}
    </>
  );
}

/** The message box: confirms the decision; for a rejection it also asks for the justification. */
function CuadroDecision({ decision, titulo, onRevisar, onCerrar }: { decision: Decision; titulo: string; onRevisar: Props["onRevisar"]; onCerrar: () => void }) {
  const caja = useRef<HTMLDialogElement>(null);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const id = useId();
  const rechaza = decision === "rechazado";
  const largo = motivo.trim().length;
  useEffect(() => {
    const d = caja.current;
    if (d && !d.open) d.showModal();
  }, []);

  async function enviar() {
    setEnviando(true);
    setError("");
    try {
      await onRevisar(decision, motivo.trim());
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
      aria-labelledby={`${id}-t`}
      onClose={onCerrar}
      onClick={(e) => e.target === e.currentTarget && !enviando && caja.current?.close()}
      className="m-auto w-[min(32rem,calc(100%-2rem))] rounded-xl border border-border bg-bg p-6 text-text backdrop:bg-black/50"
    >
      <h2 id={`${id}-t`} className={`text-xl font-bold ${rechaza ? "text-danger" : "text-primary-strong"}`}>{rechaza ? "Rechazar el documento" : "Validar el documento"}</h2>
      <p className="mt-2">
        {rechaza ? "Va a rechazar" : "Confirma que revisó y valida"} <strong>{titulo}</strong>. Queda constancia a su nombre.
      </p>
      {rechaza && (
        <div className="mt-4 flex flex-col gap-1">
          <label htmlFor={`${id}-m`} className="text-sm font-semibold">Justificación del rechazo</label>
          <TextArea id={`${id}-m`} rows={5} maxLength={MOTIVO_RECHAZO_MAX} value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-describedby={`${id}-c`} placeholder="Explique qué está mal en el documento y qué debe corregir el postulante." />
          <p id={`${id}-c`} className={`text-sm ${largo >= MOTIVO_RECHAZO_MIN ? "text-success" : "text-muted"}`}>
            {largo} / {MOTIVO_RECHAZO_MIN} caracteres como mínimo
          </p>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm font-medium text-danger">{error}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <Button variant="secondary" disabled={enviando} onClick={() => caja.current?.close()}>Cancelar</Button>
        <Button variant={rechaza ? "danger" : "primary"} disabled={enviando || (rechaza && largo < MOTIVO_RECHAZO_MIN)} onClick={() => void enviar()}>
          {enviando ? "Guardando…" : rechaza ? "Rechazar documento" : "Validar documento"}
        </Button>
      </div>
    </dialog>
  );
}
