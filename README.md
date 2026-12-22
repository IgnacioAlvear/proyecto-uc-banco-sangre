# Banco de sangre — "que no se venza ni falte"

Servicio que lleva el inventario de un banco de sangre ficticio: **recibe donaciones, reserva la unidad correcta para cada solicitud, descarta lo vencido y avisa antes de que un grupo se acabe.**

> Datos 100 % ficticios (ver `docs/LEEME.txt`). Fecha de referencia: **16-12-2026**.

**Stack:** TypeScript · Node.js 20+ · Fastify (API) · SQLite con better-sqlite3 (persistencia y transacciones) · Zod (validación) · Vitest (pruebas) · Swagger UI (documentación interactiva).

---

## 1. Cómo ejecutarlo

```bash
npm install
npm test             # 120 pruebas (CA1–CA7, unitarias, API y concurrencia)
npm run typecheck    # revisión de tipos
npm run dev          # levanta la API → http://localhost:3000/docs (Swagger)
npm run demo:consola # procesa las 40 solicitudes de docs/ y muestra el resultado
```

Por defecto el servidor arranca en **modo demo**: el reloj marca **16-12-2026 08:00**, se puede adelantar con `POST /demo/reloj` y la base de datos vive en memoria (cada reinicio parte de `docs/`).

| Variable | Efecto |
|---|---|
| `PORT` | Puerto (por defecto 3000) |
| `DB_FILE=banco.db` | Guarda la base de datos en un archivo |
| `RELOJ=sistema` | Usa la fecha real; desaparecen las rutas de demo |
| `DEMO_INICIO=2026-12-16T08:00` | Hora inicial del reloj de demo |

---

## 2. Arquitectura

```
src/
├── domain/          Lógica pura: sin base de datos, sin HTTP, sin fecha del sistema
│   ├── calendarDate.ts   fechas AAAA-MM-DD sin hora (evita errores de un día)
│   ├── expiry.ts         R1 vida útil y vencimiento
│   ├── unitState.ts      R2 máquina de estados y regla de 24 h
│   ├── compatibility.ts  R3 compatibilidad ABO/Rh
│   ├── selection.ts      R4 orden de preferencia
│   ├── alerts.ts         R7 alertas
│   ├── donors.ts         R8 elegibilidad y orden de convocatoria
│   └── restock.ts        Extra: recomendación de pedido
├── application/     Casos de uso: cada uno en UNA transacción
│   ├── requests.ts       solicitar, reintentar, aceptar parcial, cancelar
│   ├── units.ts          registrar donación, transfundir, descartar
│   ├── alerts.ts         alertas, donantes a convocar, recomendación
│   ├── refreshInventory.ts  vencimiento "lazy" (R5)
│   └── transaction.ts    transacción + manejo de rechazos
├── infrastructure/  SQLite, repositorio, carga y validación de docs/
├── api/             Rutas Fastify + Swagger
├── clock.ts         Reloj inyectable (la lógica nunca llama a new Date())
└── server.ts        Arranque de la API
```

**Por qué así:** las reglas del negocio (dominio) se prueban solas, sin base de datos. La capa de aplicación junta reglas y base de datos dentro de transacciones. La API solo traduce HTTP ↔ casos de uso.

---

## 3. Modelo de estados

### Unidad de sangre (R2)

```mermaid
stateDiagram-v2
    [*] --> disponible: donación registrada
    disponible --> reservada: reserva (solicitud)
    reservada --> transfundida: transfusión
    reservada --> disponible: 24 h sin usarse
    disponible --> descartada: vencida o baja
    reservada --> descartada: vencida o baja
    transfundida --> [*]
    descartada --> [*]
```

Cualquier otro cambio se rechaza: lo valida `src/domain/unitState.ts` y, además, el UPDATE de la base de datos exige el estado esperado.

### Solicitud

```mermaid
stateDiagram-v2
    [*] --> reservada: alcanzan las unidades
    [*] --> en_espera: no alcanzan (respuesta: "rechazada" + motivo)
    [*] --> rechazada: componente fuera de alcance
    en_espera --> reservada: encargado reintenta y ahora alcanzan
    en_espera --> reservada_parcial: encargado acepta lo que hay
    en_espera --> cancelada: encargado cancela
    reservada --> expirada: reservas vencen sin usarse
```

---

## 4. Reglas de negocio → implementación

| Regla | Dónde | Cómo |
|---|---|---|
| R1 Vida útil | `domain/expiry.ts` | GR 42, plaquetas 5, plasma 365 días desde la extracción |
| R2 Estados | `domain/unitState.ts`, `infrastructure/store.ts` | Tabla de transiciones + UPDATE condicional |
| R3 Compatibilidad | `domain/compatibility.ts` | ABO y Rh por separado; tabla 8×8 probada completa |
| R4 Preferencia | `domain/selection.ts` | Nivel 1 idéntico → 2 compatible no O- → 3 O-; dentro del nivel, vence antes; si empatan, la registrada primero |
| R5 Vencidas | `application/refreshInventory.ts` | Se descartan al evaluarlas (al inicio de cada operación) |
| R6 Idempotencia y concurrencia | `application/requests.ts`, `infrastructure/db.ts` | `request_id` único; transacción IMMEDIATE + UPDATE condicional + índice único |
| R7 Alertas | `domain/alerts.ts` | Vencimiento ≤3 días (≤1 plaquetas); stock < umbral (`docs/umbrales.json`) |
| R8 Donantes | `domain/donors.ts` | ≥90 días y no diferido; más días sin donar primero |

