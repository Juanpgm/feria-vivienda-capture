// Unified per-person view (S19): the postulación, what is missing, the ID photos, its validation and its history.
import { formatoCop } from "@/modules/cierre-financiero/domain/smlmv";
import { fechaHoraBogota } from "@/shared/tiempo";
import { IconoImpresora } from "@/shared/ui/Iconos";
import {
  CONDICIONES_ESPECIALES, ENTIDADES_ACREEDORAS, ESTADOS_CIVILES, ESTADOS_OBLIGACION, ESTADOS_POSTULACION, FUENTES_RECURSOS, GENEROS_SOLICITANTE,
  IDENTIDADES_GENERO, MODALIDADES, OCUPACIONES_INTEGRANTE, OCUPACIONES_SOLICITANTE, PARENTESCOS, TIPOS_DOCUMENTO_INTEGRANTE, TIPOS_DOCUMENTO_SOLICITANTE,
  type FuenteRecurso,
} from "../domain/catalogos";
import type { PostulacionVista } from "../server/postulaciones.repo";
import { BotonBorrar } from "./BotonBorrar";
import { BotonValidar } from "./BotonValidar";
import { EnlaceEditar } from "./EnlaceEditar";
import { ListaDocumentos } from "./ListaDocumentos";
import { PestanasDetalle } from "./PestanasDetalle";
import { QrPostulacion } from "./QrPostulacion";

type Fila = [string, unknown];
const EVENTOS: Record<string, { titulo: string; punto: string }> = {
  creacion: { titulo: "Postulación registrada", punto: "bg-primary" },
  edicion: { titulo: "Datos editados", punto: "bg-accent" },
  validacion: { titulo: "Postulación validada", punto: "bg-success" },
  reapertura: { titulo: "Validación anulada para modificar la postulación", punto: "bg-warning-text" },
  documento: { titulo: "Documento", punto: "bg-accent" },
};
const ACCIONES_DOCUMENTO: Record<string, string> = {
  subir: "Documento cargado",
  validar: "Documento validado",
  rechazar: "Documento rechazado",
  eliminar: "Documento eliminado",
  reemplazar: "Documento reemplazado",
  retirar: "Documento retirado",
};
const SIN = "Sin información";
const de = (o: Record<string, string>, v: unknown) => (typeof v === "string" && v in o ? o[v] : v);
const texto = (v: unknown): string =>
  v === null || v === undefined || v === "" ? SIN : typeof v === "boolean" ? (v ? "Sí" : "No") : Array.isArray(v) ? (v.length ? v.join(", ") : SIN) : String(v);
const dinero = (v: unknown) => (typeof v === "number" ? formatoCop(v) : SIN);

