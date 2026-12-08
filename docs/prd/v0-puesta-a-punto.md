# PRD: V0 · Puesta a punto del repositorio

**Estado:** aprobado · **Fecha:** 8 de diciembre de 2026 · **Autor:** sesión de planificación (Claude Code)

Fuente: la fila V0 de `docs/plan-maestro.md`, el brief `docs/briefs/volleytip-clubes.md` y la revisión del repositorio hecha con el dueño el 8 de diciembre de 2026. Es una épica de infraestructura: no cambia nada de lo que ve un club.

Las decisiones del dueño van marcadas como D1 a D4:

- **D1.** El repositorio es público desde el 8 de diciembre de 2026. GitHub Actions deja de gastar del cupo de minutos de la cuenta. La licencia sigue siendo propietaria.
- **D2.** `claude-backlog` no corre por horario mientras el repositorio sea público (commit `5980de87`). Quedan la etiqueta `ready-for-dev` y el disparo manual.
- **D3.** Vercel y Supabase siguen en sus planes gratuitos hasta V11.
- **D4.** El primer hito es el piloto interno (V0 a V8). Nadie de fuera usa la app antes de eso.

## 1. Problema

Este repositorio nació el 7 de diciembre de 2026 como copia de `sea-dragons-web` y todavía se comporta como aquel. Tres cosas lo hacen inseguro para la fábrica:

- **`main` no tiene red.** No hay regla de protección: un PR se puede fusionar con `checks` en rojo y nada lo impide. Tampoco existen las etiquetas de la cola (`pending`, `in-progress`, `needs-human` y las demás), así que la fábrica no puede reclamar ni devolver un ticket.
- **Producción se despliega sin su base.** Vercel publica cada push a `main` (los tres últimos despliegues salieron bien). El workflow que lleva las migraciones a producción, en cambio, no tiene su secreto: el primer PR que toque `supabase/migrations/` dejará la app nueva sobre el esquema viejo.
- **El repositorio dice ser otro.** Los refs de Supabase ya apuntan a `volleytip-clubs-dev` y `volleytip-clubs-prod` (commit `979d76aa`), pero los nombres `seadragons-dev`, `seadragons-prod` y `sea-dragons-web` siguen en unos 110 archivos: mensajes del guardia de entornos, `entornos.json`, workflows, scripts y `CLAUDE.md`. Un worker que lea "falta el secreto de seadragons-prod" va a buscarlo al proyecto equivocado.

## 2. Usuarios y contexto

- **El dueño, operando la fábrica:** escribe tickets, lanza `process-backlog.sh` en su máquina y fusiona los PR.
- **Los workers de la fábrica:** leen `CLAUDE.md` y los mensajes de error como instrucciones. Lo que ahí esté mal lo ejecutan mal.
- **Hoy se resuelve así:** no se resuelve. No hay ningún issue ni PR en el repositorio; el único trabajo hecho fue documentación empujada directo a `main`.

## 3. Objetivo y métricas de éxito

- Objetivo: que el primer ticket de V1 pueda recorrer el ciclo completo (cola, rama, PR, `checks`, merge, despliegue) sin que nadie arregle nada a mano por el camino.
- Métricas:
  - Un PR con `checks` en rojo no se puede fusionar.
  - Un push a `main` que toca migraciones deja `volleytip-clubs-prod` con el esquema del repositorio, con el workflow en verde.
  - Cero apariciones de los tres nombres heredados fuera del historial (sección 4).
  - `checks` en verde en `main` sin ningún secreto de Stripe.

## 4. Alcance

**Incluido:**

- Protección de `main` y ajustes del repositorio que la fábrica necesita.
- Etiquetas de la cola.
- Nombres de la infraestructura: proyectos de Supabase, proyecto de Vercel y repositorio.
- El camino de las migraciones a producción y la comprobación del despliegue.
- `CLAUDE.md` y los documentos de la fábrica, para que describan este repositorio.
- Los límites del disparo manual de `claude-backlog` y el horario de `carga`.