---

## 5. Decisiones de diseño

| # | Decisión | Por qué |
|---|---|---|
| 1 | **Vencimiento "lazy"**: se evalúa al inicio de cada operación, no con un proceso programado | Simple y siempre correcto en el momento de decidir. Un rechazo conserva el descarte (R5, CA6) |
| 2 | **Una unidad se usa hasta el final de su día de vencimiento** (`vencida ⇔ hoy > vence`) | Los datos no traen hora de vencimiento. Decidido por Ignacio |
| 3 | **Pedido que no alcanza: no se reserva nada.** Responde "rechazada" + motivo y queda **en espera**; el encargado reintenta, acepta parcial o cancela | Ver sección 6. Decidido por Ignacio |
| 4 | **Idempotencia**: mismo `request_id` → mismo resultado; con otros datos → 409. `fecha_hora` no se compara | En `solicitudes.jsonl` las repetidas solo difieren en la hora del envío |
| 5 | **Concurrencia**: transacción IMMEDIATE + UPDATE condicional (1 fila exacta) + índice único | Tres protecciones independientes; probado con hilos en paralelo |
| 6 | **Registro de cambios de estado** append-only (`unit_state_log`) | Trazabilidad; triggers impiden editarlo o borrarlo |
| 7 | **Compatibilidad solo para glóbulos rojos** | El enunciado deja plaquetas y plasma fuera de alcance |
| 8 | **Reservas del CSV** (14, sin ID ni hora) se cargan como "carga inicial" y se cancelan al pasar el 16-12 | El archivo no trae esas columnas. Decidido por Ignacio |
| 9 | **Fechas sin hora + reloj inyectable** (`today()` / `now()`) | Evita errores de un día por zona horaria; la regla de 24 h sí necesita hora |

Otras decisiones (confirmadas por Ignacio el 22-12-2026):

- **Desempate por orden de registro**: si dos unidades tienen el mismo nivel y vencen el mismo día, se reserva la que se registró primero.
- Una reserva vence al cumplir **exactamente 24 h**.
- Una solicitud de **plaquetas o plasma** queda "rechazada" (no en espera), porque nunca se podría cumplir.
- Una solicitud cuyas reservas vencen sin usarse pasa a **"expirada"**.
- Mientras una solicitud está en espera, **sus unidades no quedan apartadas**.
- Una **donación ya vencida se registra, pero queda "descartada"** (para que quede constancia; nunca se reserva). Una fecha de extracción futura se rechaza.
- Códigos HTTP: 201 al crear una solicitud, 200 si es repetida, 409 conflicto, 422 regla de negocio.
- En la API, `fecha_hora` es opcional: si falta, se usa la hora del reloj.
- El servidor parte en **modo demo** (reloj en el 16-12-2026 08:00). Cómo cambiar el reloj: ver los comentarios de `src/server.ts` o la sección 1.

---

## 6. Caso clave: "¿qué pasa si piden 30 O- y solo hay 12?"

1. El sistema **no reserva ninguna**: una reserva parcial automática podría dejar al paciente con menos sangre de la necesaria y quitarle esas unidades a otro.
2. Responde **"rechazada: faltan N de 30 unidades compatibles (hay 12)"** y la solicitud queda **en espera** en la cola del encargado (`GET /solicitudes/en-espera`).
3. La alerta de stock de O- muestra **"1 solicitud en espera por 30 unidades"**, y `GET /donantes/convocar?grupo=O-` entrega a quién llamar.
4. El encargado decide: **reintentar** (tras nuevas donaciones), **aceptar parcial** (reserva las 12 con origen `decision_encargado`) o **cancelar**.

Con los datos reales al 16-12 hay **9** O- usables: el sistema responde "faltan 21 de 30 (hay 9)".

---

## 7. Pruebas

| Criterio | Archivo de prueba |
|---|---|
| CA1, CA2, CA3 (selección) | `tests/acceptance/ca1-ca4.test.ts` |
| CA3 de punta a punta, CA5, CA6 | `tests/acceptance/ca3-ca5-ca6.test.ts` |
| CA4 (vencimiento + alerta real), CA7 | `tests/acceptance/ca4-ca7.test.ts` |
| Concurrencia (hilos en paralelo) | `tests/concurrency/concurrency.test.ts` |
| API HTTP | `tests/api/api.test.ts` |

Las pruebas de aceptación **leen `docs/ejemplos_aceptacion.json`** y comparan contra él. Además:

- la tabla de compatibilidad 8×8 está escrita a mano desde el enunciado;
- hay pruebas con los datos reales de `docs/` (las 40 solicitudes, las 14 reservas del CSV, las vencidas marcadas "disponible").

**Las pruebas detectan errores reales:** en cada etapa se cambió a propósito una regla clave para comprobar que las pruebas fallaban (por ejemplo `>` por `>=`, o quitar el candado de la transacción) y después se restauró. Detalle en `USO_IA.md`.

---

## 8. API (Swagger en `/docs`)

| Método y ruta | Quién | Qué hace |
|---|---|---|
| `POST /solicitudes` | Médico | Solicita glóbulos rojos (201 creada · 200 repetida · 409 conflicto) |
| `GET /solicitudes`, `GET /solicitudes/{id}` | Todos | Consultar |
| `GET /solicitudes/en-espera` | Encargado | Cola de decisión |
| `POST /solicitudes/{id}/reintentar` · `/aceptar-parcial` · `/cancelar` | Encargado | Decidir sobre una solicitud en espera |
| `POST /donaciones` | Tecnólogo | Registrar donación (calcula el vencimiento; si ya venció, queda descartada) |
| `GET /unidades`, `GET /unidades/{id}` | Tecnólogo | Inventario; unidad con historial de estados |
| `POST /unidades/{id}/transfundir` · `/descartar` | Tecnólogo | Transfusión (422 si venció) y baja |
| `GET /alertas` | Tecnólogo | R7 |
| `GET /donantes/convocar?grupo=` | Coordinadora | R8 |
| `GET /recomendacion-pedido` | Banco | Extra: cuánto pedir |
| `GET/POST /demo/reloj`, `POST /demo/cargar-solicitudes` | Demo | Adelantar el reloj; cargar `docs/solicitudes.jsonl` |

Errores: `400` datos inválidos (detalle por campo) · `404` no existe · `409` conflicto · `422` regla de negocio.

---

## 9. Extras incluidos

- **Registro de cada cambio de estado** (`unit_state_log`, visible en `GET /unidades/{id}`).
- **Prueba de solicitudes simultáneas** por la misma unidad, con hilos en paralelo de verdad.
- **Recomendación de pedido** (`GET /recomendacion-pedido`): `pedir = máx(0, umbral + demanda observada − stock disponible)`. Al 16-12: **54 unidades** (O- 6, O+ 6, A- 4, A+ 11, B- 9, B+ 8, AB- 3, AB+ 7).
- Validación de los códigos de la **Norma Técnica N°231** (región, comuna, servicio de salud, tipo de identificador) al cargar `docs/`.

---

## 10. Limitaciones conocidas

- **R4 mira solo el pedido actual.** En los datos reales, las solicitudes B- (REQ-0025 y REQ-0029) consumen O- legítimamente y REQ-0031 (receptor O-) se queda sin unidades. Una mejora sería reservar un mínimo de O- para receptores O-.
- **La recomendación de pedido usa un solo día de demanda** y la mide por grupo del receptor, no por la unidad que finalmente se consume.
- Mientras una solicitud está en espera, sus unidades no quedan apartadas.
- Las reservas del CSV no tienen solicitud asociada (el archivo no lo trae).

---

## 11. Uso de IA

Se usó **Claude Code** (Claude Opus 5.5) dentro de VS Code. El registro completo, con fecha, qué se pidió, qué generó la IA y qué decidió o verificó Ignacio, está en [`USO_IA.md`](USO_IA.md).

**Forma de trabajo:** Ignacio decide; la IA propone y ejecuta. Antes de cada etapa la IA presentó un plan corto que Ignacio aprobó. Cuando el enunciado era ambiguo, la IA propuso opciones con una recomendación y Ignacio eligió.

**Decisiones tomadas por Ignacio:**
- unidad usable el día que vence;
- pedidos que no alcanzan quedan en espera con motivo, en vez de reserva parcial;
- reservas del CSV ligadas a un ID o canceladas al pasar el día;
- formato y alcance de la visualización (Swagger);
- fórmula de recomendación de pedido.

**Qué generó la IA:**
- el código;
- las pruebas;
- la revisión de inconsistencias entre `CLAUDE.md` y `docs/`, como el registro de uso de IA ubicado en una carpeta de solo lectura o la falta de hora de vencimiento en los datos;
- este README.

**Cómo se verificó:**
- 120 pruebas automáticas, incluidas las de aceptación que leen el JSON oficial;
- cálculos hechos a mano antes de programar (CA4, CA7 y la recomendación de pedido);
- **pruebas "rompiendo a propósito"**, que confirmaron que las pruebas detectan errores;
- prueba del servidor real.

**Errores de la IA que detectaron las pruebas** (y se corrigieron):
- un rechazo deshacía el descarte de una unidad vencida;
- una respuesta de la API dependía de cuándo había corrido el mantenimiento;
- una prueba decía verificar el código 422 sin hacerlo.
