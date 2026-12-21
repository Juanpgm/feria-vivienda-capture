# Contrato de documentos

Reglas que cumplen por igual feria-vivienda y el SVSH para los documentos de una postulación. Fuente normativa: Resolución F.E.V. 4244.0.9.10.386-2026, artículo 2 (numerales 1 a 9) y artículo 4, parágrafo 2.

En feria-vivienda viven en `src/modules/postulacion/domain/requisitos.ts` y `documento.ts`. En el SVSH, en `backend/app/intake/requirements.py` y `documents.py`.

## 1. Cuándo se exigen documentos

Se exigen cuando se cumplen las tres condiciones:

1. Hay una convocatoria con `perfil_documentos`.
2. La convocatoria se rige por la Resolución 386: su fecha de expedición (o la de apertura, si no hay expedición) es **posterior** al 2026-10-28.
3. La modalidad de la postulación está cubierta por el perfil.

Si alguna falla, la lista queda vacía y la postulación sigue su curso sin documentos.

Mientras no haya convocatoria guardada, feria-vivienda ofrece igual la lista del perfil (modalidad 1): sin fechas ni plazos, sin exigir nada y como último paso opcional del formulario. Guardar una convocatoria la reemplaza.

En feria-vivienda la convocatoria tiene además el interruptor `exigir_documentos`, encendido cuando no hay convocatoria guardada (una guardada trae su propio valor). Apagado, los documentos se reciben y se muestran en la lista, pero un requisito pendiente no impide validar. Encendido, aplica el efecto de la sección 3.

El único perfil definido es `vivienda_nueva_damnificados`. En feria-vivienda se aplica a la modalidad 1 (adquisición de vivienda nueva); este vínculo es un supuesto pendiente de confirmar.

## 2. Requisitos del perfil `vivienda_nueva_damnificados`

Tomados de `backend/app/intake/requirements.py` del SVSH (`requirements_for`). feria-vivienda los replica en `src/modules/postulacion/domain/requisitos.ts` con los mismos códigos, numerales, tipos de documento y plazos.

Cómo funciona el modelo:

- Un **requisito** (`codigo`) se cumple con **cualquiera de sus opciones**. Cada opción es un tipo de documento (`tipo`), con su propio plazo.
- Un documento se asocia a los requisitos solo por su `tipo`. Un mismo documento puede cumplir dos requisitos: la carta de asignación del subsidio familiar cumple el vínculo conyugal y los recursos.
- La persona va dentro del código: `cedula_miembro_<llave>`. La llave es el número de documento del integrante si tiene de 3 a 15 dígitos y no se repite; si no, `pos<N>` con su posición en el hogar. No hay campo `persona` en el registro del documento.
- En el SVSH es obligatorio el requisito que tiene numeral del artículo 2. En feria-vivienda es obligatorio todo lo que aparece en la lista (ver "Soportes de lo declarado").

### Mínimos: se piden siempre o por la composición del hogar

| Numeral | `codigo` | Se pide cuando | Opciones (`tipo`) | Plazo |
|---|---|---|---|---|
| 1 | `vinculo_matrimonial` | hay cónyuge en el hogar y el titular es casado | `registro_matrimonio`, `carta_asignacion_sfv` | no |
| 2 | `union_marital` | hay cónyuge en el hogar y el titular no es casado | `declaracion_union_marital`, `carta_asignacion_sfv` | no |
| 3 | `cedula_titular` | siempre | `cedula_titular` | no |
| 3 | `cedula_miembro_<llave>` | por cada integrante; la etiqueta cambia con la edad (registro civil hasta 6 años, tarjeta de identidad de 7 a 17, cédula desde 18) | el mismo código | no |
| 4 | `certificacion_laboral_titular`, `certificacion_laboral_miembro_<llave>` | la persona es empleada | el mismo código | 90 días, apertura |
| 4 | `declaracion_ingresos_titular`, `declaracion_ingresos_miembro_<llave>` | la persona es independiente | el mismo código | no |
| 5 | `propiedad_inmueble_afectado` | siempre | `folio_matricula` (30 días, postulación), `prueba_posesion` | por opción |
| 6 | `afectacion_sismo` | siempre | `registro_damnificados`, `orden_demolicion` | no |
| 7 | `recursos_vivienda` | siempre | `carta_asignacion_sfv`, `certificado_ahorro_programado`, `certificacion_credito`, `constancia_cuota_inicial`, `soporte_fondo_milagro`, `acuerdo_pago` (90 días, apertura) | por opción |
| 8 | `certificado_vecindad` | siempre | `certificado_vecindad` | 90 días, postulación |
| 9 | `autorizacion_datos` | siempre | `autorizacion_datos` | no |