**Explícitamente fuera:**

- **La marca del producto.** "Victoria Seadragons" en la app, los catálogos, la semilla y los correos es V5. V0 cambia nombres de infraestructura, no de producto. El slug `victoria-seadragons` del club sembrado también se queda: es el club por defecto hasta V2, y sólo se corrige donde nombra al proyecto de Vercel (`entornos.json` y `docs/entornos.md`).
- **El historial.** Los PRD de E1 a E38, la parte heredada de `docs/plan-maestro.md`, `docs/design/`, `docs/mockups/` y las migraciones ya aplicadas no se reescriben. Sus `#NNN` siguen siendo de `sea-dragons-web`.
- **Stripe.** El código y sus variables se retiran en V8. V0 sólo comprueba que CI pasa sin sus secretos.
- **Acortar CI.** El paso de tests tarda unos 32 minutos y la suite visual unos 44. Con el repositorio público ya no cuesta dinero; el tiempo de espera se mira si estorba.
- **Planes de pago, dominio y DNS.** Son de V10 y V11.
- **El turno nocturno.** No vuelve en esta épica.

## 5. Requerimientos funcionales

### RF-1 · `main` protegido · Must

Una regla del repositorio impide fusionar sin `checks` en verde.

- **Dado** un PR con `checks` en rojo o sin terminar, **cuando** alguien intenta fusionarlo, **entonces** GitHub lo impide.
- **Dado** un PR con `checks` en verde, **cuando** el dueño lo fusiona con squash, **entonces** entra y su rama se borra.
- **Dado** cualquier persona, **cuando** intenta un force-push a `main` o borrarla, **entonces** GitHub lo rechaza.
- **Dado** un issue con la etiqueta `auto-merge` y su PR en verde, **cuando** el worker corre `gh pr merge --auto --squash`, **entonces** el merge queda en cola (hoy el repositorio tiene el auto-merge apagado y el comando falla).
- **Dado** el script que aplica estos ajustes, **cuando** se corre dos veces, **entonces** la segunda no cambia nada y sale con 0.

El dueño conserva el poder de saltarse la regla, que es como entran hoy los cambios de sólo documentación. La regla obliga a los workers y a cualquier colaborador.

### RF-2 · Etiquetas de la cola · Must

Existen las etiquetas que el ciclo de vida de `CLAUDE.md` usa.

- **Dado** el repositorio, **cuando** se listan sus etiquetas, **entonces** están `pending`, `in-progress`, `needs-human`, `ready-for-dev`, `auto-merge`, `ui-review`, `epic`, `priority:high`, `priority:medium`, `priority:low`, `size:S`, `size:M` y `size:L`.

Esto no puede ser un ticket: sin `pending` no hay cola en la que ponerlo. Se crean al crear los tickets de esta épica, con el mismo bucle de `scripts/bootstrap.sh`.

### RF-3 · Nombres de la infraestructura · Must

El repositorio nombra los proyectos que de verdad usa.

- **Dado** el árbol del repositorio sin las rutas del historial (sección 4), **cuando** se buscan `seadragons-dev`, `seadragons-prod` y `sea-dragons-web`, **entonces** no aparece ninguno.
- **Dado** que `NEXT_PUBLIC_SUPABASE_URL` apunta a producción, **cuando** arranca la suite, **entonces** el guardia se detiene y su mensaje nombra `volleytip-clubs-prod`.
- **Dado** `entornos.json` y `docs/entornos.md`, **cuando** corren sus tests, **entonces** los orígenes se llaman `volleytip-clubs-dev` y `volleytip-clubs-prod`, y el proyecto de Vercel y el repositorio, `volleytip-clubs`.
- **Dado** alguien que vuelve a escribir uno de los tres nombres en un archivo nuevo, **cuando** corre `npm test`, **entonces** un test falla y dice en qué archivo.
- **Dado** `package.json`, **cuando** se lee `name`, **entonces** es `volleytip-clubs`.

