# Registro de uso de IA

Herramienta: Claude Code (modelo Claude Opus 5.5), dentro de VS Code.
Regla de trabajo: Ignacio decide; la IA propone y ejecuta. Cada etapa parte con un plan que Ignacio aprueba.

---

## 2026-12-19 — Revisión inicial y Etapa 1 (Base)

**Qué se pidió**
- Leer CLAUDE.md y todos los archivos de `docs/`, señalar contradicciones y proponer el plan de la etapa 1.
- Ejecutar la etapa 1 una vez aprobado el plan.

**Qué generó la IA**
- Lista de inconsistencias entre CLAUDE.md y `docs/`:
  - `USO_IA.md` estaba dentro de `docs/`, que es de solo lectura → **Ignacio lo corrigió**: ahora va en la raíz.
  - Nombre real del enunciado (`enunciado.txt.txt`) y carpeta `docs/codigos_n231/`, que no figuraba.
  - "Fechas sin hora" vs. la regla de 24 horas (R2) y `fecha_hora` de las solicitudes → se resolvió con un reloj de dos métodos: `today()` y `now()`.
  - Pendientes para etapas siguientes: si una unidad se puede usar el mismo día que vence, las unidades que ya vienen `reservada` sin hora de reserva y las solicitudes con `cantidad` > 1.
- Código de la etapa 1: `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/domain/calendarDate.ts`, `src/clock.ts`, `src/infrastructure/loaders/` (lector CSV, esquemas Zod, carga y validación cruzada con la Norma 231), `src/main.ts` provisional y 26 pruebas en `tests/unit/`.

**Qué decidió o verificó Ignacio**
- Movió el registro de uso de IA a la raíz (`USO_IA.md`).
- Aprobó el plan de la etapa 1 (raíz del proyecto en `Banco_Sangre/`; `better-sqlite3` con plan B `node:sqlite` si fallaba la instalación; `.gitignore` aunque Git no está instalado).
- **Decidió la regla del día de vencimiento:** una unidad se puede usar el mismo día que vence, siempre que no haya pasado la hora de vencimiento. La IA revisó los datos: no hay hora de vencimiento (solo fecha de extracción). Por eso se aplica como "usable hasta el final del día de vencimiento; vencida si hoy > vence".
- Verificado: `better-sqlite3` se instaló y funciona en Node 26, así que no hizo falta el plan B. `npm run typecheck` sin errores y `npm test` con 26/26 pruebas en verde.

---

## 2026-12-19 — Etapa 2 (Dominio: R1–R4, CA1–CA4)

**Qué se pidió**
- Implementar vencimiento (R1), estados (R2), compatibilidad (R3) y selección (R4) con pruebas CA1–CA4. Ignacio autorizó hacer toda la etapa sin consultas intermedias, con un informe detallado al final.

**Qué generó la IA**
- `src/domain/types.ts`: grupos, componentes y estados movidos al dominio (antes estaban en infraestructura).
- `src/domain/expiry.ts` (R1 + decisión 2), `unitState.ts` (R2, incluida la regla de 24 h como función pura), `compatibility.ts` (R3), `selection.ts` (R4: niveles 1/2/3, desempate por vencimiento y luego por id; devuelve elegidas, faltantes, ranking y vencidas).
- Pruebas: `tests/acceptance/ca1-ca4.test.ts`, que lee `docs/ejemplos_aceptacion.json`, y pruebas unitarias de cada módulo. La tabla de compatibilidad 8×8 está escrita a mano desde el enunciado. En total: 53/53 pruebas en verde.
- Comprobación de que las pruebas detectan errores: se cambió a propósito la regla de vencimiento (`>` por `>=`) y el orden de niveles. Fallaron 3 y 4 pruebas respectivamente, y después se restauró el código.

**Decisiones tomadas por la IA dentro de lo autorizado (para revisión de Ignacio)**
- Reserva vencida al cumplir exactamente 24 h (`>= 24 h`).
- `reservada → disponible` se acepta como transición válida; en la etapa 3 solo la usará la regla de 24 h.
- Desempate final por `unidad_id` cuando nivel y vencimiento son iguales, para que el resultado sea siempre el mismo.
- La selección solo acepta glóbulos rojos; otros componentes lanzan un error porque están fuera de alcance.
- Las vencidas que se informan son solo las candidatas evaluadas (mismo componente, disponibles y compatibles), siguiendo "se descarta al evaluarla".

**Qué decidió o verificó Ignacio**
- (pendiente de revisión)

---

## 2026-12-19 — Etapa 3 (Reservas: R5, R6, CA5, CA6, concurrencia)

