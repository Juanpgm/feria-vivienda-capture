"use client";

// Checklist of the documents a postulación must attach (Resolución 386), grouped by person, with the upload.
// A requirement is met by any of its options: when it has several, the person says which document they are sending.
// Staff use it with their session (they also see, open and withdraw files); the citizen uses it right after applying,
// with the permission of that one postulación (`carga`), and only sees the state of each requirement.
import { useCallback, useEffect, useRef, useState } from "react";
import { fechaBogota } from "@/shared/tiempo";
import { Button } from "@/shared/ui/Button";
import { CuadroConfirmar } from "@/shared/ui/CuadroConfirmar";
import { IconoCerrar, IconoCheck } from "@/shared/ui/Iconos";
import { controlClass } from "@/shared/ui/Field";
import { EXTENSIONES, MAX_BYTES } from "../domain/documento";
import type { EstadoRequisito, ItemChequeo } from "../domain/requisitos";
import { VisorDocumento, type RevisionVista } from "./VisorDocumento";

type Documento = { id_documento: string; tipo: string; nombre: string; expedido_en: string | null; recibido_en: string; fuera_de_termino: boolean; revision?: RevisionVista | null };
type Chequeo = { exigir_documentos?: boolean; personas?: Record<string, string>; convocatoria: { nombre: string; apertura: string; cierre: string; exigir_documentos?: boolean } | null; requisitos: ItemChequeo[]; documentos?: Documento[]; editable: boolean; puede_revisar?: boolean };
type Confirmando = { accion: "eliminar" | "reemplazar"; d: Documento; q: ItemChequeo };
type Abierto = { id_documento: string; titulo: string; url: string; mime: string };

const ESTADOS: Record<EstadoRequisito, { texto: string }> = {
  adjunto: { texto: "Adjunto" },
  pendiente: { texto: "Pendiente" },
  sin_fecha: { texto: "Falta la fecha de expedición" },
  vencido: { texto: "Fecha vencida" },
};
/** Group heading: the person's name first, and below it, dimmer, their role and document number. The household has only its title. */
function encabezado(persona: string, suyos: ItemChequeo[], nombre?: string) {
  if (persona === "hogar") return { titulo: "Hogar", detalle: "" };
  const rol = suyos.some((q) => q.codigo.endsWith("_titular")) ? "Titular" : "Integrante";
  return nombre ? { titulo: nombre, detalle: `${rol} · ${persona}` } : { titulo: rol, detalle: persona };
}
const TIPOS_ACEPTADOS = Object.keys(EXTENSIONES).join(",");

