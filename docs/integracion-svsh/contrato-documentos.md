# Contrato de documentos

Reglas que cumplen por igual feria-vivienda y el SVSH para los documentos de una postulación. Fuente normativa: Resolución F.E.V. 4244.0.9.10.386-2026, artículo 2 (numerales 1 a 9) y artículo 4, parágrafo 2.

En feria-vivienda viven en `src/modules/postulacion/domain/requisitos.ts` y `documento.ts`. En el SVSH, en `backend/app/intake/requirements.py` y `documents.py`.

## 1. Cuándo se exigen documentos

Se exigen cuando se cumplen las tres condiciones:

1. Hay una convocatoria con `perfil_documentos`.
2. La convocatoria se rige por la Resolución 386: su fecha de expedición (o la de apertura, si no hay expedición) es **posterior** al 2026-10-28.
3. La modalidad de la postulación está cubierta por el perfil.

Si alguna falla, la lista queda vacía y la postulación sigue su curso sin documentos.

El único perfil definido es `vivienda_nueva_damnificados`. En feria-vivienda se aplica a la modalidad 1 (adquisición de vivienda nueva); este vínculo es un supuesto pendiente de confirmar.

## 2. Tabla de requisitos del perfil `vivienda_nueva_damnificados`

> **Provisional.** Los códigos `tipo` y los numerales se tomaron de una descripción del SVSH, no de su código. Antes de usar la app con postulaciones reales hay que igualarlos a los de `requirements.py`. En feria-vivienda el cambio es solo en la tabla `PERFILES`.

| `tipo` | Documento | Alcance | Se pide cuando | Obligatorio | Plazo |
|---|---|---|---|---|---|
| `identidad` | Registro civil (menor de 7 años), tarjeta de identidad (7 a 17) o cédula (18 o más) | cada persona | siempre | sí | no |
| `matrimonio_union` | Registro de matrimonio o declaración de unión marital | hogar | hay un integrante con parentesco cónyuge o compañero | sí | no |
| `ingresos_empleado` | Certificado laboral del empleador | cada persona | su ocupación es empleado | sí | 90 días, desde la apertura |
| `ingresos_independiente` | Soporte de ingresos como independiente | cada persona | su ocupación es independiente | sí | no |
| `folio_matricula` | Folio de matrícula inmobiliaria | hogar | siempre | sí | 30 días, desde la postulación |
| `soporte_dano` | Soporte del daño de la vivienda | hogar | siempre | sí | no |
| `acuerdo_pago` | Acuerdo de pago o soporte de financiación | hogar | siempre | sí | 90 días, desde la apertura |
| `certificado_residencia` | Certificado de residencia | hogar | siempre | sí | 90 días, desde la postulación |
| `autorizacion_datos` | Autorización de tratamiento de datos | hogar | siempre | sí | no |
| `certificado_sisben` | Certificado del Sisbén | hogar | el titular está en el Sisbén | no | no |
| `certificado_condicion` | Certificado de la condición especial | cada persona | declara alguna condición especial | no | no |
| `certificado_cesantias` | Certificado de cesantías | hogar | las cesantías son fuente de recursos | no | no |

Los tres últimos son soportes de puntaje: nunca bloquean.

En el SVSH es obligatorio el requisito que tiene numeral del artículo 2. En feria-vivienda la columna `numeral` está vacía a la espera de los valores reales y la obligatoriedad se guarda aparte (`obligatorio`).

## 3. Estado de cada requisito

| Estado | Significado |
|---|---|
| `pendiente` | No hay ningún documento vigente para ese requisito y esa persona |
| `sin_fecha` | El requisito tiene plazo y el documento no trae fecha de expedición |
| `vencido` | La fecha de expedición es anterior al límite del plazo |
| `adjunto` | Hay al menos un documento vigente que cumple |

Cálculo del plazo: un plazo de *N* días significa que el documento no puede haberse expedido más de *N* días antes de su fecha de referencia.

- `desde: apertura` → la referencia es la fecha de apertura de la convocatoria.
- `desde: postulacion` → la referencia es la fecha de la postulación, topada en la fecha de cierre de la convocatoria.

> Esta lectura del plazo ("no más de N días antes") es un supuesto de feria-vivienda. Si el SVSH lo calcula distinto, manda el SVSH.