### RF-4 · Las migraciones llegan a producción · Must

El workflow `migraciones en producción` tiene con qué trabajar y se puede comprobar sin esperar a un cambio de esquema.

- **Dado** el secreto `SUPABASE_PRODUCTION_DB_URL` en el entorno `Production` de GitHub, **cuando** se lanza el workflow a mano, **entonces** aplica las migraciones, comprueba que el esquema coincide con el del repositorio y sale en verde.
- **Dado** que falta el secreto, **cuando** corre, **entonces** falla en el primer paso y el mensaje dice dónde se pone y de qué proyecto sale (`volleytip-clubs-prod`).
- **Dado** un push a `main` que toca `supabase/migrations/`, **cuando** termina el workflow, **entonces** producción tiene esas migraciones.

### RF-5 · El despliegue contesta desde donde debe · Must

- **Dado** el despliegue de producción en Vercel, **cuando** se pide `/api/v1/health`, **entonces** responde bien, con el ref de `volleytip-clubs-prod` y el commit de `main`.
- **Dado** el proyecto de Vercel, **cuando** se mira su versión de Node, **entonces** es la de `.nvmrc` (22).

Es una comprobación del dueño, no un ticket: las variables de Vercel sólo las ve él.

### RF-6 · `CLAUDE.md` describe este repositorio · Must

- **Dado** un worker que abre `CLAUDE.md`, **cuando** lee la sección Project, **entonces** encuentra VolleyTip Clubes, el brief y la parte V del plan maestro como fuentes, y la aclaración de que E1 a E38 son historial.
- **Dado** el mismo worker, **cuando** lee cómo correr las pruebas de integración a mano, **entonces** el proyecto es `volleytip-clubs-dev`.
- **Dado** `README.md`, `GUIA-DE-LA-FABRICA.md` y `docs/como-funciona-la-fabrica.md`, **cuando** se leen, **entonces** ninguno promete un turno nocturno (D2).
- **Dado** `CLAUDE.md`, **cuando** menciona `docs/preguntas-abiertas.md`, **entonces** deja claro que esas preguntas son de las épicas heredadas y que las de VolleyTip están en el brief.

### RF-7 · Pruebas de integración a mano contra dev · Should

- **Dado** una máquina cuyo `.env.local` apunta a `volleytip-clubs-dev` con las migraciones aplicadas, **cuando** se corre `RUN_INTEGRATION_TESTS=1 npm test`, **entonces** la suite crea su reserva de socios de prueba la primera vez y sale en verde.
- **Dado** la misma máquina, **cuando** se pide `http://localhost:3417/api/v1/health` con `npm run dev` corriendo, **entonces** el ref es el de `volleytip-clubs-dev` (`aapoiqkngtjqpcyzxakp`).

Es una comprobación del dueño, no un ticket: la reserva se crea sola (`tests/support/test-member-pool.ts`) y lo único que falta es que dev tenga el esquema. CI no depende de esto, porque levanta su propio Supabase.

### RF-11 · `carga` no corre por horario · Should

- **Dado** el workflow `carga`, **cuando** se leen sus disparos, **entonces** sólo tiene el manual.
- **Dado** alguien que vuelve a ponerle un horario, **cuando** corre `npm test`, **entonces** un test falla.

Mide un recorrido de club que V4 y V7 van a cambiar. Vuelve a tener horario cuando haya algo estable que medir.

### RF-8 · El disparo manual de `claude-backlog` tiene los límites de un lote · Should

Desde D2 el disparo manual es la única forma de procesar varios issues en la nube, y hoy recibe los límites de un solo issue (120 minutos y 200 turnos).