/** `alCambiar` hears how many mandatory documents are still missing each time the list loads or changes. */
export function ListaDocumentos({ id, carga, alCambiar }: { id: string; carga?: string; alCambiar?: (pendientes: number) => void }) {
  const [datos, setDatos] = useState<Chequeo | null>(null);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState("");
  const [fechas, setFechas] = useState<Record<string, string>>({});
  const [elegidas, setElegidas] = useState<Record<string, string>>({});
  const [avisos, setAvisos] = useState<Record<string, string>>({});
  const [abierto, setAbierto] = useState<Abierto | null>(null);
  const [confirmando, setConfirmando] = useState<Confirmando | null>(null);
  // The file picker of a replacement: it opens once the warning is accepted, and remembers which document it replaces.
  const entradaReemplazo = useRef<HTMLInputElement>(null);
  const reemplazando = useRef<{ q: ItemChequeo; d: Documento } | null>(null);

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
  useEffect(() => {
    if (datos) alCambiar?.(datos.requisitos.filter((q) => q.obligatorio && q.estado !== "adjunto").length);
  }, [datos, alCambiar]);

  // Without a convocatoria there is no opening or closing: no deadlines, so no issue date to ask for.
  const conPlazos = !!datos?.convocatoria;
  const opcionDe = (q: ItemChequeo) => q.opciones.find((o) => o.tipo === elegidas[q.codigo]) ?? q.opciones[0];

  async function subir(q: ItemChequeo, archivo: File, reemplaza?: Documento) {
    const k = q.codigo;
    // A replacement keeps the kind of document it replaces.
    const opcion = (reemplaza && q.opciones.find((o) => o.tipo === reemplaza.tipo)) || opcionDe(q);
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
      // The old one goes only once the new one is received and checked: a failed upload never leaves the requirement empty.
      if (reemplaza) await pedir(`documentos/${reemplaza.id_documento}?motivo=reemplazo`, { method: "DELETE" });
      await cargar();
    } catch (e) {
      avisar((e as Error).message);
      await cargar(); // the new file may already be in even if a later step failed: show what the server really has
    } finally {
      setOcupado("");
    }
  }

  async function ver(d: Documento, titulo: string) {
    setError("");
    setOcupado(d.id_documento);
    try {
      const { url, mime } = await pedir(`documentos/${d.id_documento}`);
      setAbierto({ id_documento: d.id_documento, titulo, url, mime });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado("");
    }
  }

  async function revisar(d: Documento, decision: "validado" | "rechazado", motivo: string) {
    await pedir(`documentos/${d.id_documento}/revision`, { method: "POST", body: JSON.stringify({ decision, motivo }) });
    await cargar();
  }

  async function eliminar(d: Documento) {
    await pedir(`documentos/${d.id_documento}`, { method: "DELETE" });
    await cargar();
  }

  /** Replace: with a deadline the issue date is needed first, so it is asked before the warning, not after choosing the file. */
  function pedirReemplazo(q: ItemChequeo, d: Documento) {
    const opcion = q.opciones.find((o) => o.tipo === d.tipo) ?? opcionDe(q);
    if (conPlazos && opcion.max_dias !== undefined && !fechas[q.codigo]) return setAvisos((a) => ({ ...a, [q.codigo]: "Escriba primero la fecha de expedición del documento nuevo." }));
    setAvisos((a) => ({ ...a, [q.codigo]: "" }));
    setConfirmando({ accion: "reemplazar", d, q });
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
        {!datos.exigir_documentos && <> Adjuntarlos es opcional: lo que falte se puede entregar en el punto de atención.</>}
      </p>
      <p role="status" className={`font-semibold ${pendientes ? "text-warning-text" : "text-success"}`}>
        {pendientes ? `Faltan ${pendientes} documento(s) obligatorios.` : "Todos los documentos obligatorios están adjuntos."}
        {!!pendientes && !datos.exigir_documentos && <span className="font-normal text-muted"> Por ahora no impiden validar la postulación.</span>}
      </p>
      {error && <p role="alert" className="font-medium text-danger">{error}</p>}
      {personas.map((persona) => {
        const suyos = datos.requisitos.filter((q) => q.persona === persona);
        const { titulo, detalle } = encabezado(persona, suyos, datos.personas?.[persona]);
        return (
          <section key={persona} aria-label={detalle ? `${titulo}, ${detalle}` : titulo} className="flex flex-col gap-1.5">
            <div>
              <h3 className="font-semibold leading-tight">{titulo}</h3>
              {detalle && <p className="text-sm text-muted/80">{detalle}</p>}
            </div>
            <ul className="divide-y divide-border rounded-lg border border-border px-4">
              {suyos.map((q) => {
                const k = q.codigo;
                const opcion = opcionDe(q);
                const docs = (datos.documentos ?? []).filter((d) => q.opciones.some((o) => o.tipo === d.tipo));
                const pide = (q.opciones.length > 1 ? 1 : 0) + (conPlazos && opcion.max_dias !== undefined ? 1 : 0);
                return (
                  <li key={k} data-campo={`documentos.${k}`} tabIndex={-1} className="flex scroll-mt-24 flex-col gap-2 py-3 focus:outline-2 focus:outline-offset-2 focus:outline-primary">
                    <div className="flex items-start gap-3">
                      <IconoEstado estado={q.estado} />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium leading-snug">
                          {q.etiqueta} {!q.obligatorio && <span className="font-normal text-muted">(opcional)</span>}
                        </p>
                        {(q.estado === "sin_fecha" || q.estado === "vencido") && <p className="text-sm font-medium text-danger">{ESTADOS[q.estado].texto}</p>}
                        {docs.map((d) => (
                          <div key={d.id_documento} className="flex flex-wrap items-center gap-x-3 text-sm text-muted">
                            <span className="break-all">{d.nombre}</span>
                            {q.opciones.length > 1 && <span>{q.opciones.find((o) => o.tipo === d.tipo)?.etiqueta}</span>}
                            {d.expedido_en && <span>Expedido {d.expedido_en}</span>}
                            {d.revision && <span className={`font-semibold ${d.revision.estado === "validado" ? "text-success" : "text-danger"}`}>{d.revision.estado === "validado" ? "Validado" : "Rechazado"}</span>}
                            {d.fuera_de_termino && <span className="font-semibold text-warning-text">Fuera de término</span>}
                            <button type="button" onClick={() => void ver(d, q.etiqueta)} className="min-h-9 font-semibold text-primary underline underline-offset-2">Ver</button>
                            {datos.editable && (
                              <>
                                <button type="button" disabled={!!ocupado} onClick={() => pedirReemplazo(q, d)} className="min-h-9 font-semibold text-primary underline underline-offset-2 disabled:opacity-50">Reemplazar</button>
                                <button type="button" disabled={!!ocupado} onClick={() => setConfirmando({ accion: "eliminar", d, q })} className="min-h-9 font-semibold text-danger underline underline-offset-2 disabled:opacity-50">Eliminar</button>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                      {datos.editable && (
                        <label className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center rounded-lg px-3 text-sm font-semibold focus-within:ring-2 focus-within:ring-primary ${q.estado === "adjunto" ? "text-muted hover:text-text" : "border border-border hover:bg-surface"} ${ocupado ? "opacity-50" : ""}`}>
                          {ocupado === k ? "Enviando…" : q.estado === "adjunto" ? "Agregar otro" : "Adjuntar"}
                          <input
                            type="file"
                            accept={TIPOS_ACEPTADOS}
                            disabled={!!ocupado}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = "";
                              if (f) void subir(q, f);
                            }}
                            className="sr-only"
                          />
                        </label>
                      )}
                    </div>
                    {datos.editable && pide > 0 && (
                      <div className="flex flex-wrap items-end gap-3 pl-9">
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
                      </div>
                    )}
                    {avisos[k] && <p role="alert" className="pl-9 text-sm font-medium text-danger">{avisos[k]}</p>}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <input
        ref={entradaReemplazo}
        type="file"
        accept={TIPOS_ACEPTADOS}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          const r = reemplazando.current;
          if (f && r) void subir(r.q, f, r.d);
        }}
      />
      {confirmando?.accion === "eliminar" && (
        <CuadroConfirmar
          titulo="Eliminar el documento"
          peligro
          confirmar="Eliminar definitivamente"
          onConfirmar={() => eliminar(confirmando.d)}
          onCerrar={() => setConfirmando(null)}
        >
          <p>Se eliminará para siempre <strong className="break-all">{confirmando.d.nombre}</strong> de la postulación y del almacenamiento de archivos. No se puede deshacer.</p>
          <p className="text-sm text-muted">Queda constancia en el historial de quién lo eliminó y cuándo.</p>
        </CuadroConfirmar>
      )}
      {confirmando?.accion === "reemplazar" && (
        <CuadroConfirmar
          titulo="Reemplazar el documento"
          peligro
          confirmar="Elegir el archivo nuevo"
          onConfirmar={() => {
            reemplazando.current = { q: confirmando.q, d: confirmando.d };
            entradaReemplazo.current?.click();
          }}
          onCerrar={() => setConfirmando(null)}
        >
          <p>
            Va a elegir un archivo nuevo. Cuando se reciba y se compruebe, <strong className="break-all">{confirmando.d.nombre}</strong> se eliminará para siempre de la postulación y del almacenamiento de archivos. No se puede deshacer.
          </p>
          <p className="text-sm text-muted">Si el archivo nuevo falla, el actual se conserva. Queda constancia en el historial de quién lo reemplazó y cuándo.</p>
        </CuadroConfirmar>
      )}
      {abierto && (
        <VisorDocumento
          nombre={datos.documentos?.find((d) => d.id_documento === abierto.id_documento)?.nombre ?? ""}
          titulo={abierto.titulo}
          url={abierto.url}
          mime={abierto.mime}
          revision={datos.documentos?.find((d) => d.id_documento === abierto.id_documento)?.revision ?? null}
          puedeRevisar={datos.puede_revisar === true && datos.editable}
          onRevisar={(decision, motivo) => revisar(datos.documentos!.find((d) => d.id_documento === abierto.id_documento)!, decision, motivo)}
          onCerrar={() => setAbierto(null)}
        />
      )}
      {carga && <Button variant="secondary" onClick={() => void cargar()} className="self-start">Actualizar lista</Button>}
    </div>
  );
}

/** Green check when the requirement is met, red cross when it is not: the icon is named by the state, for screen readers. */
function IconoEstado({ estado }: { estado: EstadoRequisito }) {
  const ok = estado === "adjunto";
  return (
    <span role="img" aria-label={ESTADOS[estado].texto} className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full ${ok ? "bg-success/15 text-success" : "bg-danger/15 text-danger"}`}>
      {ok ? <IconoCheck className="size-3.5" /> : <IconoCerrar className="size-3.5" />}
    </span>
  );
}
