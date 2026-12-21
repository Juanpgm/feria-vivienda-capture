# Prompt: cómo funciona el sistema de postulaciones de feria-vivienda

Usa este documento como contexto cuando trabajes en el repositorio del SVSH y necesites entender, recibir o armonizar datos de feria-vivienda. Describe lo que está en el código de la rama `feat/documentos-resolucion-386`. Lo que no se pudo confirmar está en "Límites conocidos".

## 1. Qué es

Aplicación web de la Secretaría de Vivienda Social y Hábitat de Cali para capturar postulaciones al Subsidio Distrital de Vivienda en puntos de atención y ferias. Sigue el formato oficial MMDS01.02.03.P001.F001 versión 010. No calcula puntaje ni administra convocatorias: eso es del SVSH.

## 2. Arquitectura

- Next.js (App Router) desplegado en Vercel; todas las reglas corren en el servidor.
- Firestore con reglas que niegan todo a los clientes; solo el servidor (Admin SDK) lee y escribe.
- Archivos de documentos en un bucket privado de S3; el navegador solo recibe URLs prefirmadas de corta duración.
- Módulo principal: `src/modules/postulacion` (`domain` puro, `server`, `ui`). Rutas en `src/app/api/postulaciones`.

## 3. Quién entra

- **Funcionarios:** cuenta de Firebase aprobada por un administrador. Roles en orden: `usuario`, `inspector`, `admin`, `superadmin`. Cualquier `usuario` crea, completa, carga documentos y valida. Borrar, habilitar el formulario público, anular códigos QR y definir la convocatoria exige `admin`.
- **Ciudadanos:** sin cuenta. Entran escaneando un código QR vigente impreso en el punto de atención, y solo si un administrador tiene habilitado el formulario público. Después de enviar no pueden volver a su postulación; solo consultan su estado (radicado, estado y fechas) con el QR de la constancia.

## 4. Flujo

1. Se pregunta el número de documento. Si ya existe una postulación con ese documento, o la persona ya es integrante de otra, no se crea otra.
2. Tres pasos: solicitante; grupo familiar (hasta 10 integrantes); modalidad, proyecto y cierre financiero.
3. Consentimiento de datos, declaración bajo juramento, fotos del documento del titular (frente y reverso) y firma. Todo se envía en una sola petición: no existe una postulación sin fotos ni firma.
4. Queda en estado `sin_validar` con un radicado consecutivo `PSE-000001`. El servidor guarda la lista `faltantes`: lo que le falta para poder validarse.
5. Un funcionario completa lo que falte ("subsanar") y carga documentos.
6. Con `faltantes` vacío, un funcionario valida: firma, confirma que recibió el paquete completo y la postulación pasa a `valido` con un código `VAL-…`. Desde ahí no se puede modificar y se puede imprimir en el formato oficial.

Una persona solo puede estar en una postulación, como titular o como integrante.

## 5. Modalidades

1 adquisición de vivienda nueva, 2 vivienda usada, 3 construcción en sitio propio, 4 arrendamiento, 5 mejoramiento, 6 legalización de títulos, 7 inquilinato para adulto mayor, 8 leasing habitacional, 9 transferencia del derecho real de dominio, 10 deudores del FEV o de la SVSH.

## 6. Documentos (Resolución 386-2026)

Se portó la lógica del SVSH. El detalle está en `contrato-documentos.md`; en resumen:

- Un administrador define **una** convocatoria activa (nombre, expedición, apertura, cierre, perfil de documentos). Solo se piden documentos si la convocatoria es posterior al 2026-10-28, tiene perfil y la modalidad está cubierta. El único perfil es `vivienda_nueva_damnificados`, aplicado a la modalidad 1.
- La lista se arma con las respuestas: identidad de cada persona según su edad, matrimonio o unión si hay cónyuge, soporte de ingresos según la ocupación de cada persona, documentos del hogar y soportes opcionales de puntaje.
- Estados por requisito: `adjunto`, `vencido`, `sin_fecha`, `pendiente`. Marca de fuera de término calculada al leer.
- Los requisitos obligatorios sin adjuntar entran a `faltantes`, así que bloquean la validación.
- Archivos PDF, JPEG o PNG de hasta 10 MiB, comprobados por contenido, con huella SHA-256. Hasta 60 por postulación. Eliminar o reemplazar un documento (siempre con una advertencia de confirmación) borra el archivo de S3 y el registro, y deja en el historial quién y cuándo. Un administrador puede validar o rechazar cada documento (el rechazo exige una justificación de al menos 100 caracteres) y rechazar no lo quita.
- Carga en dos pasos: el servidor entrega una URL prefirmada de solo creación y luego comprueba el contenido guardado antes de contar el documento.
- El ciudadano puede adjuntar documentos durante una hora después de postular, únicamente a esa postulación, y no puede abrir archivos. Los funcionarios cargan, ven, reemplazan y eliminan; cada apertura de un archivo queda registrada.

## 7. Datos

- `postulantes_subsidios_emergencia/{id}`: `solicitante`, `hogar`, `postulacion`, `radicado`, `estado`, `faltantes`, `origen`, `fecha_bogota`. Subcolecciones `adjuntos` (fotos y firma), `documentos`, `historial`, `accesos_adjuntos`.
- `validaciones_postulaciones_subsidio_emergencia/{codigo}`: la validación firmada.
- `configuracion/postulaciones`: interruptor del formulario público, serie de códigos QR y convocatoria activa.
- El `id` es un derivado no adivinable del número de documento del titular.
- Exportación: `scripts/exportar-postulaciones-svsh.mjs` (formato en `contrato-documentos.md`, sección 8).

## 8. Límites conocidos

- Los requisitos son un porte de `requirements_for`: mismos códigos, tipos de documento, numerales y plazos. Diferencias: un solo requisito `vinculo_conyugal` en lugar de `vinculo_matrimonial` y `union_marital`, y los soportes de condiciones (discapacidad, víctima, sector salud, etc.) son obligatorios para la persona que declara la condición, titular o integrante; allá son opcionales y solo del titular.
- No hay documentos definidos para las modalidades 2 a 10.
- No hay convocatorias múltiples; la postulación no guarda a cuál pertenece.
- No hay puntaje, ranking ni estados posteriores a la validación.
- El titular solo puede identificarse con cédula de ciudadanía o de extranjería.
- Se pregunta identidad de género, no sexo.
- No hay sincronización en línea con el SVSH.
- Las fotos del documento del titular y la firma se guardan dentro de Firestore, no en S3.

## 9. Dónde mirar

- Requisitos y reglas de archivo: `src/modules/postulacion/domain/requisitos.ts`, `documento.ts`, `faltantes.ts`.
- Servidor: `src/modules/postulacion/server/documentos.repo.ts`, `postulaciones.repo.ts`, `api.ts`, `accesoQr.ts`.
- Catálogos del formato: `src/modules/postulacion/domain/catalogos.ts`. Esquemas: `schema.ts`.
- Decisiones: `odd/tasks/postulacion-subsidio.md`, `odd/tasks/documentos-resolucion-386.md`.