Efecto: mientras un requisito obligatorio no esté `adjunto`, el SVSH rechaza el envío (422) y feria-vivienda no deja validar la postulación (aparece en `faltantes` con ruta `documentos.{tipo}.{persona}`).

## 4. Fuera de término

Un documento está fuera de término si su fecha de recepción, en hora de Bogotá, es posterior al día de cierre de la convocatoria. El día de cierre cuenta como a tiempo. Es solo una marca: se calcula al leer, no se guarda y no bloquea nada.

## 5. Reglas del archivo

| Regla | Valor |
|---|---|
| Tipos | PDF, JPEG y PNG, comprobados por los primeros bytes del contenido |
| Tamaño | máximo 10 MiB; no vacío |
| Nombre | 1 a 255 caracteres, sin separadores de ruta ni caracteres de control |
| `expedido_en` | fecha real `YYYY-MM-DD`, no futura, año 1900 o posterior |
| Tope | 60 documentos vigentes por postulación |

Códigos de respuesta: 415 tipo o contenido no válido, 413 demasiado grande, 422 datos no válidos, 409 postulación ya validada o tope alcanzado.

Diferencia de transporte: el SVSH recibe el archivo en el cuerpo de la petición; feria-vivienda entrega una URL prefirmada de S3 (solo creación, con tipo y tamaño firmados) y comprueba el contenido en un segundo paso, antes de contar el documento.

## 6. Registro de cada documento

Mismos nombres que `bronze_app.documento`:

| Campo | Contenido |
|---|---|
| `id_documento` | UUID |
| `tipo` | código de la tabla de la sección 2 |
| `persona` | número de documento de la persona, o `hogar` (propio de feria-vivienda; el SVSH no tiene este campo en la descripción recibida) |
| `nombre` | nombre original del archivo |
| `mime`, `bytes`, `sha256` | tipo, tamaño y huella del contenido guardado |
| `expedido_en` | fecha de expedición o `null` |
| `recibido_en` | la pone el servidor, ISO 8601 con desplazamiento -05:00 |
| `actor` | correo del funcionario, o `ciudadano` |
| `origen` | `funcionario` o `publico` |
| `retirado_en`, `retirado_por` | solo si se retiró; el registro y el archivo se conservan |

Equivalencia con el flujo de eventos del SVSH: un registro confirmado es un evento `accion = 'subir'`; si tiene `retirado_en`, le sigue un evento `accion = 'retirar'`.

Ni el SVSH ni feria-vivienda tienen aprobación o rechazo **por documento**.

## 7. Quién accede

| | feria-vivienda | SVSH |
|---|---|---|
| Funcionario | sube, ve y retira en cualquier postulación sin validar; cada apertura de un archivo queda registrada | `application:manage` |
| Ciudadano | sube y ve el estado de la lista solo en la postulación que acaba de crear, durante una hora; no puede abrir archivos | solo sus postulaciones, antes de enviarlas, en sesión de 30 minutos |

## 8. Formato de exportación

`scripts/exportar-postulaciones-svsh.mjs` escribe un archivo JSON por postulación:

```json
{
  "esquema": "feria-vivienda.postulacion/v1",
  "id": "uuid",
  "radicado": "PSE-000123",
  "estado": "sin_validar",
  "origen": "publico",
  "fecha_postulacion": "2026-11-20",
  "convocatoria": { "nombre": "...", "expedicion": "2026-11-02", "apertura": "2026-11-10", "cierre": "2026-12-10", "perfil_documentos": "vivienda_nueva_damnificados" },
  "solicitante": { },
  "hogar": { "integrantes": [ ] },
  "postulacion": { "modalidad": "1" },
  "validacion": null,
  "documentos": [
    { "id_documento": "uuid", "tipo": "identidad", "persona": "1144555666", "nombre": "cedula.pdf", "mime": "application/pdf", "bytes": 120034, "sha256": "…", "expedido_en": null, "recibido_en": "2026-11-20T10:00:00-05:00", "actor": "ciudadano", "origen": "publico", "retirado_en": null, "key": "postulaciones/{id}/documentos/{uuid}.pdf" }
  ]
}
```

`key` es la llave del objeto en el bucket privado de S3. Los archivos no viajan en el JSON: quien importe los copia del bucket y comprueba el `sha256`. Las postulaciones de cuentas de prueba (serie PSE-020001) no se exportan.