- **Dado** un disparo manual, **cuando** corre, **entonces** tiene 350 minutos y 1.000 turnos, los que tenía el horario.
- **Dado** un disparo por etiqueta, **cuando** corre, **entonces** sigue con 120 minutos y 200 turnos.
- **Dado** el texto que recibe el worker en el disparo manual, **cuando** se lee, **entonces** no habla de un turno nocturno.

### RF-9 · La fábrica en la nube tiene credencial · Won't (esta entrega)

El dueño corre los tickets en sus máquinas con `process-backlog.sh`. `claude-backlog` y `claude-mentions` se quedan como están: sin el secreto `CLAUDE_TOKEN_CJGOMEZR` fallan en su primer paso con un mensaje que dice cómo ponerlo.

### RF-10 · Higiene de un repositorio público · Should

- **Dado** un PR desde un fork de alguien que no es colaborador, **cuando** se abre, **entonces** ningún workflow corre hasta que el dueño lo aprueba.
- **Dado** un push que contiene una clave con formato conocido, **cuando** llega a GitHub, **entonces** la protección de push lo rechaza.
- **Dado** `docs/entornos.md`, **cuando** explica qué pasa con un PR desde un fork, **entonces** ya no dice que el repositorio es privado ni que no recibe forks (ticket 2).
- **Dado** un PR desde un fork, **cuando** Vercel lo recibe, **entonces** no despliega una vista previa sin autorización del dueño.

## 6. Casos borde y estados de error

- **El secreto de producción apunta a dev.** `SUPABASE_PRODUCTION_DB_URL` con la cadena de `volleytip-clubs-dev` aplicaría las migraciones al proyecto equivocado y saldría en verde. El workflow comprueba el ref de la cadena antes de aplicar nada y falla si no es el de producción.
- **Producción ya tiene un esquema distinto.** Si `volleytip-clubs-prod` no está vacío ni al día, la comprobación de esquema falla. No se fuerza: se abre un incidente con la diferencia.
- **Un cambio de sólo texto.** `checks` ya se salta Supabase y las pruebas de red en esos PR. La regla de RF-1 tiene que aceptar ese resultado como verde y no dejar el PR esperando un check que no va a correr.
- **`visual-baselines` y `migrations` filtran por rutas.** No pueden ser checks obligatorios tal cual: un PR que no toque esas rutas esperaría para siempre. RF-1 exige sólo `checks`, salvo que el ticket demuestre que los otros informan también cuando se saltan.
- **Nombres dentro de migraciones aplicadas.** `0025` y `0026` nombran los proyectos viejos en comentarios. No se tocan: producción reaplica las migraciones y un cambio ahí altera su huella. Son parte de las rutas excluidas de RF-3.
- **El nombre nuevo cambia `package-lock.json`.** Se regenera con `npm install`, no se edita a mano.
- **Disparo manual sin credencial.** Ya falla con un mensaje que dice qué secreto falta. No cambia.
- **Comentarios de extraños en issues `pending`.** El disparo manual los lee igual que los leía el horario. La diferencia es que lo lanza una persona. `GUIA-DE-LA-FABRICA.md` lo dice junto a la instrucción de lanzarlo.

## 7. UX / UI

Sin interfaz. Ningún ticket de esta épica toca `src/app` ni cambia una captura.

## 8. Requerimientos no funcionales

- **Seguridad:** ningún secreto nuevo entra al repositorio. Los valores van a GitHub (Environments) y a Vercel, y `entornos.json` sigue diciendo dónde vive cada uno. El guardia de entornos no relaja ninguna regla: sólo cambia nombres en mensajes y comentarios.
- **Idempotencia:** el script de ajustes del repositorio y el bucle de etiquetas se pueden correr las veces que haga falta.
- **Sin dependencias nuevas.**

## 9. Preguntas abiertas

Ninguna bloquea. Respondidas por el dueño el 8 de diciembre de 2026:

