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

## Tasks

- T1 (S2) login before hydration, messages, password recovery. Inline. Done: aeb0791.
- T2 (S1) detection and crop, PDF, shared capture component. Inline. Done: bbedb9c.
- T3 (S3, S4) server: edit validated records, document number, signature and photos; faltantes. Inline. Done: e55475f.
- T4 (S3, S4) edit form, detail page, documents anchors, Mi cuenta. Inline. Done: 47df84f (account), 0b9b725 (edit, detail, anchors).
- T5 independent verifier (stored data and auth), full suites, push, production check, test data clean-up.

## Log

- **L1** 2026-12-21, user, verbatim: "necesito que implementes estas mejoras en la app: 1. No está recibiendo las firmas manuscritas ni cargadas desde una imagen. Debe aceptar imágenes en jpg, png o pdf y detectar la firma y recortarla para que quede encuadrada. 2. No está permitiendo a los usuarios ingresar al alpicativo por el login con correo y contraseña. 3. Un usuario con el rol de "Usuario", debe poder modificar unregistro en cualquiera de sus variables (habilita la opción), incluyendo la posibilidad de volver a cargar documentos como cedulas o firmas tanto del usuario, como del postulante. 4. La app debe poder detectar cuando haya un dato faltante en la postulación como la cedula o la firma, o algún otro dato y avisar y redirigir al campo para completarlo por parte de un usuario. revisalo todo, pruebalo contra producción y haz el push a produccion cuando todo funcione"
- **L2** Evidence: `POST /login` answers 405 in production; a form sent before hydration ends there with no message. Accounts created by an admin and self-registered ones do log in once the JS has loaded.
- **L3** Evidence: `evaluarTinta` uses fixed thresholds (ink < 140, mean background >= 170) over the whole image and refuses anything but `image/*`.
- **L4** 2026-12-21, decisions. Reopening is its own step (`POST /api/postulaciones/[id]/reabrir`, confirmed in a dialog): it voids the validation, whose record stays with `anulada*`, and only then the edit opens. The id never changes with the document number: who holds a number is asked by query (`comoTitular`); a person whose id is taken by a corrected record gets a random one. A new signature of an account gets its own S3 key, so visits already signed keep showing theirs. The account files live under `inspectores/{uid}/`, the prefix the bucket policy already covers.
- **L5** Evidence: unit 826 passed, 10 skipped; lint 0 errors; typecheck clean; `npm run build` ok; `publico` 26/26; `admin-edicion.spec.ts` 6/6 against the real backend, edited by an account with the role Usuario (32 kinds of missing item get the focus). Found on the way: the focus was taken as given on a hidden tab, and "Condición especial" had no target.