### Soportes de lo declarado (sin numeral)

Se piden solo a la persona que declara la condición. Si nadie la declara, no aparecen.

| Declara | `tipo` del titular |
|---|---|
| Sisbén, grupo A a D (solo titular) | `certificado_sisben` |
| Persona con discapacidad | `certificado_discapacidad` |
| Víctima del conflicto (incluye desplazamiento) | `certificado_victima_conflicto` |
| Mujer víctima de violencia de género | `soporte_violencia_genero` |
| Campesino | `soporte_poblacion_campesina` |
| Desmovilizado | `certificado_reincorporado` |
| Reciclador de oficio | `certificado_reciclador` |
| Docente oficial | `certificado_vinculacion_oficial` |
| Empleado público o trabajador oficial | `certificado_vinculacion_distrito` |
| Sector de la salud | `certificado_servidor_salud` |
| Miembro de JAL | `certificado_junta_local` |
| Miembro de JAC | `certificado_junta_comunal` |
| Fuerza Pública o veterano | `certificado_fuerza_publica` |
| Deportista de alto rendimiento | `certificado_deportista` |
| Madre o padre comunitario, o cuidador | `certificado_madre_comunitaria` o `soporte_cuidador_discapacidad` |
| Cesantías con valor (hogar) | `certificado_cesantias` |

Cuando quien declara es un integrante, el `tipo` lleva su llave: `certificado_discapacidad_miembro_<llave>`.

**Diferencia de regla con el SVSH (decisión de la Secretaría, 2026-12-20):** en feria-vivienda estos soportes son **obligatorios** cuando se declara la condición y bloquean la validación. En el SVSH son opcionales (solo puntaje) y se preguntan únicamente del titular. Los tipos con `_miembro_` no existen en el SVSH.

Las condiciones del formato sin soporte definido no piden documento: indígena, afrocolombiano, cabeza de hogar, adulto mayor, reubicado por alto riesgo, LGBTI, Rrom y población joven. Ninguna norma recibida nombra un documento para ellas.

### Diferencias de feria-vivienda, por los datos que captura su formato

| Tema | SVSH | feria-vivienda |
|---|---|---|
| Numerales 1 y 2 | dos requisitos, según el estado civil del titular | un requisito, `vinculo_conyugal` (numeral 1), que acepta `registro_matrimonio`, `declaracion_union_marital` o `carta_asignacion_sfv`. El formato tiene una sola respuesta para "casado o unión marital". Los `tipo` de documento son los mismos |
| Cónyuge | integrante con parentesco `spouse` | integrante con parentesco `conyuge` ("cónyuge o compañero(a)") |
| Ocupación | `employee`, `self_employed` | `empleado`, `independiente` |
| Sisbén | `titular.categoria_sisben` en A, B, C o D | `solicitante.sisben` es sí y `sisben_grupo` en A, B, C o D |
| Condiciones | preguntas sí/no en `condiciones_titular`; soporte opcional | `condiciones_especiales` de cada persona; soporte obligatorio para quien la declara. Correspondencia en `SOPORTES` de `requisitos.ts` |
| Madre comunitaria y cuidador | dos condiciones, dos soportes | una sola condición del formato: el requisito `certificado_madre_comunitaria` acepta también `soporte_cuidador_discapacidad` |
| Cesantías | `recursos.cesantias` mayor que cero | `postulacion.recursos.cesantias.valor` mayor que cero |

Por estas diferencias los **códigos de requisito** de una postulación pueden no coincidir uno a uno (`vinculo_conyugal`). Los **tipos de documento** sí coinciden siempre, y son lo único que se guarda: el SVSH puede recalcular su lista con los documentos importados.

## 3. Estado de cada requisito

