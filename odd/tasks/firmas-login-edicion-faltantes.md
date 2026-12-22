# Signatures from files, login on slow phones, full edit and missing-data alerts

Branch `feat/firmas-edicion-faltantes` (from main d255828). Delivery: `single-pr` style, work-unit commits, push to `main` authorized in L1 once everything works.
Runners: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, `npx playwright test` (dev server on 3112 with `E2E_POSTULACION_ABIERTA=1`).

## Specs

- **S1** "No está recibiendo las firmas manuscritas ni cargadas desde una imagen."
  - S1a. A signature drawn on screen counts as soon as it is drawn; it does not depend on an extra button nor on the order in which the declaration is accepted.
  - S1b. "Debe aceptar imágenes en jpg, png o pdf": the three formats, checked by content.
  - S1c. "detectar la firma y recortarla para que quede encuadrada": grey or shadowed paper, blue ink, a small signature on a full page. The person sees the result and can choose another file.
  - S1d. The same capture serves every place that asks for a signature on the postulación and on the account.
- **S2** "No está permitiendo a los usuarios ingresar al alpicativo por el login con correo y contraseña."
  - S2a. A form sent before the page finishes loading must not end on a 405 page.
  - S2b. Every login error reads in Spanish; a person who forgot the password can recover it.
- **S3** "Un usuario con el rol de "Usuario", debe poder modificar unregistro en cualquiera de sus variables (habilita la opción), incluyendo la posibilidad de volver a cargar documentos como cedulas o firmas tanto del usuario, como del postulante."
  - S3a. Every data field, the document number included (it must be free).
  - S3b. Photos of the document and signature of the applicant can be loaded again.
  - S3c. The user can load again their own signature and cédula in Mi cuenta.
  - S3d. Assumption: a validated postulación can be edited too (every real one is validated today). Saving voids the validation, keeps its record marked as voided, returns it to `sin_validar` and logs it. The person is warned first.
- **S4** "La app debe poder detectar cuando haya un dato faltante en la postulación como la cedula o la firma, o algún otro dato y avisar y redirigir al campo para completarlo por parte de un usuario."
  - S4a. Missing photos, signature and every field the form demands are in `faltantes`.
  - S4b. Each one links to its exact field, photo, signature or document requirement.
- **S5** "Cuando en esta pantalla busque un número haz que busque automáticamente en la tabla" (list of postulaciones, on a phone).
- **S6** "La búsqueda por nombre distingue las tildes: «GONZALEZ» no encuentra a «González»." The list of postulaciones finds a name with or without accents.
- **S7** "Siguen activas las cuentas de prueba prueba.e2e…, porque la app no permite borrar cuentas aprobadas., permite borrarlas". An admin deletes an approved account of a role they manage, never their own, with a reason.
- **S8** "EN EL APARTADO DE "Postulación" siempre debe poderse ver la firma del posulante jefe de hogar". The detail shows it outside the tabs; without one, it says so and links to register it.
  - S5a. The table filters by itself while the person types; the button and Enter keep working.

## Tasks

- T1 (S2) login before hydration, messages, password recovery. Inline. Done: aeb0791.
- T2 (S1) detection and crop, PDF, shared capture component. Inline. Done: bbedb9c.
- T3 (S3, S4) server: edit validated records, document number, signature and photos; faltantes. Inline. Done: e55475f.
- T4 (S3, S4) edit form, detail page, documents anchors, Mi cuenta. Inline. Done: 47df84f (account), 0b9b725 (edit, detail, anchors).
- T5 (S1-S4) independent verifier (stored data and auth), push, production check. Inline. Done: e0abd23, 3f498f9, 63bf223, f7be4f2; `main` = f7be4f2.
- T6 (S4) registro suites brought up to date with the current screens, and the focus on a list of checkboxes left empty. Inline. Done: c3140fd.
- T8 (S5) `FiltroPostulaciones`: the filter submits itself after a pause. Inline. RED: 8 rows instead of 1 (`admin-lista.spec.ts`); GREEN 3/3. Done: a953d1a.
- T9 (S6) `listarPostulaciones` compares with `normalizarBusqueda`. Inline. RED: «GONZALEZ» found nothing; GREEN. Done: 458861e.
- T10 (S7) `POST /api/usuarios/[uid]/eliminar` and the button in Usuarios. Inline. Order: audit (`auditoria_borrado_usuarios`), access, data, identity document; the signature stays for the visits already signed. Risk: items 1 and 2. Done: 6238d22, ee715aa.
- T11 (S8) The signature moves from the documents tab to the top of `DetallePostulacion`. Inline. RED: not visible on opening (`admin-edicion.spec.ts`); GREEN 6/6. Done: 855fd27.
- T7 suites `admin-postulaciones`, `admin-documentos`, `admin-usuarios`, `mejoramiento-*`. Inline. Done.

## Log