**Qué se pidió**
- Decisiones de Ignacio antes de la etapa:
  - Pedidos que no se pueden cumplir completos: se rechazan con el motivo y quedan **en espera** para que el encargado decida.
  - Toda reserva va ligada a un ID. Si las del CSV no lo tienen, se cancelan al pasar el día.
  - Un pedido repetido sigue la decisión 4.
- Ignacio aprobó el plan de la IA: la respuesta dice "rechazada" + motivo (para cumplir CA3) y por dentro la solicitud queda `en_espera`. El encargado puede reintentar, aceptar parcial o cancelar.

**Qué generó la IA**
- Revisión de datos: `unidades.csv` no trae ID de solicitud ni hora de reserva. Hay 14 unidades `reservada` y ninguna está vencida.
- `src/infrastructure/db.ts` (esquema SQLite con restricciones), `store.ts` (repositorio y UPDATE condicional), `seed.ts` (carga inicial; reservas del CSV con origen `carga_inicial`).
- `src/application/`: `refreshInventory.ts` (vencimiento lazy), `transaction.ts`, `requests.ts` (solicitar, reintentar, aceptar parcial, cancelar, consultar, cola en espera), `units.ts` (registrar donación, transfundir, descartar, consultar), `errors.ts`.
- Pruebas: CA3 de punta a punta, CA5, CA6, casos de uso, restricciones de la base de datos, carga real, las 40 solicitudes reales y concurrencia con hilos en paralelo. Total: 89/89.
- `src/main.ts`: demo que procesa `solicitudes.jsonl`.

**Errores que encontraron las pruebas (corregidos)**
- Al rechazar la transfusión de una unidad vencida, el error deshacía también el descarte, y la unidad quedaba "reservada". Se corrigió con `enTransaccion`: los rechazos de negocio conservan el mantenimiento y los errores inesperados deshacen todo.

**Comprobación de las pruebas de concurrencia**
- Se quitaron a propósito el candado IMMEDIATE y la verificación de "1 fila". Fallaron las 3 pruebas de concurrencia (aparece "database is locked" y la conexión B pudo reservar una unidad ya tomada). Se restauró el código y la suite pasó 5 veces seguidas.

**Decisiones tomadas por la IA dentro de lo autorizado (para revisión de Ignacio)**
- `fecha_hora` no cuenta para decidir si un pedido repetido es "el mismo": es la hora del envío.
- Una solicitud cuyas reservas vencen sin usarse pasa a `expirada`; el encargado no la ve en su cola.
- Una solicitud de plaquetas o plasma queda `rechazada` (no en espera), porque nunca se podría cumplir: está fuera de alcance.
- No se registra una donación ya vencida ni una con fecha futura.

**Qué decidió o verificó Ignacio**
- Decisiones 3, 8 y 9 (ver CLAUDE.md) y el plan de la etapa 3.

---

## 2026-12-19 — Etapas 4 (Alertas y donantes) y 5 (API + Swagger)

**Qué se pidió**
- Plan de la etapa 4 y una forma de ver el avance en el navegador. Ignacio eligió la opción A (adelantar la API con Swagger UI) y aceptó las recomendaciones de la IA:
  - las reservadas también generan alerta de vencimiento;
  - "bajo umbral" es estrictamente menor;
  - se convoca solo a donantes del grupo en alerta;
  - como extra, la alerta de stock muestra la demanda en espera.

**Qué generó la IA**
- Vista previa con los datos reales antes de planificar: 6 de 8 grupos bajo su umbral, 14 unidades por vencer y donantes elegibles por grupo.
- Etapa 4: `src/domain/alerts.ts`, `src/domain/donors.ts`, tabla `donors` y su carga, `src/application/alerts.ts`. Pruebas: CA4 completo con la alerta real, CA7 (solo D-10 y D-11, verificados contra el CSV), casos límite y datos reales.
- Etapa 5: `src/api/` (Fastify, esquemas Zod que validan y además generan Swagger, errores de negocio traducidos a 400/404/409/422, rutas de demo para adelantar el reloj y cargar las solicitudes de docs/) y `src/server.ts`. Pruebas de la API con `app.inject`.
- Total: 114/114 pruebas. Se comprobó el servidor real (`/salud`, `/docs`, `/alertas`, pedido de 30 O-).

**Errores que encontraron las pruebas (corregidos)**
- `transfundir` respondía distinto según si el mantenimiento lazy había corrido en esa llamada o en una anterior: daba un 409 genérico en vez de "reserva vencida" o "unidad vencida". Ahora decide mirando el estado guardado, así que la respuesta no depende de cuándo se evaluó.
- Una prueba de la API decía comprobar el código 422 pero no lo hacía. Se reescribió.

