import { notFound, redirect } from "next/navigation";
import { sesionOLogin } from "@/modules/auth/server/guard";
import { aValores } from "@/modules/postulacion/domain/formulario";
import { obtenerPostulacion } from "@/modules/postulacion/server/postulaciones.repo";
import { FormularioPostulacion } from "@/modules/postulacion/ui/FormularioPostulacion";

export const metadata = { title: "Editar postulación" };

/** S11: staff edit, any approved official. A validated one is reopened first, from its detail page. Consent and declaration are kept from the creation. */
export default async function EditarPostulacion({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ campo?: string }> }) {
  const sesion = await sesionOLogin();
  const { id } = await params;
  const { campo } = await searchParams;
  const p = /^[0-9a-f-]{36}$/i.test(id) ? await obtenerPostulacion(id) : null;
  if (!p) notFound();
  if (p.estado === "valido") redirect(`/postulaciones/${id}`);
  // Plain JSON: the client form gets no Firestore types.
  const valores = JSON.parse(JSON.stringify(aValores(p)));
  return <FormularioPostulacion uid={sesion.uid} documento={p.solicitante.numero_documento} publico={false} edicion={{ id, radicado: p.radicado, valores, adjuntos: p.adjuntos ?? [], campo: typeof campo === "string" && /^[a-z_]+(\.[a-z0-9_]+)+$/.test(campo) ? campo : undefined }} />;
}