function Tabla({ titulo, filas, id }: { titulo: string; filas: Fila[]; id?: string }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="text-lg font-bold text-primary-strong">{titulo}</h3>
      <dl className="grid gap-x-6 gap-y-1 rounded-lg border border-border p-4 sm:grid-cols-[16rem_minmax(0,1fr)]">
        {filas.map(([k, v]) => {
          const t = texto(v);
          return (
            <div key={k} className="contents">
              <dt className="text-sm text-muted sm:py-1">{k}</dt>
              <dd className={`pb-2 sm:py-1 ${t === SIN ? "font-medium text-warning-text" : "font-medium"}`}>{t}</dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

export function EstadoBadge({ estado }: { estado: keyof typeof ESTADOS_POSTULACION }) {
  return (
    <span className={`inline-flex rounded-full px-3 py-1 text-sm font-bold ${estado === "valido" ? "bg-success text-bg" : "bg-warning-bg text-warning-text"}`}>
      {ESTADOS_POSTULACION[estado]}
    </span>
  );
}

export function DetallePostulacion({ p, esAdmin = false }: { p: PostulacionVista; esAdmin?: boolean }) {
  const s = p.solicitante;
  const po = p.postulacion;
  // «Otro» is shown with what the person wrote.
  const nombreCondiciones = (lista: string[], cual: unknown) => lista.map((c) => (c === "otro" && cual ? `Otro: ${String(cual)}` : (de(CONDICIONES_ESPECIALES, c) as string)));
  const condiciones = nombreCondiciones(s.condiciones_especiales as string[], s.condicion_otra);
  const foto = (tipo: string) => `/api/postulaciones/${p.id}/adjuntos/${tipo}`;
  // Missing data is completed in the form and listed here; missing documents are attached, and listed, in the documents tab.
  const validada = p.estado === "valido";
  const tieneFirma = p.adjuntos.includes("firma");
  const datosFaltantes = p.faltantes.filter((f) => !f.ruta.startsWith("documentos."));
  const documentosFaltantes = p.faltantes.filter((f) => f.ruta.startsWith("documentos."));

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-muted">Postulación</p>
          <h1 className="text-3xl font-bold tabular-nums text-primary-strong">
            {p.radicado}
            {p.prueba && <span className="ml-3 rounded bg-surface px-2 py-0.5 align-middle text-sm font-semibold text-muted">Prueba</span>}
          </h1>
          <p className="mt-1 text-lg font-semibold">{s.nombre_completo}</p>
          <p className="text-sm text-muted">
            {de(TIPOS_DOCUMENTO_SOLICITANTE, s.tipo_documento) as string} {s.numero_documento} · Registrada {p.creado_en ? fechaHoraBogota(p.creado_en) : ""} ·{" "}
            {p.origen === "publico" ? "Formulario público" : `Por ${p.creado_por_nombre ?? "funcionario"}`}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <EstadoBadge estado={p.estado} />
          {esAdmin && <BotonBorrar id={p.id} radicado={p.radicado} nombre={String(s.nombre_completo)} despues="listado" />}
          <EnlaceEditar id={p.id} validada={validada} className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 font-semibold text-on-primary">
            Editar postulación
          </EnlaceEditar>
        </div>
      </header>

      {/* Outside the tabs: the signature of the head of household is always in view. */}
      <section aria-labelledby="sec-firma" className="flex flex-col items-start gap-2">
        <h2 id="sec-firma" className="text-lg font-bold text-primary-strong">Firma del postulante (jefe del hogar)</h2>
        {tieneFirma ? (
          /* eslint-disable-next-line @next/next/no-img-element -- private, uncached image behind the session */
          <img src={foto("firma")} alt="Firma del solicitante" className="h-28 w-56 rounded-lg border border-border bg-white object-contain" />
        ) : (
          <p className="font-semibold text-warning-text">Esta postulación no tiene firma.</p>
        )}
        <EnlaceEditar id={p.id} validada={validada} campo="adjuntos.firma" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2">
          {tieneFirma ? "Cargar otra firma" : "Registrar la firma"}
        </EnlaceEditar>
      </section>

      <PestanasDetalle
        datos={
          <>
            <QrPostulacion id={p.id} radicado={p.radicado} />

              {datosFaltantes.length > 0 ? (
                <section aria-labelledby="faltantes" className="rounded-lg border-2 border-warning-text bg-warning-bg p-4 text-warning-text">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 id="faltantes" className="font-bold">Faltan {datosFaltantes.length} dato(s) obligatorios para validar</h2>
                    <EnlaceEditar id={p.id} validada={validada} campo={datosFaltantes[0].ruta} className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 font-semibold text-on-primary">
                      Subsanar datos faltantes
                    </EnlaceEditar>
                  </div>
                  <ul className="mt-3 flex flex-col divide-y divide-warning-text/20">
                    {datosFaltantes.map((f) => (
                      <li key={f.ruta} className="flex items-center justify-between gap-3 py-1.5">
                        <span>{f.etiqueta}</span>
                        <EnlaceEditar id={p.id} validada={validada} campo={f.ruta} className="shrink-0 font-semibold underline underline-offset-2" etiqueta={`Completar: ${f.etiqueta}`}>
                          Completar
                        </EnlaceEditar>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : (
                <p role="status" className="rounded-lg border border-success p-3 font-semibold text-success">Todos los datos obligatorios están completos.</p>
              )}
              {documentosFaltantes.length > 0 && (
                <div className="rounded-lg border-2 border-warning-text bg-warning-bg p-4 text-warning-text">
                  <p className="font-semibold">
                    Faltan {documentosFaltantes.length} documento(s) obligatorios para validar.{" "}
                    <a href="#documentos" className="underline underline-offset-2">Verlos en Documentos aportados</a>
                  </p>
                  <ul className="mt-3 flex flex-col divide-y divide-warning-text/20">
                    {documentosFaltantes.map((f) => (
                      <li key={f.ruta} className="flex items-center justify-between gap-3 py-1.5">
                        <span>{f.etiqueta}</span>
                        <a href={`#${f.ruta}`} aria-label={`Adjuntar: ${f.etiqueta}`} className="shrink-0 font-semibold underline underline-offset-2">Adjuntar</a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <Tabla
                id="sec-solicitante"
                titulo="1. Datos del solicitante (jefe del hogar)"
                filas={[
                  ["Nombre completo", s.nombre_completo], ["Lugar de expedición", s.lugar_expedicion_nombre], ["Fecha de expedición", s.fecha_expedicion],
                  ["Fecha de nacimiento", s.fecha_nacimiento], ["Lugar de nacimiento", s.lugar_nacimiento_nombre], ["Género", s.genero === "otro" ? `Otro: ${texto(s.genero_otro)}` : de(GENEROS_SOLICITANTE, s.genero)],
                  ["Ocupación", de(OCUPACIONES_SOLICITANTE, s.ocupacion)], ["Ingreso mensual", dinero(s.ingreso_mensual)],
                  ...(s.ocupacion === "empleado" ? ([["Empresa", s.empresa], ["Teléfono empresa", s.telefono_empresa]] as Fila[]) : []),
                  ["Dirección", s.direccion], ["Dirección catastral", s.direccion_catastral ?? s.direccion_norm], ["Comuna / corregimiento", s.nombre_division], ["Barrio / vereda", s.nombre_barrio_vereda],
                  ["Estrato", s.estrato],
                  ["Coordenadas", s.latitud !== null && s.longitud !== null ? `${s.latitud}, ${s.longitud}` : null], ["Residencia en Cali (años)", s.anios_residencia], ["Teléfono", s.telefono], ["Correo", s.correo],
                  ["Notificación electrónica (Ley 1437)", s.notificacion_electronica], ["Caja de compensación", s.caja_compensacion === true ? `Sí: ${texto(s.caja_cual)}` : s.caja_compensacion],
                  ["Sisbén", s.sisben === true ? `Sí: ${texto(s.sisben_grupo)}${texto(s.sisben_subgrupo)}` : s.sisben], ["Condición especial", condiciones],
                ]}
              />

              <section aria-labelledby="sec-hogar" className="flex flex-col gap-2">
                <h3 id="sec-hogar" className="text-lg font-bold text-primary-strong">2. Grupo familiar ({p.hogar.personas} personas)</h3>
                {p.hogar.integrantes.length === 0 ? (
                  <p className="rounded-lg border border-border p-4">El solicitante vive solo (no registró integrantes).</p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-surface">
                        <tr>{["Nombre", "Nacimiento", "Documento", "Parentesco", "Estado civil", "Ocupación", "Género", "Condición", "Ingresos"].map((h) => <th key={h} className="p-2">{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {p.hogar.integrantes.map((m, i) => (
                          <tr key={i} className="border-t border-border">
                            <td className="p-2 font-medium">{m.nombres_apellidos}</td>
                            <td className="p-2">{texto(m.fecha_nacimiento)}</td>
                            <td className="p-2">{m.tipo_documento ? `${TIPOS_DOCUMENTO_INTEGRANTE[m.tipo_documento].split(" ")[0]} ${texto(m.numero_documento)}` : SIN}</td>
                            <td className="p-2">{texto(de(PARENTESCOS, m.parentesco))}</td>
                            <td className="p-2">{texto(de(ESTADOS_CIVILES, m.estado_civil))}</td>
                            <td className="p-2">{texto(de(OCUPACIONES_INTEGRANTE, m.ocupacion))}</td>
                            <td className="p-2">{texto(de(IDENTIDADES_GENERO, m.identidad_genero))}</td>
                            <td className="p-2">{texto(nombreCondiciones(m.condiciones_especiales, m.condicion_otra))}</td>
                            <td className="p-2 tabular-nums">{dinero(m.ingresos)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="font-semibold">Total ingresos del grupo familiar: {formatoCop(p.hogar.total_ingresos)} ({p.hogar.ingreso_en_smlmv} SMLMV)</p>
              </section>

              <Tabla
                id="sec-subsidio"
                titulo="3. Modalidad del subsidio"
                filas={[
                  ["Modalidad", `${po.modalidad}. ${MODALIDADES[po.modalidad]}`],
                  ...(po.obligacion
                    ? ([
                        ["Entidad acreedora", de(ENTIDADES_ACREEDORAS, po.obligacion.entidad_acreedora)], ["No. de obligación", po.obligacion.numero_obligacion],
                        ["Programa o proyecto", po.obligacion.programa], ["Saldo adeudado", dinero(po.obligacion.saldo_adeudado)],
                        ["Estado de la obligación", de(ESTADOS_OBLIGACION, po.obligacion.estado)], ["Autoriza giro al acreedor", po.obligacion.autoriza_giro],
                      ] as Fila[])
                    : []),
                  ...(po.proyecto
                    ? ([["Proyecto habitacional", po.proyecto.nombre], ["Constructora", po.proyecto.constructora], ["Tipo de proyecto", po.proyecto.tipo_vivienda ? String(po.proyecto.tipo_vivienda).toUpperCase() : null], ["Valor VIS", dinero(po.proyecto.valor_vis)], ["Valor VIP", dinero(po.proyecto.valor_vip)]] as Fila[])
                    : []),
                ]}
              />

              <Tabla
                id="sec-recursos"
                titulo="5.1 Recursos para el cierre financiero"
                filas={[
                  ...po.fuentes.map((f): Fila => {
                    const r = po.recursos[f as FuenteRecurso];
                    return [FUENTES_RECURSOS[f as FuenteRecurso].etiqueta, `${dinero(r?.valor)} · ${texto(r?.entidad)}${r?.resolucion ? ` · ${r.resolucion}` : ""}`];
                  }),
                  ["Total aportes del hogar", dinero(po.total_aportes)],
                ]}
              />
          </>
        }
        documentos={
          <>
            <ListaDocumentos id={p.id} />

            <section aria-labelledby="fotos" className="flex flex-col gap-2">
                <h2 id="fotos" className="text-lg font-bold text-primary-strong">Documento de identidad</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  {(["documento_frente", "documento_reverso"] as const).filter((t) => p.adjuntos.includes(t)).map((t) => (
                    <figure key={t} className="flex flex-col gap-1">
                      <a href={foto(t)} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-border bg-surface">
                        {/* eslint-disable-next-line @next/next/no-img-element -- private, uncached image behind the session */}
                        <img src={foto(t)} alt={t === "documento_frente" ? "Frente del documento de identidad" : "Reverso del documento de identidad"} className="aspect-[1.586] w-full object-contain" />
                      </a>
                      <figcaption className="text-sm text-muted">{t === "documento_frente" ? "Frente" : "Reverso"} (clic para ampliar)</figcaption>
                    </figure>
                  ))}
                </div>
                {(["documento_frente", "documento_reverso"] as const).some((t) => !p.adjuntos.includes(t)) && (
                  <p className="font-semibold text-warning-text">Faltan fotos del documento: complételas en «Editar postulación».</p>
                )}
                <EnlaceEditar id={p.id} validada={validada} campo="adjuntos.documento_frente" className="inline-flex min-h-11 items-center self-start font-semibold text-primary underline underline-offset-2">
                  Volver a cargar las fotos
                </EnlaceEditar>
              </section>
          </>
        }
      />

      <section aria-labelledby="sec-validacion" className="flex flex-col gap-3">
        <h2 id="sec-validacion" className="text-lg font-bold text-primary-strong">Validación</h2>
        {p.validacion ? (
          <div className="grid gap-4 rounded-lg border-2 border-success p-4 sm:grid-cols-[1fr_auto]">
            <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[12rem_1fr]">
              <dt className="text-sm text-muted">Código de validación</dt>
              <dd data-testid="codigo-validacion" className="font-bold tabular-nums">{p.validacion.codigo_validacion}</dd>
              <dt className="text-sm text-muted">Validada por</dt>
              <dd className="font-medium">{p.validacion.funcionario_nombre} ({p.validacion.funcionario_correo})</dd>
              <dt className="text-sm text-muted">Fecha y hora</dt>
              <dd className="font-medium">{p.validacion.validado_en}</dd>
              <dt className="text-sm text-muted">Folios anexos</dt>
              <dd className="font-medium">{texto(p.validacion.folios_anexos)}</dd>
              <dt className="text-sm text-muted">Paquete de documentación</dt>
              <dd className="font-medium">Recepción completa confirmada</dd>
            </dl>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${foto("firma")}?validacion=${p.validacion.codigo_validacion}`} alt="Firma del funcionario que validó" className="h-24 w-48 rounded-lg border border-border bg-white object-contain" />
            <a
              href={`/api/postulaciones/${p.id}/pdf`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-2 justify-self-start rounded-lg bg-primary px-4 font-semibold text-on-primary"
            >
              <IconoImpresora className="size-5" />
              Imprimir postulación (PDF)
            </a>
          </div>
        ) : (
          <BotonValidar id={p.id} radicado={p.radicado} faltantes={p.faltantes.length} />
        )}
      </section>

      <section aria-labelledby="sec-historial" className="flex flex-col gap-3">
        <h2 id="sec-historial" className="text-lg font-bold text-primary-strong">Historial</h2>
        <ol className="relative ml-1.5 border-l border-border">
          {p.historial.map((h) => {
            const e = EVENTOS[h.tipo] ?? { titulo: h.tipo, punto: "bg-muted" };
            return (
              <li key={h.id} className="relative pb-5 pl-6 last:pb-0">
                <span aria-hidden="true" className={`absolute -left-[0.4rem] top-1.5 size-3 rounded-full ring-4 ring-bg ${e.punto}`} />
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                  <p className="font-semibold">{h.tipo === "documento" && h.accion ? (ACCIONES_DOCUMENTO[h.accion] ?? e.titulo) : e.titulo}</p>
                  {h.en && <time dateTime={h.en} className="text-sm tabular-nums text-muted">{fechaHoraBogota(h.en)}</time>}
                </div>
                <p className="text-sm text-muted">
                  {h.documento && <>{h.documento} · </>}
                  {h.por_nombre}
                  {typeof h.faltantes === "number" && h.tipo !== "validacion" && (
                    <span className={h.faltantes ? "text-warning-text" : "text-success"}>
                      {h.faltantes ? `, quedaron ${h.faltantes} dato(s) por completar` : ", con todos los datos completos"}
                    </span>
                  )}
                </p>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