**Comprobación de las pruebas**
- Se cambiaron a propósito `< umbral` por `<=` y `>= 90 días` por `> 90`: fallaron 3 pruebas. Se restauró el código.

**Decisiones tomadas por la IA dentro de lo autorizado (para revisión de Ignacio)**
- Códigos HTTP: 201 al crear una solicitud (aunque quede rechazada: el cuerpo dice el resultado), 200 si es repetida, 409 para conflictos y 422 para reglas de negocio (unidad vencida, reserva vencida, sin unidades).
- En la API, `fecha_hora` es opcional: si falta, se toma del reloj.
- `?grupo=O+` escrito a mano en la URL funciona (el "+" llega como espacio y se corrige).
- El servidor usa el reloj de demo (16-12) por defecto; con `RELOJ=sistema` usa la fecha real y las rutas de demo no existen.

**Qué decidió o verificó Ignacio**
- Plan de la etapa 4, opción A para la visualización.

---

## 2026-12-19 — Etapa 6 (Cierre)

**Qué se pidió**
- Cerrar el proyecto, un informe descargable de todo lo hecho, recomendaciones de uso en Swagger, una guía de estudio del proyecto y un paso a paso para aprender a usarlo.
- Ignacio eligió el informe en **PDF** y la fórmula de pedido **sin extrapolar** (opción 1).

**Qué generó la IA**
- Extra de recomendación de pedido: `src/domain/restock.ts`, el caso de uso en `src/application/alerts.ts` y la ruta `GET /recomendacion-pedido`. La IA calculó a mano la demanda por grupo antes de programar (total 58, a pedir 54) y la prueba compara contra ese cálculo.
- `README.md` completo: ejecución, arquitectura, diagramas de estados, reglas → archivos, decisiones, respuesta al caso clave (30 O- con 12 disponibles), pruebas, API, extras, limitaciones y uso de IA.
- Mensajes de validación de la API en español (configuración de idioma de Zod).
- Informe PDF de 20 páginas (`informe/Informe_Banco_de_Sangre.pdf`, fuente `informe/informe.html`, generado con Edge headless):
  - resumen y trabajo etapa por etapa;
  - funcionamiento interno;
  - puesta en marcha;
  - tutorial de 20 pasos en Swagger;
  - guion de demo de 5 minutos;
  - guía y plan de estudio;
  - 20 preguntas con respuesta;
  - decisiones a confirmar y anexos.
- Total: 118/118 pruebas.

**Cómo se verificó el tutorial**
- Antes de escribirlo, los 20 pasos se ejecutaron contra la API en memoria y se copiaron los resultados reales. En esa ejecución apareció que `GET /unidades?grupo=O-` incluye plasma y plaquetas: el tutorial agrega `componente=globulos_rojos`. También aparecieron los mensajes de validación en inglés, que se tradujeron.

**Qué decidió o verificó Ignacio**
- Formato PDF y fórmula de pedido (opción 1).
- Pendiente: revisar la lista de decisiones de la sección 9 del informe.

---

## 2026-12-21 — Repositorio en GitHub

**Qué se pidió**
- Guardar el proyecto en GitHub.
- Ignacio decidió: repositorio **privado** por ahora, mover `CLAUDE.md` dentro del proyecto y llamar al repositorio `proyecto-uc-banco-sangre`.

**Qué hizo la IA**
- Movió `CLAUDE.md` a la raíz del proyecto y actualizó sus rutas y su árbol de carpetas. También se corrigió el anexo del informe y se regeneró el PDF.
- Instaló Git y GitHub CLI con `winget`, el instalador oficial de Windows.
- Antes de subir, revisó qué archivos se incluían (77): `node_modules/` queda fuera por `.gitignore`, y no hay claves ni datos personales (los datos de `docs/` son ficticios).
- Agregó `.gitattributes` para guardar los saltos de línea en un formato uniforme (LF).
- Configuró la autoría solo para este repositorio, con el correo privado de GitHub (`…@users.noreply.github.com`), para no exponer el correo personal.
- Creó el repositorio privado y subió el código: https://github.com/IgnacioAlvear/proyecto-uc-banco-sangre

**Qué decidió o verificó Ignacio**
- Visibilidad, nombre del repositorio y ubicación de `CLAUDE.md`.
- Inició sesión en GitHub él mismo (`gh auth login`).

---

## 2026-12-22 — Swagger para pruebas y código comentado