- [x] **1. ¿La regla de `main` obliga también al dueño a pasar por PR?** No. El dueño puede saltársela; obliga a los workers y a cualquier colaborador.
- [x] **2. ¿Los dos proyectos tienen ya las migraciones aplicadas?** El dueño cree que no. Producción contesta bien en `/api/v1/health`, con el ref de `volleytip-clubs-prod`, y esa sonda llama a una función que crea la migración `0008`: tiene al menos hasta ahí. Desde fuera no se ve si llega a la `0096`. Lo dice la primera corrida del ticket 4, que aplica todas (el script las reaplica siempre) y compara el esquema. De dev no se sabe nada: ver RF-7.
- [x] **3. ¿A qué proyecto apunta `.env.local` y tiene reserva de socios de prueba?** Tiene que apuntar a `volleytip-clubs-dev`; el guardia de entornos rechaza cualquier otro proyecto alojado. La reserva no se siembra: se crea sola la primera vez que corre la suite de integración. No hace falta ticket.
- [x] **4. ¿Fábrica en la nube en esta entrega?** No. El dueño corre los tickets en sus máquinas. RF-9 sale del alcance.
- [x] **5. ¿`checks` pasa completo sin secretos de Stripe?** Sí. La corrida `47979137312` salió en verde en 23 minutos sin ningún secreto en el repositorio.
- [x] **6. ¿Qué se hace con `carga`?** Sólo con disparo manual (ticket 6).

## 10. Descomposición en tickets (para write-ticket)

Antes de los tickets, y como parte de crearlos: las etiquetas de RF-2.

Lo que sólo puede hacer el dueño, y que los tickets 3 y 4 esperan:

- Poner `SUPABASE_PRODUCTION_DB_URL` en GitHub, Settings, Environments, Production. Sale de Supabase, proyecto `volleytip-clubs-prod`, Connect, Session pooler.
- Comprobar en Vercel que la versión de Node es 22 y que `/api/v1/health` contesta con el ref de producción (RF-5).
- En GitHub, Settings, Actions: pedir aprobación para los PR de colaboradores externos. En Vercel, Git: protección de forks activada (RF-10).
- Poner `SUPABASE_DEV_DB_URL` en `.env.local` (Supabase, proyecto `volleytip-clubs-dev`, Connect, Session pooler) y aplicar las migraciones a dev con `bash scripts/apply-migrations.sh` (RF-7).

| #   | Título propuesto                                                                             | Tamaño | Depende de | Auto-merge sugerido                                       |
| --- | -------------------------------------------------------------------------------------------- | ------ | ---------- | --------------------------------------------------------- |
| 1   | Protege `main` y deja los ajustes del repositorio en un script que se puede repetir          | S      | ninguna    | No: decide quién puede fusionar                           |
| 2   | Cambia los nombres de la infraestructura heredada y añade el test que impide que vuelvan     | M      | ninguna    | No: toca los mensajes del guardia de entornos y workflows |
| 3   | `CLAUDE.md` y los documentos de la fábrica describen VolleyTip Clubes y no el turno nocturno | S      | 2          | Sí: sólo documentación                                    |
| 4   | Las migraciones a producción se pueden lanzar a mano y comprueban a qué proyecto van         | S      | 2          | No: escribe en la base de producción                      |
| 5   | El disparo manual de `claude-backlog` usa los límites de un lote                             | S      | ninguna    | No: cambia cuánto trabaja un worker sin nadie delante     |
| 6   | `carga` corre sólo con disparo manual                                                        | S      | ninguna    | Sí: quita un disparo, fijado por un test                  |

El ticket 3 espera al 2 porque los dos tocan `CLAUDE.md` y `README.md`. El 1, el 5 y el 6 pueden ir en paralelo con el 2.

Añadido después del plan, el 8 de diciembre de 2026: el ticket #23, "Calcula los procesos de `npm test` con la memoria libre y deja ponerles un tope" (S, sin dependencias, sin auto-merge). La fábrica se paró a mitad del #3 porque el PC se quedó sin memoria: `npm test` reparte sus procesos según la memoria total de la máquina y no según la libre.
