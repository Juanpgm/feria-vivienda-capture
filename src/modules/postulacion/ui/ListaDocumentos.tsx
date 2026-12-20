"use client";

// Checklist of the documents a postulación must attach (Resolución 386), grouped by person, with the upload.
// A requirement is met by any of its options: when it has several, the person says which document they are sending.
// Staff use it with their session (they also see, open and withdraw files); the citizen uses it right after applying,
// with the permission of that one postulación (`carga`), and only sees the state of each requirement.
import { useCallback, useEffect, useState } from "react";
import { fechaBogota, fechaHoraBogota } from "@/shared/tiempo";
import { Button } from "@/shared/ui/Button";
import { controlClass } from "@/shared/ui/Field";
import { EXTENSIONES, MAX_BYTES } from "../domain/documento";
import type { EstadoRequisito, ItemChequeo } from "../domain/requisitos";

type Documento = { id_documento: string; tipo: string; nombre: string; expedido_en: string | null; recibido_en: string; fuera_de_termino: boolean };
type Chequeo = { convocatoria: { nombre: string; apertura: string; cierre: string; exigir_documentos?: boolean } | null; requisitos: ItemChequeo[]; documentos?: Documento[]; editable: boolean };

const ESTADOS: Record<EstadoRequisito, { texto: string; clase: string }> = {
  adjunto: { texto: "Adjunto", clase: "bg-success text-bg" },
  pendiente: { texto: "Pendiente", clase: "bg-warning-bg text-warning-text" },
  sin_fecha: { texto: "Falta la fecha de expedición", clase: "bg-warning-bg text-warning-text" },
  vencido: { texto: "Fecha vencida", clase: "bg-danger text-bg" },
};
/** Heading of a group: the household, the applicant, or a member (their name is already in each requirement). */
const titulo = (persona: string, suyos: ItemChequeo[]) => (persona === "hogar" ? "Hogar" : `${suyos.some((q) => q.codigo.endsWith("_titular")) ? "Titular" : "Integrante"} · ${persona}`);
const TIPOS_ACEPTADOS = Object.keys(EXTENSIONES).join(",");

