# Integración feria-vivienda ↔ SVSH

Dos sistemas reciben postulaciones a subsidios de vivienda de la Alcaldía de Cali:

| | feria-vivienda (este repositorio) | SVSH-SUBSIDIOS-SI |
|---|---|---|
| Papel | Captura en campo y por QR; validación por funcionario; impresión del formato oficial | Sistema definitivo: convocatorias, puntaje, estados, analítica |
| Tecnología | Next.js, Firestore, S3 | FastAPI, PostgreSQL (medallion), React |
| Postulante | Sin cuenta, entra con un QR vigente | Sin cuenta, entra con un código por correo |

La decisión es no duplicar: cada sistema conserva lo que hace mejor y ambos comparten **los mismos nombres y reglas para los documentos**, de modo que las postulaciones capturadas aquí se puedan cargar en el SVSH sin traducir.

## Qué hay en esta carpeta

| Archivo | Para qué sirve |
|---|---|
| `modelo-armonizado.md` | Correspondencia de campos, modalidades y estados entre los dos sistemas |
| `contrato-documentos.md` | Reglas de los documentos (tipos, archivo, estados, plazos) y formato de exportación |
| `prompt-feria-vivienda.md` | Contexto de este sistema, para pegar en una sesión de trabajo en el repositorio del SVSH |
| `prompt-svsh-importar-postulaciones.md` | Prompt para construir en el SVSH la importación de postulaciones y documentos de esta app |
| `prompt-svsh-requisitos-modalidades.md` | Prompt para que el SVSH defina los documentos de las modalidades que faltan, en el formato que esta app consume |

## Estado

- Hecho aquí: lista de documentos de la Resolución 386-2026 para el perfil `vivienda_nueva_damnificados`, carga por persona, estados, plazos, marca de fuera de término y bloqueo de la validación.
- Los códigos de requisito, los tipos de documento, los numerales y los plazos son los de `backend/app/intake/requirements.py` del SVSH (contrastados el 2026-12-20). Las diferencias que quedan, por los datos que captura el formato de esta app, están en `contrato-documentos.md`, sección 2.
- No hay sincronización en línea. El intercambio es por exportación (`scripts/exportar-postulaciones-svsh.mjs`).
