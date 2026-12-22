# Proyecto: Banco de sangre — "que no se venza ni falte"

## Contexto

Servicio que lleva el inventario de un banco de sangre ficticio: recibe donaciones, reserva la unidad correcta para cada solicitud, descarta lo vencido y avisa antes de que un grupo se acabe.

- **Autor:** Ignacio (ingeniero en informática, recién titulado).
- **Entrega:** martes 22-12-2026.
- **Fecha de referencia de los datos:** 16-12-2026 (ver `docs/LEEME.txt`).
- **Enunciado y datos:** todo está en `docs/`. Esos archivos NO se modifican nunca.

## Cómo trabajar con Ignacio

- Ignacio decide; Claude propone y ejecuta. Antes de cada etapa, presentar un plan corto y esperar aprobación.
- Explicar las decisiones en español, de forma simple, como a alguien que no conoce el tema. Ignacio debe poder explicar cada decisión.
- Al terminar cada etapa: correr las pruebas y resumir qué se hizo y por qué en 5 a 10 líneas.
- Registrar el uso de IA en `USO_IA.md`, en la raíz del proyecto (fecha, qué se pidió, qué se generó, qué decidió o verificó Ignacio). El README debe incluir una sección de uso de IA basada en ese registro.
- Si algo del enunciado es ambiguo, NO inventar: proponer opciones, recomendar una y preguntar.

## Stack

- TypeScript + Node.js 20 o superior
- Fastify (API HTTP)
- Vitest (pruebas)
- Zod (validación de entradas)
- SQLite con better-sqlite3 (persistencia y transacciones)
- Fechas: tratarlas como fechas de calendario (AAAA-MM-DD), sin hora ni zona horaria, para evitar errores de un día.
- El "hoy" se inyecta como dependencia (reloj). Nunca usar `new Date()` directamente en la lógica. En pruebas y demo, hoy = 2026-12-16.

## Estructura de carpetas

Raíz del proyecto: `d:\Proyectos\Banco_Sangre\` (repositorio GitHub privado `proyecto-uc-banco-sangre`).

```
Banco_Sangre/
├── CLAUDE.md               ← este archivo
├── README.md               ← documentación final (modelo de estados, decisiones, uso de IA)
├── USO_IA.md               ← registro de uso de IA (lo mantiene Claude)
├── package.json
├── tsconfig.json
├── docs/                   ← enunciado y datos entregados (solo lectura)
│   ├── enunciado.txt.txt
│   ├── unidades.csv
│   ├── solicitudes.jsonl
│   ├── establecimientos.csv
│   ├── donantes.csv
│   ├── umbrales.json
│   ├── ejemplos_aceptacion.json
│   ├── CODIGOS_N231.md
│   ├── codigos_n231/       ← listas oficiales de la Norma Técnica N°231
│   └── LEEME.txt
├── informe/                ← informe PDF para Ignacio (fuente: informe.html)
├── src/
│   ├── domain/             ← lógica pura, sin base de datos ni HTTP
│   │   ├── calendarDate.ts     (fechas AAAA-MM-DD sin hora)
│   │   ├── types.ts            (grupos, componentes, estados)
│   │   ├── expiry.ts           (vida útil y vencimiento, R1)
│   │   ├── unitState.ts        (máquina de estados, R2)
│   │   ├── compatibility.ts    (compatibilidad ABO/Rh, R3)
│   │   ├── selection.ts        (orden de preferencia, R4)
│   │   ├── alerts.ts           (alertas, R7)
│   │   ├── donors.ts           (elegibilidad y orden, R8)
│   │   └── restock.ts          (extra: recomendación de pedido)
│   ├── application/        ← casos de uso (registrar donación, reservar, transfundir, descartar…)
│   ├── infrastructure/     ← SQLite, repositorios, carga de CSV/JSONL
│   ├── api/                ← rutas Fastify + Swagger
│   ├── clock.ts            ← reloj inyectable
│   ├── server.ts           ← arranque de la API
│   └── main.ts             ← demo en consola
└── tests/
    ├── acceptance/         ← CA1 a CA7 (usar docs/ejemplos_aceptacion.json)
    ├── unit/
    ├── api/
    └── concurrency/        ← dos solicitudes simultáneas por la misma unidad
