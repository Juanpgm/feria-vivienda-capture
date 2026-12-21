# Prompt para el repositorio del SVSH: importar postulaciones de feria-vivienda

Copia este texto en una sesión de trabajo abierta en el repositorio SVSH-SUBSIDIOS-SI. Adjunta también `prompt-feria-vivienda.md`, `contrato-documentos.md` y `modelo-armonizado.md` de esta misma carpeta.

---

Necesito que las postulaciones capturadas en otra aplicación de la Secretaría, feria-vivienda, entren a este sistema como si se hubieran capturado aquí, con sus documentos.

## Contexto

feria-vivienda captura postulaciones al Subsidio Distrital de Vivienda en puntos de atención y por QR. Este sistema (SVSH) es el definitivo: tiene las convocatorias, el puntaje y los estados. No queremos dos fuentes de verdad, así que lo validado allá debe terminar en `bronze_app` de acá y seguir el camino normal hacia silver.

Los tres documentos adjuntos describen ese sistema, el contrato de documentos que ambos cumplimos y la correspondencia de campos. Léelos antes de proponer nada. Fueron escritos desde el otro repositorio y solo conocían este sistema por una descripción, así que donde digan "por confirmar" la respuesta está en este código y la tienes que buscar tú.

## Qué recibe la importación

Un directorio con un archivo JSON por postulación (formato en `contrato-documentos.md`, sección 8) y acceso de lectura al bucket privado de S3 donde están los archivos, referenciados por `key`. Cada documento trae su `sha256`.

## Qué necesito

1. Un comando de importación, ejecutable por un administrador, que por cada JSON:
   - cree la postulación con el mismo flujo de eventos que usa la captura de un funcionario, sin saltarse las reglas de `rules.py`;
   - copie cada archivo al almacenamiento de documentos de este sistema, compruebe que el SHA-256 coincide con el declarado y registre el documento en `bronze_app.documento` conservando `expedido_en` y `recibido_en` originales;
   - registre los documentos que traigan `retirado_en` (solo los anteriores a 2026-12-20) como subida seguida de retiro. Los documentos eliminados o reemplazados después ya no vienen en el JSON.
2. Que sea repetible: importar dos veces el mismo archivo no debe duplicar nada. El `id` y el `radicado` de feria-vivienda deben quedar guardados para poder rastrear el origen.
3. Un informe al final: cuántas se importaron, cuántas se omitieron por ya existir y cuáles se rechazaron, con el motivo de cada rechazo.

## Decisiones que te pido que me plantees antes de programar

No las resuelvas por tu cuenta; son de negocio y cada una cambia el resultado:

- **A qué convocatoria entran.** feria-vivienda maneja una sola convocatoria activa y la postulación no guarda a cuál pertenece; el JSON trae la que estaba activa al exportar. Hay que definir cómo se empareja con una convocatoria de aquí.
- **Qué se importa.** Solo las `valido` (firmadas por un funcionario) o también las `sin_validar`. Mi inclinación es solo las `valido`, y que cuenten como cédula verificada porque un funcionario las revisó con el documento a la vista.
- **Tipo de documento del titular.** Allá es cédula de ciudadanía o de extranjería; aquí CC o ME.
- **Sexo.** Allá se pregunta identidad de género; aquí sexo.
- **Las 13 condiciones.** Allá hay una lista de 24 condiciones de selección múltiple. Necesito la tabla que dice qué condiciones de allá responden cada pregunta de aquí, y qué pasa con las preguntas que ninguna responde.
- **Tipos de documento.** El `tipo` de cada documento exportado es el `tipo_documento` de `requirements.py` (incluida la llave del integrante en `cedula_miembro_<llave>`). Recalcula la lista de requisitos aquí con esos documentos; no importes los códigos de requisito de allá, porque `vinculo_conyugal` no existe aquí. Avísame si algún `tipo` exportado no corresponde a ninguna opción de `requirements_for` para ese hogar.
- **Límites.** Allá el hogar tiene máximo 10 integrantes y una persona solo puede estar en una postulación; aquí son 30 y hasta 5 postulaciones por ciudadano. Confirma que lo importado no choca con ninguna regla de aquí.

## Restricciones

- `bronze_app` es de solo-agregar y solo escribe el rol `svsh_app_writer`. La importación respeta eso.
- Una postulación llega a silver solo con un evento `revision` con `enviar: true`. No escribas directamente en silver ni en gold.
- No relajes validaciones para que un registro pase. Si una postulación no cumple, se rechaza y aparece en el informe.
- Los datos son personales y los documentos incluyen cédulas de menores. Nada de esto va a registros de log, a mensajes de error ni a servicios externos.

## Cómo sé que quedó bien

- Pruebas que cubran: importación correcta, repetición sin duplicados, huella que no coincide, documento retirado, postulación con un requisito obligatorio faltante.
- Una importación de prueba contra una base local con dos o tres archivos de ejemplo, y el informe resultante.

Empieza por leer los adjuntos y el código de `backend/app/intake/`, y vuelve con las decisiones planteadas y un plan antes de escribir código.