- **L1** 2026-12-21, user, verbatim: "necesito que implementes estas mejoras en la app: 1. No está recibiendo las firmas manuscritas ni cargadas desde una imagen. Debe aceptar imágenes en jpg, png o pdf y detectar la firma y recortarla para que quede encuadrada. 2. No está permitiendo a los usuarios ingresar al alpicativo por el login con correo y contraseña. 3. Un usuario con el rol de "Usuario", debe poder modificar unregistro en cualquiera de sus variables (habilita la opción), incluyendo la posibilidad de volver a cargar documentos como cedulas o firmas tanto del usuario, como del postulante. 4. La app debe poder detectar cuando haya un dato faltante en la postulación como la cedula o la firma, o algún otro dato y avisar y redirigir al campo para completarlo por parte de un usuario. revisalo todo, pruebalo contra producción y haz el push a produccion cuando todo funcione"
- **L2** Evidence: `POST /login` answers 405 in production; a form sent before hydration ends there with no message. Accounts created by an admin and self-registered ones do log in once the JS has loaded.
- **L3** Evidence: `evaluarTinta` uses fixed thresholds (ink < 140, mean background >= 170) over the whole image and refuses anything but `image/*`.
- **L4** 2026-12-21, decisions. Reopening is its own step (`POST /api/postulaciones/[id]/reabrir`, confirmed in a dialog): it voids the validation, whose record stays with `anulada*`, and only then the edit opens. The id never changes with the document number: who holds a number is asked by query (`comoTitular`); a person whose id is taken by a corrected record gets a random one. A new signature of an account gets its own S3 key, so visits already signed keep showing theirs. The account files live under `inspectores/{uid}/`, the prefix the bucket policy already covers.
- **L5** Evidence: unit 826 passed, 10 skipped; lint 0 errors; typecheck clean; `npm run build` ok; `publico` 26/26; `admin-edicion.spec.ts` 6/6 against the real backend, edited by an account with the role Usuario (32 kinds of missing item get the focus). Found on the way: the focus was taken as given on a hidden tab, and "Condición especial" had no target.
- **L6** 2026-12-21, user, verbatim: "adicionalmente si se guardaron las firmas que faltan intenta recuperarlas"; "Revisa también si es un problema de visualización o si efectivamente en el proceso de registro esas imágenes de las firmas no quedaron guardadas"; "Corrige los fallos"; "Ok, entonces publicarlo a Main (producción) para poder verlo". Three records were reported without signature (PSE-000005, PSE-000009, PSE-000011; the message with names and document numbers is not copied here).
- **L7** Evidence: no signature was lost. pdf-lib reads a JPEG through `imageData.buffer` and ignores `byteOffset`, so a small Node Buffer failed and the signature printed blank; PSE-000006 had it too. The detail page never showed the applicant's signature. After the push the four print complete in production.
- **L8** Evidence: the verifier met every S# except one blocker (the joined identity PDF could be removed before its replacement existed), fixed in e0abd23. It did not see 3f498f9, 63bf223 and f7be4f2. Production after the push: login 4/4, signature and cédula in Mi cuenta, `admin-edicion` 6/6 with the role Usuario, public form open.
- **L9** 2026-12-21, user, verbatim: "Entonces que falta por resolver?"; then "Si" to deleting the test record PSE-020036. Deleted in production through the app (audit entry kept); the 8 real records remain.
- **L10** Evidence: most registro failures were stale specs (steps renamed, selects turned into radio cards, both consents mandatory). One was a defect: "Condiciones del solicitante" or "Fuentes de financiación" left empty showed the message but did not take the focus; fixed in `MultiSelect`.
- **L11** 2026-12-21, user, verbatim: "Ya puedo probar en producción?"; then, with a screenshot of the list on a phone: "Cuando en esta pantalla busque un número haz que busque automáticamente en la tabla". `feria-vivienda.vercel.app` serves the same deployment as the other production address.
- **L12** 2026-12-21, user, verbatim: "Si cuando todo esté probado avísame"; "Tienes permiso para todo" (answering that the mejoramiento suite uses the service key of `.env`).
- **L13** Evidence: every registro suite passes; `admin-usuarios` 14/14, `admin-postulaciones` 13/13 and `admin-lista` 1/1 on localhost; `admin-documentos` 12/12 and `mejoramiento-inspector` 7/7 on production. The last two only pass there: the bucket refuses uploads from localhost (CORS 403). Every failure found was in the specs (ambiguous labels, a reload that cut an upload short). Production left as found: form open, no convocatoria, the 8 real records.
- **L14** 2026-12-21, user: "Corrige esto : La búsqueda por nombre distingue las tildes: «GONZALEZ» no encuentra a «González». Por número no hay problema."
- **L15** 2026-12-21, user: "Siguen activas las cuentas de prueba prueba.e2e…, porque la app no permite borrar cuentas aprobadas., permite borrarlas"
- **L16** Evidence: `npm test` 847 passed, `admin-usuarios` 15/15 on localhost. Independent verification of T10: one blocker (the box promised the person could not come back; a Google account can, as pending), fixed in ee715aa with the focus and the nameless document left by an upload in flight. Production (ee715aa): «GONZALEZ» and «González» give the same row; an account made for the test was deleted from the screen, its open session closed, its password stopped working and a repeat answers 404. Known: if S3 refuses to delete the identity document, the account is deleted anyway and the file stays (logged). The `prueba.e2e` accounts used by the e2e suites are still there: the user can delete them now.
- **L17** 2026-12-21: native review of 458861e..7fbbe36 granted by the user: approved, no correction. Non-blocking: an attempt that fails leaves its audit entry.
- **L18** 2026-12-21, user: "EN EL APARTADO DE "Postulación" siempre debe poderse ver la firma del posulante jefe de hogar"
- **L19** Evidence: `npm test` 847 passed, `admin-edicion` 6/6 on localhost; production (855fd27, phone size): the 8 real postulaciones show the signature with either tab open.