```

## Reglas de negocio (del enunciado)

- **R1 Vida útil desde la extracción:** glóbulos rojos 42 días, plaquetas 5 días, plasma 365 días. Vencimiento = fecha_extraccion + vida útil.
- **R2 Estados:** disponible → reservada → transfundida. Desde disponible o reservada se puede pasar a descartada (vencida o dada de baja). Una reserva no usada en 24 horas vuelve a disponible. Cualquier otro cambio se rechaza.
- **R3 Compatibilidad de glóbulos rojos:** O recibe O; A recibe A u O; B recibe B u O; AB recibe cualquiera. Rh negativo solo recibe Rh negativo; Rh positivo recibe ambos.
- **R4 Preferencia al reservar:** (1) grupo idéntico al del receptor, (2) compatibles que no sean O negativo, (3) O negativo al final. A igual nivel, primero la unidad que vence antes.
- **R5:** una unidad vencida nunca se reserva ni se transfunde; se descarta al evaluarla.
- **R6:** un mismo `request_id` repetido no reserva dos veces, y dos solicitudes simultáneas no pueden reservar la misma unidad.
- **R7 Alertas:** unidades que vencen en 3 días o menos (1 día o menos para plaquetas) y grupos de glóbulos rojos con stock disponible bajo su umbral (`docs/umbrales.json`).
- **R8 Donantes:** elegible si su última donación fue hace 90 días o más y no está diferido. Para convocar, se listan los elegibles del grupo en alerta, primero quien lleva más tiempo sin donar.

## Criterios de aceptación (verificados a mano)

| # | Caso | Resultado esperado |
|---|------|--------------------|
| CA1 | Hoy 16-12. O+ U-101 (vence 20-12) y U-102 (vence 18-12). Receptor O+ pide glóbulos rojos. | Se reserva U-102 (vence antes). |
| CA2 | Receptor A+. Solo hay A- U-301 (vence 25-12), O+ U-302 (vence 20-12) y O- U-303. | Se reserva U-302. A- y O+ están en el mismo nivel (compatibles no O-); gana O+ por vencer antes. U-303 queda al final. |
| CA3 | Receptor A-. Solo hay O+ y A+. | Rechazo por falta de unidades compatibles (Rh- no recibe Rh+). |
| CA4 | Glóbulos rojos extraídos 05-11. Plaquetas extraídas 12-12. | Ambos vencen el 17-12. Al 16-12 las plaquetas generan la alerta «vence en 1 día». |
| CA5 | Misma solicitud enviada dos veces. | Existe una sola reserva. |
| CA6 | Se intenta reservar una unidad vencida. | Se rechaza y la unidad queda descartada. |
| CA7 | D-10 (última donación 10-09) y D-11 (01-10). Hoy 16-12. | Solo D-10 es elegible (97 días frente a 76). |

Los resultados esperados oficiales están en `docs/ejemplos_aceptacion.json`. Las pruebas deben leerlo y compararse contra él.

## Decisiones de diseño propuestas (confirmar con Ignacio antes de implementar)

1. **Vencimiento "lazy":** ✅ aprobado e implementado (etapa 3). El vencimiento y las reservas de más de 24 horas se evalúan al inicio de cada caso de uso, en vez de depender de un proceso programado (`src/application/refreshInventory.ts`). Un rechazo de negocio conserva ese mantenimiento: la unidad vencida queda descartada aunque la operación se rechace (`src/application/transaction.ts`).
2. **¿Una unidad es usable el mismo día que vence?** ✅ DECIDIDO por Ignacio (19-12-2026): **sí**. Los datos no traen hora de vencimiento (solo `fecha_extraccion` AAAA-MM-DD), así que la unidad es usable durante todo su día de vencimiento y queda vencida desde el día siguiente: `vencida ⇔ hoy > vence`. Una unidad que vence hoy aparece en las alertas como "vence hoy (0 días)".
3. **Solicitudes que no se pueden cumplir completas:** ✅ DECIDIDO por Ignacio (19-12-2026): **no se reserva nada parcial.** La solicitud se rechaza indicando el motivo (por ejemplo "faltan 21 de 30" o "sin unidades compatibles") y queda **en espera** para que el encargado decida qué hacer. Es el caso clave: "¿qué pasa si piden 30 O- y solo hay 12?".
4. **Idempotencia:** ✅ implementada (etapa 3). Tabla de solicitudes con `request_id` único. Si se repite, devuelve el estado de la solicitud original sin crear otra reserva. Si llega el mismo `request_id` con datos distintos, se rechaza con error de conflicto. **`fecha_hora` no se compara**: es la hora del envío, y las repetidas de `solicitudes.jsonl` difieren justo en eso.
5. **Concurrencia:** ✅ implementada (etapa 3). Transacción `IMMEDIATE` (toma el candado de escritura al empezar) + UPDATE condicional (`WHERE estado = 'disponible'`) que debe afectar exactamente una fila + índice único (una reserva activa por unidad). Prueba con hilos en paralelo en `tests/concurrency/`.
6. **Registro de cambios de estado:** ✅ implementado (etapa 3). Tabla `unit_state_log`; triggers impiden modificarla o borrarla.
7. **Compatibilidad solo para glóbulos rojos:** plaquetas y plasma quedan fuera de alcance según el enunciado.
8. **Reservas que vienen en `unidades.csv`:** ✅ DECIDIDO por Ignacio (19-12-2026). Toda reserva debe quedar ligada a un ID de solicitud y, si lo tiene, se verifica. Las 14 unidades `reservada` del CSV no traen ID ni hora (el archivo no tiene esas columnas), así que se cargan como reservas de origen "carga inicial" con fecha 16-12-2026, y **se cancelan (vuelven a disponible) cuando pasa ese día**.
9. **Pedido repetido:** se aplica la decisión 4 (confirmado por Ignacio).
10. **Decisiones menores** ✅ revisadas por Ignacio (22-12-2026):
    - Aprobadas tal cual: la reserva vence exactamente a las 24 h; plaquetas o plasma → "rechazada"; `fecha_hora` no se compara en pedidos repetidos; solicitud con reservas vencidas → "expirada"; en espera no aparta unidades; códigos HTTP 201/200/409/422; `fecha_hora` opcional en la API; modo demo por defecto (con comentarios en `src/server.ts` sobre cómo cambiar el reloj).
    - Cambiadas: **desempate por orden de registro** (antes por `unidad_id`); **una donación ya vencida se registra como "descartada"** (antes se rechazaba). Una fecha de extracción futura se sigue rechazando.

## Fuera de alcance

Interfaz gráfica, compatibilidad de plaquetas y plasma, autenticación.

## Extras que suman (si hay tiempo)

- Registro de cada cambio de estado (decisión 6).
- Prueba de dos solicitudes simultáneas por la misma unidad (decisión 5).
- Recomendación de cuántas unidades de cada grupo pedir esta semana (por ejemplo: demanda observada en `solicitudes.jsonl` + diferencia con el umbral − stock disponible).

## Plan por etapas

1. **Base:** inicializar el proyecto (package.json, TypeScript, Vitest), reloj inyectable, carga de `docs/`.
2. **Dominio:** vencimiento (R1), estados (R2), compatibilidad (R3), selección (R4). Pruebas CA1 a CA4.
3. **Reservas:** reserva con transacción, vencimiento lazy (R5), idempotencia y concurrencia (R6). Pruebas CA5, CA6 y concurrencia.
4. **Alertas y donantes:** R7 y R8. Prueba CA7. ✅
5. **API:** rutas Fastify (registrar donación, solicitar, transfundir, descartar, alertas, donantes a convocar) + Swagger UI en `/docs` (opción A elegida por Ignacio). ✅
6. **Cierre:** README (modelo de estados, decisiones, cómo ejecutar, uso de IA) y extras. ✅ README, recomendación de pedido (opción 1: sin extrapolar), informe PDF para Ignacio en `informe/`, código comentado en español y revisión de las decisiones de la sección 9 del informe (22-12-2026).

## Primera instrucción sugerida

"Lee CLAUDE.md y todos los archivos de docs/. Dime si encuentras algo que contradiga este archivo y propón el plan de la etapa 1."

## Comandos

Ejecutar desde la raíz del proyecto (`d:\Proyectos\Banco_Sangre`).

- Instalar: `npm install`
- Pruebas: `npm test` (modo continuo: `npm run test:watch`)
- Revisar tipos: `npm run typecheck`
- Levantar la API: `npm run dev` (se reinicia al guardar cambios) o `npm start`. Swagger en http://localhost:3000/docs
  - Modo demo por defecto: reloj en 16-12-2026 08:00, adelantable con `POST /demo/reloj`. Base de datos en memoria: cada reinicio parte de `docs/`.
  - Opcionales: `PORT`, `DB_FILE=banco.db` (persistir), `RELOJ=sistema` (fecha real, sin rutas de demo), `DEMO_INICIO=2026-12-16T08:00`.
- Demo en consola (procesa las 40 solicitudes): `npm run demo:consola`
