// Exports postulaciones for the SVSH system: one JSON file per postulación, in the shape of
// docs/integracion-svsh/contrato-documentos.md (section 8). Read-only on Firestore; files stay in S3 (referenced by key).
//   node --env-file=.env scripts/exportar-postulaciones-svsh.mjs <output-dir> [--incluir-sin-validar]
// Only validated postulaciones by default. Test-account postulaciones (PSE-020001 series) are never exported.
// The output holds personal data: write it outside the repository (or under context/, which git ignores).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { parseServiceAccount } from "../src/shared/config.ts";

const destino = process.argv[2];
if (!destino || destino.startsWith("--")) throw new Error("Falta el directorio de salida");
const todas = process.argv.includes("--incluir-sin-validar");

const cuenta = parseServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT ?? "");
const db = getFirestore(initializeApp({ credential: cert({ projectId: process.env.FIREBASE_PROJECT_ID || cuenta.project_id, clientEmail: cuenta.client_email, privateKey: cuenta.private_key }) }));

const convocatoria = (await db.collection("configuracion").doc("postulaciones").get()).data()?.convocatoria ?? null;
const snap = await db.collection("postulantes_subsidios_emergencia").get();
mkdirSync(destino, { recursive: true });

let exportadas = 0;
for (const s of snap.docs) {
  const d = s.data();
  if (d.prueba === true || (!todas && d.estado !== "valido")) continue;
  const [docs, validacion] = await Promise.all([
    s.ref.collection("documentos").get(),
    d.validacion_codigo ? db.collection("validaciones_postulaciones_subsidio_emergencia").doc(String(d.validacion_codigo)).get() : null,
  ]);
  const v = validacion?.data();
  const salida = {
    esquema: "feria-vivienda.postulacion/v1",
    id: s.id,
    radicado: d.radicado,
    estado: d.estado,
    origen: d.origen,
    fecha_postulacion: d.fecha_bogota,
    convocatoria,
    solicitante: d.solicitante,
    hogar: d.hogar,
    postulacion: d.postulacion,
    validacion: v ? { codigo_validacion: v.codigo_validacion, funcionario_nombre: v.funcionario_nombre, funcionario_correo: v.funcionario_correo, validado_en: v.validado_en, folios_anexos: v.folios_anexos ?? null } : null,
    // Confirmed documents only (a record whose file never passed the content check is not a document).
    documentos: docs.docs
      .map((x) => ({ id_documento: x.id, ...x.data() }))
      .filter((x) => x.confirmado)
      .map((x) => ({
        id_documento: x.id_documento, tipo: x.tipo, nombre: x.nombre, mime: x.mime, bytes: x.bytes, sha256: x.sha256,
        expedido_en: x.expedido_en ?? null, recibido_en: x.recibido_en, actor: x.actor, origen: x.origen, retirado_en: x.retirado_en ?? null, revision: x.revision ?? null, key: x.key,
      })),
  };
  writeFileSync(join(destino, `${d.radicado}.json`), JSON.stringify(salida, null, 2));
  exportadas++;
}
console.log(`Exportadas: ${exportadas} de ${snap.size} (${todas ? "todas" : "solo validadas"}, sin cuentas de prueba).`);
