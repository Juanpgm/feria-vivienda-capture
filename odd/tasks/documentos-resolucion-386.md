# Feature: documentos-resolucion-386
Objective: receive the documents of each person of a postulación as required by Resolución F.E.V. 4244.0.9.10.386-2026, and harmonize this app with the SVSH system (the definitive one) through shared field names, docs and integration prompts.
Branch: feat/documentos-resolucion-386 · Delivery: ask-on-risk, work-unit commits · Tests: Vitest (domain, routes) + Playwright (e2e).
Plan: C:\Users\User\.claude\plans\reflective-yawning-trinket-of-700b9baf-6e31-4d07-a6ff-07c809b0ff42.md · Source for the SVSH side: context/prompt-sistema-postulaciones.md (gitignored).

## Specs
- S1 "revisa como está funcionando actualmente el sistema de postulaciones, tambien revisa este prompt de como está el otro sistema que será definitivo" and "combinalos para tener lo mejor de los dos orientados al tema de subsidios de vivienda en todas sus modalidades".
- S2 "deja documentacipon y prompts de integración para usarlos en la otra app y armonizar con esta".
- S3 "sobretodo se debe dar prioridad al sistema que permite cargar los documentos de las personas segun la resolucion nueva, para poder cerrar esa brecha".
- S4 (user decision) Only the known profile `vivienda_nueva_damnificados` gets a requirements list, as a data table; other modalities have no mandatory list until the official text exists. No invented requirements.
- S5 (user decision) Who uploads: "Formularios y ciudadano (2), pero un ciudadano solo tiene acceso a sus propios datos" (staff, plus the citizen when applying).
- S6 (approved plan) File rules equal to the SVSH: PDF/JPEG/PNG checked by magic bytes, 10 MiB, name 1-255 chars without path separators, `expedido_en` real and not future, 60 live documents per postulación; requirement states `adjunto | vencido | sin_fecha | pendiente`; `fuera_de_termino` computed on read, closing day counts as on time; mandatory requirements not `adjunto` block validation; a postulación without profile behaves as today.

## Tasks
- T1 S3,S4,S6 domain: requisitos (table, states, deadlines, late mark) + faltantes + Vitest — inline — pending
- T2 S3,S5,S6 server: documentos subcollection, routes, S3 read, citizen token, faltantes recompute — inline — pending — Risk item 2 (anonymous upload, permissions): own commit + independent verifier
- T3 S3,S5 UI: ListaDocumentos, public final step, staff detail, convocatoria editing — inline — pending
- T4 S1,S2 docs + integration prompts (docs/integracion-svsh/) + exporter — inline — pending

## Log
- L1 (2026-12-20) User request, verbatim: "revisa como está funcionando actualmente el sistema de postulaciones, tambien revisa este prompt de como está el otro sistema que será definitivo ""C:\Users\User\Documents\workspace\feria-vivienda-data-capture\context\prompt-sistema-postulaciones.md"" y combinalos para tener lo mejor de los dos orientados al tema de subsidios de vivienda en todas sus modalidades y deja documentacipon y prompts de integración para usarlos en la otra app y armonizar con esta; sobretodo se debe dar prioridad al sistema que permite cargar los documentos de las personas segun la resolucion nueva, para poder cerrar esa brecha"
- L2 (2026-12-20) Decisions by the user: S4 "Solo el perfil conocido (Recomendado)"; S5 as quoted. Plan approved.
- L3 Assumptions (not confirmed): one active convocatoria stored in `configuracion/postulaciones.convocatoria`; the profile applies to modality 1 only; a deadline of N days means the document must not be issued more than N days before its reference date.
- L4 Missing input: the SVSH repo is not on this machine, so `backend/app/intake/requirements.py` could not be read. The requirement `tipo` codes and the article numerals in the table are PROVISIONAL (built from the paraphrase in the prompt, section 5.1) and must be checked against that file before real use.
- L5 Forecast: about 1,500 authored lines over T1-T4, above the 400-line budget; route all tasks inline (no two independent units worth parallel writers: T2 and T3 depend on T1).