**Qué se pidió**
- Levantar Swagger para probar la API.
- Comentar todo el código, explicando qué hace cada línea o grupo de líneas.

**Qué hizo la IA**
- Levantó el servidor (`npm start`, modo demo, reloj el 16-12-2026 08:00). Swagger quedó en http://localhost:3000/docs.
- Agregó comentarios en español a los 31 archivos de `src/`. Solo se agregaron comentarios; la lógica no cambió.
- El esquema SQL de `db.ts` se explica en un comentario aparte, encima del texto SQL, para no modificar el esquema.
- Lo verificó así:
  - un script compara cada archivo con su versión del último commit, ignorando comentarios y espacios. Resultado: 0 diferencias de código;
  - se comprobó que el script detecta un cambio real: se cambió `>` por `>=` y lo marcó;
  - `npm run typecheck` sin errores;
  - `npm test`: 118 de 118 pruebas pasan.

**Qué decidió o verificó Ignacio**
- Pidió los comentarios y que se subieran a GitHub (commit en la rama main del repositorio privado).

---

## 2026-12-22 — Pruebas comentadas e informe actualizado

**Qué se pidió**
- Comentar también las pruebas de `tests/` y actualizar el informe PDF.

**Qué hizo la IA**
- Comentó en español los 22 archivos de `tests/` y `vitest.config.ts`. Solo se agregaron comentarios.
- Lo verificó con el mismo script de comparación: 0 diferencias de código. El chequeo de tipos no da errores y las 118 pruebas pasan.
- Actualizó el informe (`informe/informe.html`) y volvió a generar el PDF (ahora 21 páginas):
  - fecha de actualización;
  - nueva parte "Después del cierre" en la sección 2: GitHub, código comentado y cómo se verificó;
  - aviso en la guía de estudio de que todo el código está comentado;
  - el repositorio en los anexos.
- La sección 9 (decisiones por confirmar) no se modificó: sigue pendiente de la revisión de Ignacio.

**Qué decidió o verificó Ignacio**
- Pidió comentar las pruebas y actualizar el PDF.

---

## 2026-12-22 — Revisión de las decisiones (sección 9) y documentación centrada en el proyecto

**Qué se pidió**
- Revisar las 10 decisiones que la IA había tomado y que estaban pendientes de revisión (sección 9 del informe).
- Que la documentación y el código describan solo el proyecto, sin referencias a su uso fuera de él.

**Qué decidió Ignacio**
- **Aprobó tal como estaban:**
  - la reserva vence exactamente a las 24 h;
  - plaquetas o plasma → "rechazada";
  - `fecha_hora` no se compara en pedidos repetidos;
  - una solicitud con reservas vencidas pasa a "expirada";
  - en espera no se apartan unidades;
  - códigos HTTP 201/200/409/422;
  - `fecha_hora` opcional en la API;
  - modo demo por defecto. Pidió dejar comentado en el código cómo cambiar el reloj.
- **Cambió:**
  - desempate **por orden de registro** (antes por `unidad_id`);
  - una **donación ya vencida se registra como "descartada"** (antes se rechazaba). La fecha futura se sigue rechazando.
- Para el informe: ajustar solo esas referencias y mantener el resto del contenido.

**Qué hizo la IA**
- Desempate:
  - `Store.listUnits` entrega el inventario en orden de registro (`ORDER BY rowid`);
  - la selección ya no desempata por id: `sort` es estable y conserva ese orden.
- `registrarDonacion`: una donación vencida se guarda como "descartada", con el motivo en su historial. La descripción de `POST /donaciones` en Swagger también se actualizó.
- Agregó en `src/server.ts` comentarios con las tres formas de cambiar el reloj: `DEMO_INICIO`, `POST /demo/reloj` y `RELOJ=sistema`.
- Pruebas: se actualizaron 2 y se agregaron 2 (desempate por orden de registro y donación vencida registrada como descartada). Ahora son 120, todas en verde.
- Prueba de mutación: se volvió a ordenar por id a propósito y la prueba del desempate falló. Después se restauró el código.
- Con los datos reales no cambia ningún resultado, porque `unidades.csv` ya viene ordenado por id.
- Ajustó los textos de `CLAUDE.md`, `README.md`, el informe, las pruebas y este registro para que describan solo el proyecto (por ejemplo, "caso clave" y "preguntas frecuentes"). En el sentido técnico de protecciones contra la doble reserva, ahora se dice "protecciones".
- Actualizó `README.md`, `CLAUDE.md` y la sección 9 del informe con las decisiones confirmadas, y volvió a generar el PDF.
