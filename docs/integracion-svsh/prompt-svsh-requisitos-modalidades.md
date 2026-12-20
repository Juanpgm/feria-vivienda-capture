# Prompt para el repositorio del SVSH: documentos exigidos por modalidad

Copia este texto en una sesión de trabajo abierta en el repositorio SVSH-SUBSIDIOS-SI. Adjunta `contrato-documentos.md` de esta misma carpeta y los PDF de las resoluciones que apliquen.

---

Necesito completar la lista de documentos exigidos para todas las modalidades de subsidio, no solo para vivienda nueva de damnificados, y dejarla en un formato que también pueda usar otra aplicación de la Secretaría (feria-vivienda).

## Contexto

Hoy `requirements_for` solo conoce el perfil `vivienda_nueva_damnificados`. Una convocatoria sin perfil no pide ningún documento. Eso deja sin lista de chequeo a las demás modalidades: vivienda usada, construcción en sitio propio, arrendamiento, mejoramiento, legalización de títulos, inquilinato para adulto mayor, leasing habitacional, transferencia del derecho real de dominio y deudores del FEV o de la SVSH.

feria-vivienda captura postulaciones en campo y aplica las mismas reglas de documentos que este sistema. Allá la lista es una tabla de datos; quiero que la de aquí se pueda copiar a esa tabla sin reinterpretarla. El contrato adjunto describe los estados, los plazos y las reglas de archivo que ya compartimos.

## Qué necesito

1. **Lo que ya existe no cambia.** El perfil `vivienda_nueva_damnificados` de `backend/app/intake/requirements.py` ya está replicado allá tal cual (sección 2 del contrato adjunto). Úsalo como modelo de forma.
2. **Después, las modalidades que faltan.** Para cada una, la lista de documentos con su fundamento.

## La regla más importante

No inventes requisitos. Cada fila debe salir de un texto normativo que puedas citar: resolución, artículo y numeral. Los textos de las resoluciones están como PDF escaneado en `context/` y hay paráfrasis en `odd/tasks/score-386-documents.md` y `database_management/docs/04-data-model-v2.md`.

Si para una modalidad no encuentras el texto que define sus documentos, dilo así: "sin fuente". Una modalidad sin lista es un resultado válido y útil; una lista plausible pero sin respaldo le haría rechazar postulaciones a la Secretaría por documentos que nadie exige.

## Formato de entrega

Una tabla por perfil, con estas columnas:

| Columna | Contenido |
|---|---|
| `codigo` | código estable del requisito, en minúsculas con guion bajo |
| `etiqueta` | nombre del requisito como lo ve la persona |
| `numeral` | resolución, artículo y numeral que lo exige; vacío si es solo soporte de puntaje |
| `opciones` | tipos de documento que lo cumplen (`tipo`, etiqueta, `max_dias`, `referencia`); reutiliza los `tipo` existentes cuando el documento sea el mismo |
| `condicion` | cuándo se pide, en palabras y en términos de las respuestas del formulario |

La misma forma de `Requirement` y `Option` de `requirements.py`.

Y aparte:

- Qué modalidades cubre cada perfil.
- Las preguntas del formulario de las que depende cada condición, para saber si feria-vivienda ya las hace.
- La lista de modalidades "sin fuente".

## Alcance

Esto es investigación y propuesta. No cambies `requirements.py` ni los perfiles todavía: primero quiero revisar las tablas con la Secretaría. Cuando estén aprobadas, el cambio en este repositorio y la copia a feria-vivienda se hacen por separado.