export function ListaDocumentos({ id, carga }: { id: string; carga?: string }) {
  const [datos, setDatos] = useState<Chequeo | null>(null);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState("");
  const [fechas, setFechas] = useState<Record<string, string>>({});
  const [elegidas, setElegidas] = useState<Record<string, string>>({});
  const [avisos, setAvisos] = useState<Record<string, string>>({});

  const pedir = useCallback(
    async (ruta: string, init: RequestInit = {}) => {
      const res = await fetch(`/api/postulaciones/${id}/${ruta}`, { ...init, headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...(carga ? { "x-carga-postulacion": carga } : {}) } }).catch(() => null);
      const j = (await res?.json().catch(() => ({}))) ?? {};
      if (!res?.ok) throw new Error(j.error ?? "No hay conexión. Intente de nuevo.");
      return j;
    },
    [id, carga],
  );
  const cargar = useCallback(() => pedir("requisitos").then(setDatos, (e: Error) => setError(e.message)), [pedir]);
  useEffect(() => void cargar(), [cargar]);

  // Without a convocatoria there is no opening or closing: no deadlines, so no issue date to ask for.
  const conPlazos = !!datos?.convocatoria;
  const opcionDe = (q: ItemChequeo) => q.opciones.find((o) => o.tipo === elegidas[q.codigo]) ?? q.opciones[0];

  async function subir(q: ItemChequeo, archivo: File) {
    const k = q.codigo;
    const opcion = opcionDe(q);
    const avisar = (m: string) => setAvisos((a) => ({ ...a, [k]: m }));
    if (!(archivo.type in EXTENSIONES)) return avisar("Solo se aceptan archivos PDF, JPG o PNG.");
    if (archivo.size > MAX_BYTES) return avisar("El archivo supera el máximo de 10 MB.");
    if (conPlazos && opcion.max_dias !== undefined && !fechas[k]) return avisar("Escriba primero la fecha de expedición del documento.");
    setOcupado(k);
    avisar("");
    try {
      const p = await pedir("documentos", { method: "POST", body: JSON.stringify({ tipo: opcion.tipo, nombre: archivo.name.slice(0, 255), mime: archivo.type, bytes: archivo.size, expedido_en: fechas[k] ?? "" }) });
      // Create-only upload: 412 means an earlier attempt already stored this file.
      const r = await fetch(p.url, { method: "PUT", headers: p.headers, body: archivo }).catch(() => null);
      if (!r?.ok && r?.status !== 412) throw new Error("No se pudo enviar el archivo. Revise la conexión e intente de nuevo.");
      await pedir(`documentos/${p.id_documento}/confirmar`, { method: "POST", body: "{}" });
      await cargar();
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setOcupado("");
    }
  }

  async function ver(d: Documento) {
    const ventana = window.open("", "_blank"); // opened before the await, or the browser blocks it as a pop-up
    try {
      const { url } = await pedir(`documentos/${d.id_documento}`);
      if (ventana) ventana.location.href = url;
    } catch (e) {
      ventana?.close();
      setError((e as Error).message);
    }
  }

  async function retirar(d: Documento) {
    setOcupado(d.id_documento);
    try {
      await pedir(`documentos/${d.id_documento}`, { method: "DELETE" });
      await cargar();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado("");
    }
  }

  if (error && !datos) return <p role="alert" className="font-medium text-danger">{error}</p>;
  if (!datos) return <p className="text-muted">Cargando documentos…</p>;
  if (!datos.requisitos.length) return carga ? null : <p className="text-muted">Esta postulación no tiene documentos exigidos: no hay una convocatoria activa con lista de documentos para su modalidad.</p>;

  const personas = [...new Set(datos.requisitos.map((q) => q.persona))];
  const pendientes = datos.requisitos.filter((q) => q.obligatorio && q.estado !== "adjunto").length;
  const hoy = fechaBogota();
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        {datos.convocatoria && <>Convocatoria {datos.convocatoria.nombre}, cierra el {datos.convocatoria.cierre}. </>}
        Archivos PDF, JPG o PNG de máximo 10 MB.
        {!datos.convocatoria?.exigir_documentos && <> Adjuntarlos es opcional: lo que falte se puede entregar en el punto de atención.</>}
      </p>
      <p role="status" className={`font-semibold ${pendientes ? "text-warning-text" : "text-success"}`}>
        {pendientes ? `Faltan ${pendientes} documento(s) obligatorios.` : "Todos los documentos obligatorios están adjuntos."}
        {!!pendientes && !datos.convocatoria?.exigir_documentos && <span className="font-normal text-muted"> Por ahora no impiden validar la postulación.</span>}
      </p>
      {error && <p role="alert" className="font-medium text-danger">{error}</p>}
      {personas.map((persona) => {
        const suyos = datos.requisitos.filter((q) => q.persona === persona);
        return (
          <section key={persona} aria-label={titulo(persona, suyos)} className="rounded-lg border border-border">
            <h3 className="border-b border-border bg-surface px-4 py-2 font-bold">{titulo(persona, suyos)}</h3>
            <ul className="divide-y divide-border">
              {suyos.map((q) => {
                const k = q.codigo;
                const opcion = opcionDe(q);
                const docs = (datos.documentos ?? []).filter((d) => q.opciones.some((o) => o.tipo === d.tipo));
                return (
                  <li key={k} className="flex flex-col gap-2 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        {q.etiqueta} {!q.obligatorio && <span className="font-normal text-muted">(opcional)</span>}
                      </span>
                      <span className={`rounded-full px-3 py-0.5 text-sm font-bold ${ESTADOS[q.estado].clase}`}>{ESTADOS[q.estado].texto}</span>
                    </div>
                    {docs.map((d) => (
                      <div key={d.id_documento} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                        <span className="break-all">{d.nombre}</span>
                        {q.opciones.length > 1 && <span className="text-muted">{q.opciones.find((o) => o.tipo === d.tipo)?.etiqueta}</span>}
                        <span className="text-muted">Recibido {fechaHoraBogota(d.recibido_en)}{d.expedido_en ? ` · Expedido ${d.expedido_en}` : ""}</span>
                        {d.fuera_de_termino && <span className="font-semibold text-warning-text">Fuera de término</span>}
                        <button type="button" onClick={() => void ver(d)} className="min-h-11 font-semibold text-primary underline underline-offset-2">Ver</button>
                        {datos.editable && (
                          <button type="button" disabled={ocupado === d.id_documento} onClick={() => void retirar(d)} className="min-h-11 font-semibold text-danger underline underline-offset-2 disabled:opacity-50">Retirar</button>
                        )}
                      </div>
                    ))}
                    {datos.editable && (
                      <div className="flex flex-wrap items-end gap-3">
                        {q.opciones.length > 1 && (
                          <label className="flex min-w-0 flex-col gap-1 text-sm font-semibold">
                            Documento que adjunta
                            <select value={opcion.tipo} onChange={(e) => setElegidas((a) => ({ ...a, [k]: e.target.value }))} className={`${controlClass} max-w-full`}>
                              {q.opciones.map((o) => (
                                <option key={o.tipo} value={o.tipo}>{o.etiqueta}</option>
                              ))}
                            </select>
                          </label>
                        )}
                        {conPlazos && opcion.max_dias !== undefined && (
                          <label className="flex flex-col gap-1 text-sm font-semibold">
                            Fecha de expedición
                            <input type="date" max={hoy} value={fechas[k] ?? ""} onChange={(e) => setFechas((f) => ({ ...f, [k]: e.target.value }))} className={`${controlClass} sm:w-48`} />
                            <span className="font-normal text-muted">Máximo {opcion.max_dias} días antes de {opcion.referencia === "apertura" ? "la apertura de la convocatoria" : "la postulación"}.</span>
                          </label>
                        )}
                        <label className="flex flex-col gap-1 text-sm font-semibold">
                          {q.estado === "pendiente" ? "Adjuntar archivo" : "Adjuntar otro archivo"}
                          <input
                            type="file"
                            accept={TIPOS_ACEPTADOS}
                            disabled={!!ocupado}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = "";
                              if (f) void subir(q, f);
                            }}
                            className="min-h-11 max-w-full text-sm font-normal file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-border file:bg-bg file:px-4 file:font-semibold"
                          />
                        </label>
                        {ocupado === k && <span role="status" className="text-sm text-muted">Enviando…</span>}
                      </div>
                    )}
                    {avisos[k] && <p role="alert" className="text-sm font-medium text-danger">{avisos[k]}</p>}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {carga && <Button variant="secondary" onClick={() => void cargar()} className="self-start">Actualizar lista</Button>}
    </div>
  );
}
