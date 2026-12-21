# Modelo armonizado

Correspondencia entre el registro de feria-vivienda (colección `postulantes_subsidios_emergencia`) y las secciones de una postulación del SVSH.

Del SVSH solo se conoce lo descrito en su documento de contexto (`prompt-sistema-postulaciones.md`). Donde ese documento no nombra el campo exacto, la columna del SVSH dice "por confirmar": no se inventan nombres.

## 1. Titular

| feria-vivienda (`solicitante.*`) | SVSH | Nota |
|---|---|---|
| `nombre_completo` | `nombre_completo` | Un solo campo de mínimo dos palabras, igual que en el SVSH. Las postulaciones guardadas antes del cambio traen además `nombres` y `apellidos` separados: al importar, usar `nombre_completo`. |
| `tipo_documento` (`cc`, `ce`) | CC o ME | **Diferencia:** el SVSH acepta CC y ME; aquí el titular es CC o CE. La cédula de extranjería no tiene equivalente descrito |
| `numero_documento` | documento, 3 a 15 dígitos | Aquí se normaliza y es la llave: una postulación por documento |
| `fecha_nacimiento` | fecha de nacimiento | Igual |
| `genero` (`cis_masculino`, `cis_femenino`, `transgenero`, `otro`) | sexo | **Diferencia de concepto:** aquí es identidad de género del formato oficial; el SVSH pide sexo. Requiere regla de conversión acordada |
| `sisben`, `sisben_grupo` (A a D), `sisben_subgrupo` | `titular.categoria_sisben` | El grupo A a D alimenta el componente B1 del puntaje. Sin Sisbén = ninguno |
| `direccion`, `direccion_norm`, `direccion_catastral`, `codigo_division`, `id_barrio_vereda`, `latitud`, `longitud` | dirección; sección `ubicacion` que el servidor agrega al enviar | Aquí la ubicación ya viene resuelta por el geocodificador de la Alcaldía |
| `anios_residencia` | años de residencia (componente B7) | Campo del SVSH por confirmar |
| `condiciones_especiales[]` (24 códigos) | 13 condiciones sí/no | Ver sección 3 |
| `ingreso_mensual`, `ocupacion`, `empresa` | ocupación e ingresos | Campos del SVSH por confirmar |
| `telefono`, `correo`, `notificacion_electronica` | por confirmar | El SVSH usa el correo para el código de acceso |
| `lugar_expedicion`, `fecha_expedicion`, `lugar_nacimiento`, `estrato`, `caja_compensacion` | sin equivalente descrito | Propios del formato oficial v10 |

## 2. Hogar

| feria-vivienda (`hogar.integrantes[]`) | SVSH (fila de miembro) | Nota |
|---|---|---|
| `nombres_apellidos` | nombre completo | Igual |
| `tipo_documento` (`cc`, `ce`, `rc`, `ti`, `me`), `numero_documento` | documento | Aquí el tipo debe corresponder a la edad |
| `fecha_nacimiento` | fecha de nacimiento | Igual |
| `parentesco` (14 códigos) | parentesco (obligatorio) | Catálogo del SVSH por confirmar |
| `estado_civil` | estado civil | Catálogo por confirmar |
| `ocupacion` | ocupación | Catálogo por confirmar |
| `ingresos` | ingresos | Pesos enteros |
| `identidad_genero` | sexo | Misma diferencia de concepto que en el titular |
| `condiciones_especiales[]` | sin equivalente por miembro descrito | |

Límites: aquí máximo 10 integrantes (filas del formato); en el SVSH, 30. Aquí una persona solo puede estar en una postulación; en el SVSH un ciudadano puede crear hasta 5.

Tamaño del hogar para el puntaje (B2): `hogar.personas` ya cuenta al titular.

## 3. Condiciones

El SVSH hace 13 preguntas sí/no (5 de ellas propias de la Resolución 386). Aquí hay una lista de selección múltiple de 24 condiciones del formato oficial, para el titular y para cada integrante.

No se conoce la lista de las 13 preguntas, así que la conversión queda **pendiente**: hace falta la tabla "pregunta del SVSH ← condiciones de feria-vivienda que la responden". Varias condiciones de aquí (por ejemplo docente oficial o miembro de JAC) probablemente no respondan ninguna pregunta del SVSH.

## 4. Recursos

| feria-vivienda (`postulacion.recursos.*`) | SVSH | Nota |
|---|---|---|
| `ahorro_programado.valor`, `cesantias.valor`, `creditos.valor`, `otros.valor`, `aportes_gubernamentales.valor` | cuatro montos de recursos | Los nombres de los cuatro montos están por confirmar |
| `subsidio_familiar` (`valor`, `entidad`, `resolucion`) | `recursos.subsidio_otra_entidad` | Solo se exige en convocatorias de la 386 |
| `total_aportes` | calculado | |

## 5. Modalidades

| feria-vivienda | SVSH |
|---|---|
| 1 Adquisición de vivienda nueva | perfil `vivienda_nueva_damnificados` (supuesto) |
| 2 Adquisición de vivienda usada | sin perfil de documentos |
| 3 Construcción en sitio propio | sin perfil |
| 4 Arrendamiento | sin perfil |
| 5 Mejoramiento de vivienda | sin perfil |
| 6 Legalización de títulos | sin perfil |
| 7 Inquilinato para adulto mayor | sin perfil |
| 8 Leasing habitacional | sin perfil |
| 9 Transferencia del derecho real de dominio | sin perfil |
| 10 Deudores del FEV o de la SVSH | sin perfil |

En el SVSH la modalidad se elige entre las que ofrece la convocatoria; sus códigos están por confirmar. Para cubrir "todas las modalidades" falta el texto oficial de requisitos de cada una: ver `prompt-svsh-requisitos-modalidades.md`.

## 6. Convocatoria

| feria-vivienda | SVSH |
|---|---|
| Una sola convocatoria activa en `configuracion/postulaciones.convocatoria`: `nombre`, `expedicion`, `apertura`, `cierre`, `perfil_documentos` | Convocatorias completas (`call:manage`), con modalidades ofrecidas |

Aquí la convocatoria solo sirve para calcular plazos y decidir si se piden documentos. Las postulaciones no guardan a qué convocatoria pertenecen; al exportar se adjunta la activa en ese momento.

## 7. Estados

| feria-vivienda | SVSH | Nota |
|---|---|---|
| `sin_validar` con `faltantes` | borrador sin enviar | Aún no cumple para envío |
| `sin_validar` sin `faltantes` | listo para enviar | |
| `valido` (firmado por un funcionario, con código `VAL-…`) | enviada → `registered` | La validación de aquí equivale al envío más la verificación de cédula por funcionario |
| no existen | `in_process`, `assigned`, `denied`, `invalid`, `extension`, `validity_extension`, `disbursed`, `resigned`, `revoked`, `expired`, `cancelled` | Son del SVSH; aquí no se replican |

La captura hecha por un funcionario en el SVSH cuenta como cédula verificada. Aquí todas las postulaciones `valido` fueron revisadas por un funcionario, con las fotos del documento a la vista.

## 8. Lo que cada sistema tiene y el otro no

| Solo en feria-vivienda | Solo en el SVSH |
|---|---|
| Fotos del documento del titular y firma manuscrita | Puntaje (Resoluciones 386-2026 y 136-2024) |
| Constancia de validación firmada por el funcionario | Convocatorias con modalidades |
| Impresión en el formato oficial v10 | Estados posteriores a la asignación |
| Acceso por QR con vigencia y anulación | Sesión de ciudadano por correo |
| Ubicación geocodificada | Guardado por secciones con control de versión |