| Estado | Significado |
|---|---|
| `pendiente` | No hay ningún documento vigente de ninguna de las opciones del requisito |
| `sin_fecha` | La opción tiene plazo y el documento no trae fecha de expedición |
| `vencido` | La fecha de expedición es anterior al límite del plazo |
| `adjunto` | Hay al menos un documento vigente que cumple |

Con varios documentos gana el mejor estado, en este orden: `adjunto`, `sin_fecha`, `vencido` (`STATUS_PRIORITY`).

Cálculo del plazo: un plazo de *N* días significa que el documento no puede haberse expedido más de *N* días antes de su fecha de referencia.

- `referencia: apertura` → la referencia es la fecha de apertura de la convocatoria.
- `referencia: postulacion` → la referencia es la fecha de la postulación, topada en la fecha de cierre de la convocatoria.

Es el cálculo de `_document_status`: vencido si `(referencia - expedido_en).days > max_dias`.

Efecto: mientras un requisito obligatorio no esté `adjunto`, el SVSH rechaza el envío (422) y feria-vivienda no deja validar la postulación (aparece en `faltantes` con ruta `documentos.{codigo}`, la misma de `submission_problems`).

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
| `tipo` | tipo de documento de la sección 2 (`tipo_documento` en el SVSH); incluye a la persona cuando aplica |
| `nombre` | nombre original del archivo |
| `mime`, `bytes`, `sha256` | tipo, tamaño y huella del contenido guardado |
| `expedido_en` | fecha de expedición o `null` |
| `recibido_en` | la pone el servidor, ISO 8601 con desplazamiento -05:00 |
| `actor` | correo del funcionario, o `ciudadano` |
| `origen` | `funcionario` o `publico` |
| `revision` | `null`, o la última decisión de un administrador sobre este documento: `estado` (`validado` o `rechazado`), `motivo` (obligatorio y de 100 a 1000 caracteres si fue rechazado), `por` (correo) y `en` (ISO 8601). Rechazar no quita el documento ni cambia la lista de requisitos |
| `retirado_en`, `retirado_por` | solo en registros anteriores al 2026-12-20, cuando retirar conservaba el registro y el archivo. Hoy eliminar un documento borra el registro y el archivo de S3 (ver más abajo) |

Equivalencia con el flujo de eventos del SVSH: un registro confirmado es un evento `accion = 'subir'`; si tiene `retirado_en` (registros anteriores a 2026-12-20), le sigue un evento `accion = 'retirar'`.

**Eliminar y reemplazar (desde 2026-12-20).** Un funcionario puede eliminar un documento, o reemplazarlo por otro archivo, siempre tras una advertencia de confirmación. Eliminar es definitivo: el archivo sale de S3 y el registro sale de la postulación, por lo que ya no aparece en la exportación ni cuenta para los requisitos. Queda constancia en el historial de la postulación (`tipo = documento`, `accion = eliminar` o `reemplazar`, con el tipo, el nombre y el SHA-256 del archivo, quién lo hizo y cuándo). En un reemplazo el archivo nuevo se recibe y se comprueba primero, y solo entonces se elimina el anterior. Un documento rechazado no se elimina por el solo hecho de serlo.

Aprobación o rechazo **por documento**: solo feria-vivienda lo tiene (campo `revision`). El SVSH no, y quien importe puede ignorarlo.

## 7. Quién accede

| | feria-vivienda | SVSH |
|---|---|---|
| Funcionario | sube, ve, reemplaza y elimina en cualquier postulación sin validar; cada apertura de un archivo queda registrada. Solo un administrador o superadministrador valida o rechaza un documento | `application:manage` |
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
    { "id_documento": "uuid", "tipo": "cedula_titular", "nombre": "cedula.pdf", "mime": "application/pdf", "bytes": 120034, "sha256": "…", "expedido_en": null, "recibido_en": "2026-11-20T10:00:00-05:00", "actor": "ciudadano", "origen": "publico", "retirado_en": null, "revision": null, "key": "postulaciones/{id}/documentos/{uuid}.pdf" }
  ]
}
```

`key` es la llave del objeto en el bucket privado de S3. Los archivos no viajan en el JSON: quien importe los copia del bucket y comprueba el `sha256`. Las postulaciones de cuentas de prueba (serie PSE-020001) no se exportan.
