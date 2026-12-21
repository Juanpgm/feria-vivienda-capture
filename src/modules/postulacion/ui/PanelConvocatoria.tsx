"use client";

import { useState } from "react";
import { Button } from "@/shared/ui/Button";
import { controlClass } from "@/shared/ui/Field";
import { PERFILES, usa386, type Convocatoria } from "../domain/requisitos";

const VACIA = { nombre: "", expedicion: "", apertura: "", cierre: "", perfil_documentos: "", exigir_documentos: false };
const ETIQUETAS_PERFIL: Record<string, string> = { vivienda_nueva_damnificados: "Vivienda nueva para damnificados" };

/** Admin: the active convocatoria. Its dates drive the deadlines of the documents; its profile, which documents are asked. */
export function PanelConvocatoria({ inicial }: { inicial: Convocatoria | null }) {
  const [v, setV] = useState({ ...VACIA, ...(inicial ? { ...inicial, expedicion: inicial.expedicion ?? "", perfil_documentos: inicial.perfil_documentos ?? "", exigir_documentos: inicial.exigir_documentos === true } : {}) });
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null);

  async function guardar(convocatoria: typeof v | null) {
    setOcupado(true);
    setMensaje(null);
    try {
      const res = await fetch("/api/postulaciones/convocatoria", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ convocatoria }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(Object.values((j.campos ?? {}) as Record<string, string[]>)[0]?.[0] ?? j.error ?? "No se pudo guardar. Intente de nuevo.");
      if (!convocatoria) setV(VACIA);
      setMensaje({ ok: true, texto: convocatoria ? "Convocatoria guardada." : "Convocatoria retirada: se exigen los documentos de siempre, sin fechas." });
    } catch (e) {
      setMensaje({ ok: false, texto: (e as Error).message });
    } finally {
      setOcupado(false);
    }
  }

  const campo = (k: "nombre" | "expedicion" | "apertura" | "cierre", etiqueta: string, tipo = "text") => (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {etiqueta}
      <input type={tipo} value={v[k]} onChange={(e) => setV((a) => ({ ...a, [k]: e.target.value }))} className={controlClass} />
    </label>
  );
  const conFechas = v.apertura && v.cierre;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void guardar(v);
      }}
    >
      {campo("nombre", "Nombre de la convocatoria")}
      <div className="grid gap-4 sm:grid-cols-3">
        {campo("expedicion", "Fecha de expedición (opcional)", "date")}
        {campo("apertura", "Fecha de apertura", "date")}
        {campo("cierre", "Fecha de cierre", "date")}
      </div>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Lista de documentos exigidos
        <select value={v.perfil_documentos} onChange={(e) => setV((a) => ({ ...a, perfil_documentos: e.target.value }))} className={controlClass}>
          <option value="">Ninguna (se exigen los documentos, sin fechas)</option>
          {Object.keys(PERFILES).map((p) => (
            <option key={p} value={p}>{ETIQUETAS_PERFIL[p] ?? p}</option>
          ))}
        </select>
      </label>
      <label className="flex min-h-11 items-start gap-3 text-sm font-semibold">
        <input type="checkbox" checked={v.exigir_documentos} onChange={(e) => setV((a) => ({ ...a, exigir_documentos: e.target.checked }))} className="mt-1 size-5" />
        <span>
          Exigir los documentos para validar
          <span className="block font-normal text-muted">Apagado: los documentos se reciben y se muestran, pero no impiden validar una postulación. Encendido: una postulación con un documento obligatorio pendiente no se puede validar.</span>
        </span>
      </label>
      {conFechas && !usa386({ ...v, expedicion: v.expedicion || null, perfil_documentos: v.perfil_documentos || null }) && (
        <p className="text-sm font-medium text-warning-text">Con estas fechas la convocatoria es anterior a la Resolución 386-2026 (28 de octubre de 2026): no se exigirán documentos.</p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={ocupado}>Guardar convocatoria</Button>
        {inicial && <Button variant="secondary" disabled={ocupado} onClick={() => void guardar(null)}>Retirar convocatoria</Button>}
      </div>
      {mensaje && <p role={mensaje.ok ? "status" : "alert"} className={`text-sm font-semibold ${mensaje.ok ? "text-success" : "text-danger"}`}>{mensaje.texto}</p>}
    </form>
  );
}
