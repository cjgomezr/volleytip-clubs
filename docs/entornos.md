# Entornos

Dos proyectos de Supabase, separados, en la misma organización (SeaDragons) y
la misma región. Ver `docs/prd/e16a-entornos-y-despliegue.md` (RF-1) para el
porqué de la separación.

Ambos van en plan Free. Verificado contra la API el 8 de septiembre de 2026: la
organización está en plan `free` y el segundo proyecto cuesta 0 al mes.

## volleytip-clubs-dev

- **Ref:** `aapoiqkngtjqpcyzxakp`
- **URL:** `https://aapoiqkngtjqpcyzxakp.supabase.co`
- **Región:** `us-east-1` (Virginia del Norte)
- **Para qué sirve:** desarrollo y tests. Es la base que los tests de RLS
  truncan y resiembran en cada corrida. Nunca debe recibir datos reales de un
  miembro: quedarían mezclados con datos de prueba.

## volleytip-clubs-prod

- **Ref:** `zgnniwdivhhlepytzsms`
- **URL:** `https://zgnniwdivhhlepytzsms.supabase.co`
- **Región:** `us-east-1` (Virginia del Norte), la misma que desarrollo, por
  cercanía a los clubes de Colombia.
- **Creado:** 8 de septiembre de 2026, con el esquema del repositorio aplicado
  (`0001_clubs`, `0002_audit_log`). La única fila que existe es el club
  `victoria-seadragons`, que la propia migración siembra porque Release 1 opera
  un único club (CON-004). No hay datos de prueba.
- **Para qué sirve:** datos reales de los miembros del club. Ningún test debe
  poder alcanzarlo, ni siquiera por accidente: el guardia de entorno de la
  suite (`src/lib/supabase/environment-guard.ts`, enganchado en
  `vitest.setup.ts`, que corre antes que cualquier archivo de test) falla de
  inmediato si la URL configurada no es la de `volleytip-clubs-dev` o la del
  Supabase local de la CLI (`http://127.0.0.1:54321` o
  `http://localhost:54321`, #447).

El ref y la URL son públicos: viajan en cada petición que hace el navegador.
Lo que nunca sale de su sitio son las claves, y eso es lo que cubre la sección
siguiente.

## Vercel

El despliegue vive en Vercel, proyecto `volleytip-clubs`, en la cuenta
personal `cjgomezr`. Producción sirve desde `main`, en
https://volleytip-clubs.vercel.app/. Cada PR abierto genera su propia URL de
preview, visible desde el propio PR. Un build que falla no reemplaza nada: la
versión anterior sigue sirviendo y el fallo queda en rojo en el commit o en el
PR.

- **Región de funciones:** `iad1` (Washington D. C.), declarada en `vercel.json` y
  verificada en la respuesta (`x-vercel-id: iad1::...`). El importador de Vercel
  ya no pregunta la región, así que el primer despliegue salió en Estados Unidos
  y hubo que cambiarla a mano. Está en el repositorio para que no vuelva a
  depender de que alguien se acuerde de mirar el panel.
- **Framework:** Next.js, también declarado en `vercel.json`.
- **Sin la integración de Supabase que ofrece el importador.** Se descartó a
  propósito: inyecta las credenciales de un solo proyecto en Production,
  Preview y Development a la vez, que es justo lo que el issue #92 existe para
  impedir.
- **Variables de entorno:** qué va en cada ámbito está decidido y escrito en
  `entornos.json`; ver "Secretos por entorno" más abajo. Pegadas en el panel el
  11 de septiembre de 2026, en los ámbitos Preview y Production. Si alguien las
  borra, `GET /api/v1/health` responde 503 diciendo qué falta, que es el
  comportamiento correcto y no un despliegue roto.

### Qué contesta `GET /api/v1/health`

Sano, responde 200 con `supabaseProjectRef` (el ref del proyecto de Supabase al
que apunta ese entorno) y `commit` (el sha que está sirviendo, tomado de
`VERCEL_GIT_COMMIT_SHA`). Los dos son públicos; ninguna clave sale en la
respuesta, y `tests/unit/api/health-route.test.ts` lo comprueba.

Enfermo, responde 503 con la forma de error de la API v1
(`{ error: { code, message } }`), que **no** lleva el ref ni el sha. Es
deliberado: el cuerpo de error es el mismo para toda la API y este endpoint no
lo rompe por comodidad de un consumidor. Durante una caída, la versión
desplegada se consulta en el panel de Vercel (Deployments), y el monitoreo del
#95 solo necesita distinguir 200 de 503.

### El plan es Hobby, y Hobby es de uso no comercial

El proyecto está en el plan **Hobby**, que sus términos limitan a uso **no
comercial**. Hoy la plataforma no cobra nada, así que encaja.

**E12 (cobros por Stripe) obliga a revisar esta decisión antes de cobrarle a
nadie.** En cuanto el club acepte un pago a través de la plataforma, el uso
deja de ser plausiblemente no comercial y el proyecto tiene que pasar a un plan
de pago, con el gasto aprobado por el dueño. No es una tarea de infraestructura
que se pueda aplazar hasta que alguien se queje: es una condición del
proveedor.

## Disponibilidad y mantenimiento (issue #95)

NFR-003 fija **99,0% de disponibilidad mensual, best-effort y sin SLA**. Un mes
de 30 días admite unas 7 horas y 12 minutos de caída antes de incumplirlo.

### Qué se vigila

`GET https://volleytip-clubs.vercel.app/api/v1/health`, y solo eso. El
endpoint responde 200 cuando la aplicación puede leer de Supabase y 503 cuando
no, así que servir HTML no cuenta como estar en pie: una aplicación que no
alcanza la base está caída y el monitoreo tiene que verlo. La sonda llama a la
función `public.health_probe()` con la llave anónima, que responde `true` sin
leer ninguna tabla (issue #143). Tiene un plazo de 5 segundos
(`DATABASE_PROBE_TIMEOUT_MS` en `src/lib/health.ts`); vencido, el endpoint
contesta 503 en vez de quedarse colgado.

No hace falta autenticarse ni mandar cabeceras. Cualquier respuesta que no sea
200 cuenta como caída.

### El umbral, escrito

- La URL se comprueba **cada 5 minutos**.
- Una comprobación fallida no avisa por sí sola: UptimeRobot hace hasta
  **3 reintentos de confirmación**, separados entre 10 y 20 segundos, antes de
  dar el sitio por caído. Un paquete perdido o un error suelto no despiertan a
  nadie.
- Confirmada la caída, **el aviso sale de inmediato**. Entre que el sitio deja
  de responder y que sale el correo pasan, en el peor caso, los 5 minutos hasta
  la siguiente comprobación más el minuto largo de los reintentos: algo menos
  de 6. Ese es el número con el que se juzga si un aviso llegó tarde.
- **La recuperación también avisa**, para que nadie se quede pendiente de una
  caída que ya pasó.

Aquí estuvo escrito, hasta el 11 de septiembre de 2026, que el aviso esperaba a
dos comprobaciones fallidas seguidas, unos 10 minutos. Nunca fue cierto: ese
retraso es de pago en UptimeRobot y el proyecto no paga por el monitoreo. El
umbral de arriba es el que el servicio cumple de verdad. Si algún día hace falta
aguantar más antes de avisar, es un cambio de plan o de servicio, no una línea
de este documento.

### Dónde se consulta la disponibilidad del mes

En el panel de **UptimeRobot**, que es quien acumula el histórico:

```
https://dashboard.uptimerobot.com/monitors
```

El monitor se llama `volleytip-clubs.vercel.app` y vigila la URL de arriba.
El panel da el porcentaje del mes, que es el número que hay que comparar contra
el 99,0% de NFR-003, y la lista de incidentes con su duración.

La cuenta va en plan gratuito y ahí se queda. Es una regla del proyecto: si hay
que pagar, no se hace. Lo que el plan gratuito no da está dicho arriba, en el
umbral.

El aviso llega al correo del dueño del club. Hoy hay una sola persona de
guardia, así que no hay rotación que decidir; es la pregunta abierta 4 del PRD y
sigue abierta para cuando entre más gente.

Comprobado el 11 de septiembre de 2026: se dio de alta un monitor de prueba
contra una ruta inexistente del mismo dominio, el correo de caída llegó, y el
monitor de prueba se borró. El aviso funciona, no solo está configurado.

### La ventana de mantenimiento

El mantenimiento planificado cae **fuera de las horas de entrenamiento del
club** y se anuncia con 48 horas (NFR-003). Las horas, en zona
`Australia/Melbourne`:

| Día    | Horario     |
| ------ | ----------- |
| Martes | 18:00–22:00 |
| Jueves | 18:00–22:00 |
| Sábado | 08:00–13:00 |

Esta tabla es una copia de cortesía. La fuente es
`src/lib/training-hours.ts`, que las declara como dato y responde si un
instante cae dentro de un entrenamiento. Si alguna vez discrepan, manda el
módulo: tiene tests y la tabla no.

La zona importa y es la trampa de esta sección. Melbourne alterna AEST (UTC+10)
y AEDT (UTC+11), así que un cálculo con desfase fijo mueve el entrenamiento de
las 18:00 a las 17:00 media temporada. Por eso el módulo convierte por nombre de
zona y nunca por aritmética de horas.

## Credenciales

Ninguna clave de ningún proyecto vive en este documento ni en ningún otro
archivo versionado del repositorio.

- **En local:** credenciales de `volleytip-clubs-dev` o de la base local en Docker
  (`docs/onboarding-equipo.md`, sección 3.2), en `.env.local`, fuera de git.
  Las de la base local las da `npx supabase status`. Qué variable hace falta
  y para qué sirve se describe en `.env.example`, sin valores reales (issue
  #90).
- **En CI:** ninguna de `volleytip-clubs-dev`. `checks.yml` y la visual levantan un
  Supabase local por corrida y sacan sus credenciales de `supabase status`,
  dentro del propio runner. Lo único que CI lee de los secretos del
  repositorio son las llaves de prueba de Stripe. Por qué y qué lo compensa
  está en "CI escribe en su propio Supabase local".
- **De producción:** no viven en el portátil de nadie. Van a los secretos del
  despliegue (Vercel, puestos el 11 de septiembre de 2026; la clave de Resend,
  el 14 de septiembre de 2026) y a los del repositorio (GitHub Actions, cuando
  el #94 los necesite). Poner una credencial
  de producción en `.env.local` hace fallar la suite entera por el guardia de
  entorno, y eso es deliberado.
- **Password de la base de producción:** no se fijó al crear el proyecto por
  API. Cuando el #94 lo necesite, se genera en el dashboard (Settings →
  Database → Reset database password) y se pega como secreto del repositorio.

## Secretos por entorno (issue #92)

Basta con configurar una variable en el ámbito equivocado para que el preview
de un PR cualquiera escriba en la base de producción, y el fallo es silencioso:
todo sigue funcionando, sólo que contra la base que no era. Por eso la
separación no vive en la cabeza de nadie sino en `entornos.json`, el manifiesto
de entornos, que declara para cada variable de qué origen sale en local,
preview, producción y CI.

El manifiesto marca dos cosas por variable. `secret` es lo que nunca puede
llegar al navegador. `writeCredential` es lo que puede escribir en una base de
Supabase de este proyecto. Y marca `volleytip-clubs-prod` como origen de producción.
Con esas tres marcas, `tests/unit/entornos-manifest.test.ts` comprueba dos
reglas y nombra la variable culpable cuando alguna se rompe:

1. Sólo el entorno de producción admite orígenes de producción. Poner el ref o
   la llave de `volleytip-clubs-prod` en preview, en local o en CI deja el test en
   rojo.
2. Preview no lleva ninguna credencial de escritura, ni siquiera la de
   desarrollo.

Todo entorno que sí admita credenciales de escritura tiene que decir por qué,
en el campo `whyWriteCredentials` del manifiesto. No es documentación de
cortesía: `parseEnvironmentManifest` rechaza el manifiesto sin ese texto, para
que quien encienda el interruptor se encuentre antes con el razonamiento.

### CI escribe en su propio Supabase local

Hasta el issue #149 el entorno `ci` no llevaba ninguna credencial. La
consecuencia no era que CI probara menos: era que probaba **menos de lo que
parecía**. Desde el #135 casi toda pantalla vive detrás de la frontera de
sesión, y el arranque de Playwright abre esa sesión creando un miembro de
verdad. Sin llave de servicio no podía crearlo, así que esas pruebas se
saltaban y el check salía verde sobre capturas que nadie comparó. Pasó en el
PR #148, sobre una pantalla nueva sin ninguna línea base de Linux. Lo mismo
con las pruebas de integración y de RLS.

Por eso `ci` admite credenciales de escritura. Del #149 al #536 eran las de
`volleytip-clubs-dev`, y con varios PR a la vez la base compartida se saturaba: la
cola de turnos (#507) ordenaba las corridas para que no coincidieran. Desde el
E20 ya no hace falta. `checks` y cada tanda de la visual levantan un Supabase
local por corrida con la acción `.github/actions/supabase-local`, siembran ahí lo que necesitan y lo
tiran al terminar. Dos PR abiertos a la vez corren sus checks y sus visuales
en paralelo, sin esperar a nadie, y el #538 quitó la cola.

Lo que lo compensa:

- La llave de servicio de CI es la que la CLI genera para esa base desechable.
  No apunta a ningún proyecto de Supabase del club y muere con el runner. En
  el manifiesto su origen es `supabase-local`, marcado `perRun`, y por eso no
  sale en la tabla de rotación: no hay ningún sitio donde rotarla.
- El guardia de entorno (`src/lib/supabase/environment-guard.ts`), enganchado
  en `vitest.setup.ts` y en el arranque de Playwright, sólo admite la URL del
  Supabase local de la CLI y la de `volleytip-clubs-dev`. Una URL equivocada
  detiene la corrida entera antes de que ningún test escriba, y si apunta a
  producción el mensaje lo dice con ese nombre.
- La regla 1 sigue intacta: un origen de producción en `ci` deja el test del
  manifiesto en rojo. Producción sólo entra por `ci-produccion`, el entorno
  protegido de Actions.
- Faltar no es un salto silencioso. En CI, `decideSupabaseCredentials`
  (`tests/support/supabase-credentials.ts`) lanza en vez de saltarse, así que
  un Supabase local que no arrancó se ve como un fallo y no como una corrida
  verde.

**Las máquinas siguen con `volleytip-clubs-dev`.** Quien corre a mano
`RUN_INTEGRATION_TESTS=1 npm test` o `npx playwright test` en su portátil lo
hace contra dev, con las credenciales de su `.env.local`. Ahí la reserva de
socios de prueba (`tests/support/test-member-pool.ts`, #415) sigue haciendo
falta: cada identidad nueva de Auth cuenta como usuario del mes aunque se
borre. Los secretos de dev siguen en el repositorio para quien los necesite,
pero ningún workflow se los pasa a sus tests, y
`tests/unit/workflows/dev-queue.test.ts` falla si alguno vuelve a hacerlo.

Preview no cambia: sigue sin ninguna credencial de escritura.

**Qué pasa con un PR desde un fork.** Este repositorio es público, así que
cualquiera puede abrir un PR desde un fork, y GitHub no le entrega secretos a
ese PR: un fork corre `checks` sin secretos. El Supabase de CI no los necesita,
porque cada corrida levanta el suyo. Las llaves de prueba de Stripe sí salen de
los secretos del repositorio: sin ellas, las pruebas que hablan con Stripe de
verdad se saltan y lo avisan con un ⚠ en el log. La salida no es saltarse la
suite para que el fork salga verde, porque eso es el agujero que el #149 cerró;
es decidir explícitamente qué corre sin credenciales, con la condición escrita
en el workflow.

### Qué se pega en cada ámbito de Vercel

| Variable                        | Preview               | Production             |
| ------------------------------- | --------------------- | ---------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | `volleytip-clubs-dev` | `volleytip-clubs-prod` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `volleytip-clubs-dev` | `volleytip-clubs-prod` |
| `SUPABASE_SERVICE_ROLE_KEY`     | no se pone            | `volleytip-clubs-prod` |
| `RESEND_API_KEY`                | no se pone            | `resend`               |
| `EMAIL_FROM`                    | no se pone            | `resend`               |
| `STRIPE_SECRET_KEY`             | no se pone            | `stripe-test`          |
| `STRIPE_WEBHOOK_SECRET`         | no se pone            | `stripe-test`          |
| `STRIPE_PRICE_FULL`             | no se pone            | `stripe-test`          |
| `STRIPE_PRICE_STUDENT`          | no se pone            | `stripe-test`          |
| `STRIPE_PRICE_CASUAL_SESSION`   | no se pone            | `stripe-test`          |

Las dos primeras salen de Supabase Dashboard → el proyecto que toque → Project
Settings → API. La tercera, del mismo sitio, y sólo en Production. Las dos de
Resend se explican en "Correo transaccional", y las cuatro de Stripe en "Pagos
con Stripe".

**Ojo al ámbito Development de Vercel.** Existe, y es el que la integración de
Supabase habría rellenado sola. Se deja vacío a propósito: en este proyecto el
desarrollo pasa en `.env.local`, no en `vercel dev`, así que una credencial ahí
sería una copia más que rotar y que nadie usa.

### Preview no tiene llave de servicio, y es deliberado

`SUPABASE_SERVICE_ROLE_KEY` no se configura en el ámbito Preview. Un preview
sirve para mirar la aplicación, y para eso alcanza la llave anónima con RLS
por delante.

Eso resuelve además el caso del **PR que viene de un fork**. Un preview de un
fork se construye con las variables del ámbito Preview, las mismas que
cualquier otro preview; si ahí no hay ninguna credencial de escritura, el fork
tampoco puede recibirla. La garantía es de construcción, no de confianza, y el
test la vigila.

Si algún día un endpoint de servidor necesita la llave de servicio, en preview
no la va a encontrar, y lo que ocurre entonces está escrito:
`createServiceRoleClient` lanza un error que nombra la variable que falta
(`src/lib/supabase/service-client.ts`). Falla diciendo por qué, que es lo que
se le pide a un preview de un fork. Lo que no se hace nunca es rellenarla con
la de desarrollo para que "avance".

### La llave de servicio no sale del servidor

`npm run check:client-bundle` revisa los dos sitios de los que el navegador se
lleva algo, y falla nombrando el archivo si encuentra el nombre de una variable
secreta o una clave de servidor pegada como literal. `checks.yml` lo corre en
cada PR, después del build: revisar el código fuente diría qué se pretendía
publicar, no qué se publicó.

Los dos sitios son `.next/static`, que es el JavaScript que el navegador
descarga, y `.next/server/app`, donde viven el HTML prerenderizado y los
payloads RSC. El segundo se llama `server` y aun así viaja al navegador, así
que revisar sólo el primero dejaría fuera una clave incrustada en el HTML.

El chequeo falla cerrado. Un directorio que no existe es un error y no un
bundle limpio: un build interrumpido y un build sin secretos se ven igual desde
fuera. Un `.next/static` sin JavaScript también, porque eso no lo deja nunca un
build sano. Lo que sí se admite vacío es el HTML prerenderizado, que puede no
existir el día que todas las rutas sean dinámicas. Por eso el comando dice
cuántos archivos revisó, no sólo que no encontró nada.

Busca sobre todo nombres de variable y no valores. El nombre sólo aparece en el
bundle si llegó hasta ahí el módulo de servidor que lo menciona, que es
exactamente el error que se quiere cazar: un componente de cliente importando
código de servidor.

Con los valores hay que hilar más fino, porque la llave anónima viaja al
navegador con todo derecho y en el formato clásico de Supabase tiene la misma
forma que la de servicio: las dos son un JWT del mismo proyecto. Por la forma
no se distinguen, así que el chequeo abre el payload de cada JWT que encuentra
y falla sólo si el rol que declara es `service_role`. Del formato nuevo, en
cambio, basta el prefijo de las claves secretas, que no se parece al de las
publicables.

Hoy el bundle no contiene ninguna de las dos cosas, y tampoco contiene ninguna
variable de Supabase: la aplicación todavía es un esqueleto y ningún componente
de cliente habla con la base. El chequeo importa a partir de E2, cuando el
navegador empiece a autenticar.

## Correo transaccional (issue #137)

El proveedor es **Resend**, decidido el 11 de septiembre de 2026. Su plan
gratuito da 3.000 correos al mes con tope de 100 al día, que sobra para el
volumen del club. Por él salen los dos correos que manda hoy la aplicación: el
enlace de recuperación de contraseña y el de confirmación de la cuenta. El
servicio de correo incorporado de Supabase ya no manda nada de la aplicación:
corta a 2 mensajes por hora y se niega a escribir fuera del equipo del
proyecto.

El código vive en `src/lib/email/`: `resend-email-sender.ts` hace el envío y
`email-templates.ts` arma cada correo en HTML y en texto plano a partir del
mismo contenido. Supabase sólo emite los enlaces, sin mandarlos.

**Dos variables, y sólo en el ámbito Production de Vercel.** Pegadas el 14 de
septiembre de 2026.

- `RESEND_API_KEY`: la clave de la API, secreta. Se crea en el panel de Resend,
  API Keys, con permiso de envío.
- `EMAIL_FROM`: el remitente, `Victoria Seadragons <seadragons@volleytip.com>`.
  No es secreta, sale en la cabecera de cada correo.

El remitente es un préstamo. `volleytip.com` es un dominio del dueño, ya
verificado en su cuenta de Resend, y se usa mientras el club no tenga dominio
propio (pregunta abierta del PRD de E2). Cuando lo tenga, se verifica en Resend
y se cambia `EMAIL_FROM`; el código no se toca.

**Por qué no existen en preview, en local ni en CI.** Un preview con la clave
mandaría correos de verdad a direcciones de prueba y gastaría el cupo del mes.
En `entornos.json` las dos salen del origen `resend`, marcado como de
producción, así que la regla 1 del manifiesto deja el test en rojo si alguien
las declara en otro entorno. Los tests usan un doble y no necesitan la clave.
La app que ataca la suite de aislamiento en CI arranca con
`tests/support/fake-email-provider.cjs`, que pone valores de mentira a las dos
y contesta en lugar de Resend.
Ninguna de las dos lleva el prefijo `NEXT_PUBLIC_`: el navegador no manda
correos, y `npm run check:client-bundle` busca `RESEND_API_KEY` en el bundle
como a cualquier otra variable secreta.

**Qué pasa sin ellas.** Nada falla al arrancar, a propósito: un preview sin
clave es el caso normal y no puede quedarse sin servir páginas. Falla el envío,
y dice por qué:

- Pedir la recuperación de contraseña responde 503 con un mensaje que nombra
  la variable que falta y dónde se pone.
- El registro y el reenvío de la confirmación siguen respondiendo lo mismo,
  porque su respuesta no puede delatar qué direcciones tienen cuenta (#147). El
  motivo, con el nombre de la variable, queda en el registro del servidor.

**El reenvío de la confirmación tiene límite.** Con el servicio incorporado de
Supabase el tope llegaba solo; con Resend no. `POST /api/v1/auth/confirmation-email`
es público, y sin límite un bucle llenaría un buzón ajeno y agotaría los 100
correos del día que también usa la recuperación. Admite 3 por correo cada 15
minutos, igual que la recuperación, y lo cuenta la tabla
`confirmation_email_requests` (migración 0006). A la cuarta responde 429, exista
o no la cuenta.

`writeCredential` sigue en `false` para la clave de Resend. Ese campo significa
"puede escribir en una base de Supabase de este proyecto", y esta clave no
puede. Mandar correo en nombre del club también es un poder que cuesta caro
equivocar, pero lo que la separa de preview es su origen de producción, no ese
campo.

## Pagos con Stripe (issue #452)

Las cuotas se cobran con Stripe (E12, `docs/prd/e12-stripe-base.md`). Son
cuatro variables, puestas por el dueño el 2 de octubre de 2026 en `.env.local`,
en los secretos del repositorio y en el ámbito Production de Vercel:

- `STRIPE_SECRET_KEY`: la llave secreta de la API (`sk_test_...`). Dashboard de
  Stripe, Developers, API keys.
- `STRIPE_WEBHOOK_SECRET`: el secreto con el que Stripe firma cada webhook
  (`whsec_...`). Developers, Webhooks, el endpoint
  `/api/v1/stripe/webhook`, Signing secret. En local vale el que imprime
  `stripe listen --forward-to localhost:3417/api/v1/stripe/webhook`.
- `STRIPE_PRICE_FULL` y `STRIPE_PRICE_STUDENT`: el id (`price_...`) del precio
  mensual en AUD de cada plan, en Product catalog. No son secretos.
- `STRIPE_PRICE_CASUAL_SESSION`: el id (`price_...`) del precio de pago único de
  una sesión Casual, 15 AUD. Un pack se vende como ese precio por la cantidad
  de sesiones (E13). Puesto por el dueño el 2 de octubre de 2026.

Los importes que enseña la aplicación salen de esos tres precios de Stripe, no
del código (#486), con una caché del servidor de diez minutos. Cambiar un
precio del club es crear un `Price` nuevo en Stripe y cambiar su id en la
variable. Un precio que no está en AUD, o que no es mensual (Full, Student) o
de pago único (sesión Casual), se enseña como "Precio no disponible" y queda
anotado en el log del servidor.

**Hoy todo es modo de prueba, también en producción.** El webhook de prueba
apunta a producción a propósito, para que el equipo pruebe pagos con tarjeta de
prueba mientras no haya socios reales. Por eso el origen es `stripe-test` en
los tres ámbitos y no cuenta como de producción. El día que el club cobre de
verdad, Production recibe las llaves reales (`sk_live_...`) y el manifiesto
gana un origen de producción para ellas, que la regla 1 mantendrá fuera de
local y de CI.

Ninguna de las dos llaves es `writeCredential`: ese campo habla de escribir en
una base de Supabase, y estas escriben en Stripe. Preview no recibe ninguna,
y sin ellas el webhook responde 503 con `reason: "stripe_not_configured"`: el
resto de la aplicación sigue sirviendo.

## Rotación de credenciales

Cuando una clave se rota hay que cambiarla en **todos** los sitios donde vive,
o medio sistema se queda con la vieja. Esta es la lista, una fila por sitio.
Sale de `entornos.json` y `tests/unit/entornos-doc.test.ts` falla si la tabla y
el manifiesto se separan.

| Variable                     | Entorno       | Dónde se cambia                                                                                      |
| ---------------------------- | ------------- | ---------------------------------------------------------------------------------------------------- |
| `SUPABASE_SERVICE_ROLE_KEY`  | local         | .env.local, en la máquina de quien desarrolla, fuera de git                                          |
| `SUPABASE_SERVICE_ROLE_KEY`  | production    | Vercel, proyecto volleytip-clubs, Settings, Environment Variables, ámbito Production                 |
| `SUPABASE_ACCESS_TOKEN`      | local         | .env.local, en la máquina de quien desarrolla, fuera de git                                          |
| `SUPABASE_DEV_DB_URL`        | local         | .env.local, en la máquina de quien desarrolla, fuera de git                                          |
| `SUPABASE_PRODUCTION_DB_URL` | ci-produccion | GitHub, repositorio volleytip-clubs, Settings, Environments, entorno Production, Environment secrets |
| `RESEND_API_KEY`             | production    | Vercel, proyecto volleytip-clubs, Settings, Environment Variables, ámbito Production                 |
| `STRIPE_SECRET_KEY`          | local         | .env.local, en la máquina de quien desarrolla, fuera de git                                          |
| `STRIPE_SECRET_KEY`          | production    | Vercel, proyecto volleytip-clubs, Settings, Environment Variables, ámbito Production                 |
| `STRIPE_SECRET_KEY`          | ci            | GitHub, repositorio volleytip-clubs, Settings, Secrets and variables, Actions                        |
| `STRIPE_WEBHOOK_SECRET`      | local         | .env.local, en la máquina de quien desarrolla, fuera de git                                          |
| `STRIPE_WEBHOOK_SECRET`      | production    | Vercel, proyecto volleytip-clubs, Settings, Environment Variables, ámbito Production                 |
| `STRIPE_WEBHOOK_SECRET`      | ci            | GitHub, repositorio volleytip-clubs, Settings, Secrets and variables, Actions                        |

El orden importa. Primero se genera la clave nueva, después se actualiza cada
fila de la tabla, y sólo al final se revoca la vieja: al revés deja la
aplicación caída durante el hueco. Un despliegue de Vercel toma las variables
al construirse, así que después de cambiarlas hay que redesplegar; editarlas no
basta.

La clave de Resend sigue el mismo orden: se crea la nueva en el panel de Resend
(API Keys), se pega en Vercel, se redespliega, se comprueba que llega un correo
de recuperación, y sólo entonces se borra la vieja en Resend.

Las variables públicas no se rotan, se sustituyen: cambiar el ref de Supabase
significa cambiar de proyecto, y eso es una migración, no una rotación.

## Migraciones

El esquema de producción se sembró a mano el 8 de septiembre de 2026, por MCP,
porque no había otra vía. **Fue un arranque, no el procedimiento.** Desde el
issue #94 las migraciones llegan a producción por el mismo camino que el
código, sin pasar por la sesión de nadie, en cuanto exista el secreto de
producción (ver más abajo).

Los dos proyectos tienen la misma lista de migraciones por nombre
(`0001_clubs`, `0002_audit_log`). Las marcas de versión difieren, porque cada
proyecto las sella con la fecha en que las recibió; lo que tiene que coincidir
es el conjunto de nombres.

### Comprobadas en cada PR (issue #93)

`migrations.yml` levanta un Postgres limpio dentro del propio runner y aplica
todo el histórico en orden de nombre con `scripts/apply-migrations.sh`. Si
alguna migración no aplica limpia, el PR queda en rojo. El job no habla con
ninguna base real ni recibe ningún secreto, y corre aunque el PR no traiga
migraciones nuevas: lo que se comprueba es que el histórico completo sigue
aplicando.

Después de aplicarlas compara el esquema resultante contra
`supabase/ci/schema-expected.txt`, que es lo que el repositorio declara tener.
Una migración editada después de haberse aplicado a mano aplica limpia sobre una
base vacía y deja otro esquema: esa es la diferencia que este paso caza. **Al
añadir una migración hay que regenerar ese archivo**, y el propio fallo dice
cómo: `bash scripts/check-schema-snapshot.sh --write` si tienes Postgres, o
copiando del log la descripción completa que el job imprime cuando no coincide.

Para reproducirlo contra un Postgres local:

```bash
export DATABASE_URL=postgresql://postgres@127.0.0.1:5432/una_base_vacia
psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --file supabase/ci/roles.sql
bash scripts/apply-migrations.sh
bash scripts/check-schema-snapshot.sh
```

Dos avisos para quien regenere el archivo desde su máquina. Hazlo contra un
Postgres 17, la misma versión mayor que usa el job: la descripción sale del
catálogo, pero el texto de un `CREATE INDEX` o de una restricción ha cambiado de
formato entre versiones mayores, y regenerar con un 16 deja el check rojo sin
que nadie haya tocado el esquema. Y conéctate con un superusuario llamado
`postgres`: las líneas `grant ... postgres ...` llevan el nombre del rol dueño,
así que con otro nombre (Homebrew crea el tuyo) verás siete líneas de diferencia
que no son un cambio de esquema.

`supabase/ci/roles.sql` monta el sustrato que Supabase trae de fábrica y un
Postgres pelado no tiene; sin él las migraciones fallan por el motivo
equivocado. Son dos cosas: los roles de la API (`anon`, `authenticated`,
`service_role`) y, desde `0003_members`, lo mínimo del esquema `auth` que el
repositorio referencia (la tabla `auth.users` a la que apunta `members.user_id`
y la función `auth.uid()` que llaman sus policies). No es una réplica de
Supabase Auth y no pretende serlo: ahí no hay contraseñas ni sesiones, porque
ninguna migración las toca. Cuando una migración necesite algo más de `auth`,
lo que se amplía es `roles.sql`, no la migración.

Los tests que necesitan una base se saltan solos mientras no exista
`MIGRATIONS_TEST_DATABASE_URL`, así que `npm test` pasa igual en una máquina sin
Postgres. En el workflow de migraciones no se pueden saltar:
`REQUIRE_MIGRATIONS_POSTGRES=1` convierte el salto en un fallo, porque ahí son
media cobertura de la comprobación. Son los de
`tests/unit/scripts/apply-migrations.test.ts` (el aplicador) y los de
`tests/unit/supabase/` (lo que cada migración promete: restricciones,
privilegios y policies). Estos últimos comprueban lo que cada migración promete contra un Postgres pelado. Las policies de punta a punta las comprueba `checks`, que corre `tests/rls/` contra su propio Supabase local (#536).

### Por qué el esquema declarado concede tanto a `anon`

`schema-expected.txt` dice, por ejemplo, `grant clubs anon DELETE`, y eso no es
un descuido ni una intención: es lo que la base tiene. En un Supabase de verdad
toda tabla nueva del esquema `public` nace con TODOS los privilegios concedidos
a los tres roles de la API, porque así está el `pg_default_acl` del proyecto. El
sustrato de CI lo reproduce desde `0003_members` (`alter default privileges` en
`roles.sql`), y por eso el archivo lo refleja.

Quien mande sigue siendo RLS, y sin policy niega. Pero RLS sólo filtra filas:
`truncate`, `trigger` y `references` se le escapan, y son tres de los siete
privilegios que la ACL por defecto reparte. `0003_members` se los quita a
`members` con un `revoke` explícito; `clubs` y `audit_log` todavía no, y da para
un ticket pequeño.

Reproducir el `pg_default_acl` no es cosmético. Sin él el sustrato sería más
seguro que producción, que es lo peor que puede ser: un `revoke` que en la base
real es lo único que impide que un miembro se cambie el rol aquí no haría nada,
y su test pasaría por la ausencia del privilegio en vez de por la migración.

Para correr esos tests contra un Postgres local hace falta un superusuario que
pueda crear bases, y se conectan a ellas con el sustrato ya aplicado:

```bash
export MIGRATIONS_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:5432/postgres
npx vitest run tests/unit/scripts/apply-migrations.test.ts "tests/unit/supabase/"
```

Un worker de la fábrica no usa el de la máquina: levanta uno propio con
`bash scripts/test-postgres.sh start`, en el puerto 55000 más las tres últimas
cifras de su ticket, y lo para con `stop`, que borra también sus datos. El
script vuelve en cuanto el servidor acepta conexiones. Antes cada worker lo
improvisaba con un `sleep` en un shell en segundo plano, y `claude -p` no
termina mientras quede uno vivo. Si aun así pasa, `process-backlog.sh` cierra
al worker cuando el PR que abrió está abierto y su sesión lleva 30 minutos callada
(`IDLE_AFTER_PR_MINUTES`).

### Aplicadas al mergear a main (issue #94)

`migraciones-produccion.yml` aplica el histórico a `volleytip-clubs-prod` cuando un
merge a `main` trae cambios en `supabase/migrations/`. Es el único camino por el
que una migración llega a producción.

**Pendiente mientras nadie ponga el secreto.** El workflow está en el
repositorio, pero `SUPABASE_PRODUCTION_DB_URL` no existe todavía en Settings,
Environments, Production. Hasta que alguien lo cree, la primera corrida falla en
el paso que lo comprueba y ninguna migración llega sola. Este párrafo se borra
en el mismo commit en que se ponga el secreto.

Cómo está armado y por qué:

- **Sólo `push` a `main`, y sólo si cambiaron las migraciones.** Un merge que no
  toca `supabase/migrations/` no ejecuta nada contra la base con datos reales.
  Ojo con el caso que eso deja fuera: regenerar `supabase/ci/schema-expected.txt`
  sin añadir una migración no vuelve a comprobar producción contra la
  descripción nueva. Lo hará el siguiente merge que traiga una migración, y
  mientras tanto está el comando de la sección siguiente.
- **`concurrency` sin cancelación.** Dos merges seguidos se ponen en fila: el
  segundo espera al primero. Cancelar al primero lo dejaría a medio aplicar, y
  el estado de producción pasaría a depender de en qué migración lo pillara el
  corte.
- **Ningún paso perdona un fallo.** Sin `continue-on-error` y sin `|| true`: una
  migración que revienta en producción deja el workflow en rojo y el log con el
  error de psql. No hay rollback automático, a propósito. Lo arregla una
  persona, que es quien puede decidir si el arreglo es otra migración o
  restaurar.
- **La credencial no está en el repositorio ni en los secretos generales.** El
  job declara el entorno `Production` de Actions y lee
  `SUPABASE_PRODUCTION_DB_URL` de ahí. Los secretos generales los lee cualquier
  workflow, el de un PR incluido; los del entorno sólo el job que lo declara.
- **Después de aplicar, compara.** El mismo `check-schema-snapshot.sh` del PR
  corre contra producción: aplicar sin error no garantiza haber dejado el
  esquema que el repositorio declara. La comparación vale porque los dos lados
  son Postgres 17 (comprobado el 11 de septiembre de 2026: `volleytip-clubs-prod`
  corre 17.6 y el contenedor del PR es `postgres:17`). El día que Supabase suba
  de mayor, el texto de una restricción puede cambiar de formato y este paso
  saldrá rojo sin que nadie haya tocado el esquema; lo que se regenera entonces
  es `supabase/ci/schema-expected.txt`.

Aplicar el histórico completo en cada corrida es seguro porque toda migración de
este repositorio es idempotente (`create table if not exists`, `drop policy if
exists` antes de crearla, `on conflict do nothing` en las semillas). Eso lo
prueba `tests/unit/scripts/apply-migrations.test.ts` contra un Postgres de
verdad en cada PR: aplicar dos veces no cambia el esquema ni duplica la semilla.
Una migración nueva que no cumpla esa regla rompe el PR, no producción.

### Si el repositorio y producción divergieron

La pregunta tiene tres respuestas distintas y el comando las distingue:

```bash
DATABASE_URL="<conexión a volleytip-clubs-prod>" bash scripts/check-schema-snapshot.sh
```

Escribe en stdout una palabra y sale en verde sólo con la primera:

| Respuesta                 | Qué pasó                                            | Quién lo arregla                                        |
| ------------------------- | --------------------------------------------------- | ------------------------------------------------------- |
| `iguales`                 | la base tiene lo que el repositorio declara         | nadie                                                   |
| `repositorio-por-delante` | a la base le faltan objetos declarados              | el workflow, aplicando las migraciones pendientes       |
| `base-por-delante`        | la base tiene objetos que el repositorio no declara | una persona: alguien la tocó por fuera de una migración |
| `divergieron`             | cada lado tiene algo que el otro no                 | una persona, mirando el diff que el propio comando saca |

Nadie tiene esa conexión guardada en su máquina, y así debe seguir: para correrlo
a mano hay que ir al dashboard de Supabase por la cadena de conexión en ese
momento. La vía sin credenciales es mirar la última corrida del workflow, que
hace exactamente esta comprobación después de cada migración aplicada.

## El primer Admin del club

Toda cuenta nace Player (FR-008) y solo un Admin puede cambiar roles (E3,
`docs/prd/e3-roles-rbac.md`). Un club recién desplegado no tiene ningún Admin,
así que el primero se crea a mano con una sentencia SQL (RF-10). Es un acto
manual y se hace una sola vez por proyecto: una vez en `volleytip-clubs-prod` para el
club de verdad y, si hace falta, una vez en `volleytip-clubs-dev` para probar. Si ya
existe algún Admin, no se usa esta vía.

Dónde se ejecuta: dashboard de Supabase, el proyecto que toque
(`volleytip-clubs-dev` o `volleytip-clubs-prod`), **SQL Editor**. Mira el nombre del
proyecto arriba a la izquierda antes de pulsar Run; es la misma sentencia en los
dos y nada la detiene si te equivocas de pestaña.

La persona tiene que haberse registrado y completado su cuenta antes. Una
cuenta `incomplete` no puede administrar (la frontera de cuentas incompletas se
aplica antes que la de roles), y por eso la sentencia exige `active`.

**1. Comprueba el correo.** Sustituye `admin@example.com` por el correo con el
que la persona se registró, en minúsculas: Supabase Auth guarda los correos así
y `members.email` es copia de ese valor.

```sql
select id, full_name, email, role, account_status
from public.members
where email = 'admin@example.com';
```

Tiene que salir exactamente una fila, con `account_status = 'active'`. Si no
sale ninguna, el correo está mal escrito o la persona no se ha registrado. Si
sale `incomplete`, falta que termine el registro. En cualquiera de esos casos
no sigas.

**2. Nómbrala Admin.**

```sql
update public.members
set role = 'Admin'
where email = 'admin@example.com'
  and account_status = 'active'
returning id, full_name, email, role;
```

El `returning` muestra la fila cambiada. Debe ser una sola, la misma que viste
en el primer paso. `'Admin'` va con esa grafía exacta: la restricción de
`members.role` (`0003_members.sql`) rechaza cualquier otra. El rol se lee del
servidor en cada petición, así que la persona no necesita cerrar sesión.

**Después del primero**, los demás Admin se nombran desde la aplicación, en la
pantalla de Administración (`/administracion`), aprobando una solicitud de rol
o cambiando el rol de un miembro. Esa vía sí deja rastro. El cambio a mano de esta
sección no queda en la bitácora (`public.audit_log`): la entrada `role.changed` la
escribe la aplicación, no la base, y la sentencia no pasa por la aplicación.
Si hace falta constancia, anótala fuera (quién, qué correo, qué día).

## Buckets de Storage

Todos los buckets que existen en la base, y si cada uno se abre sin sesión.
Dos tests leen esta tabla: `tests/unit/isolation/buckets-doc.test.ts` la compara
con las migraciones y `tests/isolation/storage.isolation.test.ts` con la base.
Un bucket nuevo entra aquí en el mismo PR que lo crea.

| Bucket                     | Visibilidad | Lo crea                                         | Qué guarda y por qué tiene esa visibilidad                                                                                                                                                   |
| -------------------------- | ----------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `club-logos`               | público     | `supabase/migrations/0024_club_logos.sql`       | El logo de cada club. Se ve antes de entrar y en los correos, donde no hay sesión.                                                                                                           |
| `event-covers`             | privado     | `supabase/migrations/0072_event_covers.sql`     | Las imágenes de eventos y series. Sólo las ve la audiencia del evento, con una dirección firmada.                                                                                            |
| `member-photos`            | privado     | `supabase/migrations/0018_member_photos.sql`    | Las fotos de los socios, muchos menores. Cada socio sólo alcanza su carpeta; a los demás se las enseña el servidor con una dirección firmada.                                                |
| `news-attachments`         | privado     | `supabase/migrations/0030_news_attachments.sql` | Los adjuntos, las portadas y las imágenes del texto de las noticias. Sólo los ve la audiencia de la noticia.                                                                                 |
| `training-exercise-images` | público     | `supabase/migrations/0083_training.sql`         | Las fotos de la biblioteca general de ejercicios, que es la misma para todos los clubes. También las de los ejercicios de cada club, que no deberían abrirse desde otro: fuga conocida, #46. |
| `test-member-pool`         | privado     | `tests/support/supabase-test-member-pool.ts`    | Los arrendamientos de la reserva de socios de prueba. Sólo existe donde corren los tests, así que producción no lo tiene, y la suite de aislamiento no lo ataca.                             |

## Una trampa del plan Free

Free pausa un proyecto tras una semana sin actividad. Producción iba a estar
vacía y sin tráfico hasta que E2 traiga autenticación, así que era probable
encontrarla pausada y tener que restaurarla desde el dashboard. Dejó de ser un
riesgo el 11 de septiembre de 2026: el monitoreo descrito arriba consulta
`/api/v1/health` cada cinco minutos, y esa consulta llega a la base. Desarrollo
sí se puede pausar, porque nadie lo vigila.

## Catálogo de variables (issue #90)

Para cada variable, en qué entornos vive y quién la pone. Esto es la versión en
prosa: la que leen los tests es `entornos.json`, y las dos no pueden separarse
sin que la suite se ponga en rojo.

Los cinco entornos posibles:

- **Local**: la máquina de quien desarrolla, en `.env.local` (nunca
  commiteado).
- **Preview**: el despliegue de Vercel que se genera por cada PR abierto. Sus
  variables apuntan a `volleytip-clubs-dev` desde el 11 de septiembre de 2026.
- **Producción**: el despliegue de Vercel que sirve desde `main`, conectado a
  `volleytip-clubs-prod` desde el 11 de septiembre de 2026. Comprobado ese día
  contra los dos despliegues: cada uno devuelve el ref del proyecto que le
  toca.
- **CI**: los secretos del repositorio, que lee cualquier workflow de GitHub
  Actions (`.github/workflows/`), incluido el que construye un PR.
- **CI de producción** (`ci-produccion` en el manifiesto): los secretos del
  entorno `Production` de Actions, que sólo recibe el job que declara ese
  entorno. Es la única puerta por la que una credencial de producción entra en
  CI, y existe para que las migraciones puedan aplicarse solas sin abrirle
  producción a todo lo que corra en Actions.

`NEXT_PUBLIC_SUPABASE_URL`: en local, `.env.local` apunta a `volleytip-clubs-dev`
o a la base local en Docker (`http://127.0.0.1:54321`).
En preview, apunta a `volleytip-clubs-dev`, **nunca** al proyecto de producción. En
producción, apunta a `volleytip-clubs-prod`. En CI, la del Supabase local que levanta cada corrida (#538), sacada de `supabase status` dentro del runner: nadie la pega en Actions. Sin ella, las pruebas que hablan con la base se saltaban y su check salía verde sin haber probado nada (#149). La pone quien desarrolla en local, y en Vercel quien administre el proyecto.

`NEXT_PUBLIC_SUPABASE_ANON_KEY`: en local, la del proyecto `volleytip-clubs-dev` o
la que da `npx supabase status` para la base local.
En preview, la misma llave anónima de `volleytip-clubs-dev`. En producción, la
llave anónima de `volleytip-clubs-prod`, distinta a la de desarrollo. En CI, la del Supabase local de cada corrida, igual que la anterior. La pone quien desarrolla en local, y en Vercel quien administre el proyecto.

`SUPABASE_SERVICE_ROLE_KEY`: la llave de servicio, la única que se salta
RLS. En local, la de `volleytip-clubs-dev` o la de la base local, en `.env.local`,
nunca en un `.env`
versionado. **En preview no existe**, ni siquiera la de desarrollo: es lo que
impide que el preview de un fork reciba una credencial de escritura (ver
"Secretos por entorno"). En producción, la de `volleytip-clubs-prod`, nunca la misma
que desarrollo. En CI, la del Supabase local de cada corrida (#538), para que el arranque de Playwright pueda crear el miembro con el que entra a la aplicación (#149). Escribe en esa base desechable y muere con el runner. La pone quien desarrolla en local, y en Vercel quien administre el proyecto.

Esta es la variable a la que hay que tenerle respeto. Nunca lleva el prefijo
`NEXT_PUBLIC_`: con ese prefijo Next.js la metería en el bundle del navegador y
cualquiera podría leer y escribir toda la base saltándose RLS.
`tests/unit/env-example.test.ts` lo verifica. Solo se usa en código de servidor,
a través de `src/lib/supabase/service-client.ts`.

`SUPABASE_ACCESS_TOKEN`: en local, un token personal de cuenta completa (no
de proyecto). No aplica a preview ni a producción: no lo lee el runtime de la
aplicación, solo el CLI/MCP de quien desarrolla. Tampoco aplica a CI:
el CLI que levanta el Supabase local de cada corrida no necesita token de
cuenta. Cada quien genera el suyo en
Supabase Dashboard → Account → Access Tokens.

`SUPABASE_DEV_DB_URL`: opcional en local. Es la cadena de conexión de
`volleytip-clubs-dev` con la contraseña de la base, y sólo la lee
`npm run db:copy-dev` para copiar sus datos a la base local de Docker (#448).
El script sólo lee de ella, se niega si la cadena es de otro proyecto
(producción incluida) y nunca la imprime. No aplica a preview, a producción ni
a CI. Sale del panel de `volleytip-clubs-dev`, en **Connect → Session pooler**; la
contraseña la tiene quien administra el proyecto.

`APP_URL`: opcional en local (si no se pone, usa `http://localhost:3417`).
La leen `scripts/ui-preflight.sh` y las specs de Playwright para saber contra
qué servidor apuntar, y nadie más: la aplicación desplegada no la lee nunca.
Por eso no aplica a preview, a producción ni a CI, y ponerla en Vercel sería
configuración muerta. Quien necesite mover el puerto la exporta a mano.

`VERCEL_GIT_COMMIT_SHA`: el sha del commit que se está sirviendo. No se pone
nunca a mano: la inyecta el build de Vercel en preview y en producción. En
local y en CI no existe, y `GET /api/v1/health` devuelve `commit: null` en vez
de inventarse un valor. Es la única variable que el código lee y que no está en
`.env.example`, a propósito: escribirla en `.env.local` haría que el endpoint
afirmara servir un commit que no es el del disco. La exclusión está declarada
en `tests/support/env-vars.ts`, junto a su porqué.

`CI`: no se pone en local. En preview y producción la pone Vercel
automáticamente; en CI la pone GitHub Actions automáticamente. Nunca a mano,
nunca en `.env.local`.

`FABRICA_REUSE_SERVER`: opcional en local (`1` para reusar un `npm run dev`
ya corriendo). No aplica a preview, producción ni CI. La pone quien
desarrolla, a mano, cuando lo necesita.

`TEST_MAX_WORKERS`: opcional en local. Es el tope de procesos que abre
`npm test` (#23). Sin ella el número sale solo: el menor entre los núcleos
menos uno, la memoria total y la memoria libre, a 2 GB por proceso (ver
`tests/support/test-workers.mts`). Sirve cuando ese cálculo se queda largo,
por ejemplo con varias corridas a la vez en la misma máquina:
`TEST_MAX_WORKERS=2 npm test`. Sólo baja el cálculo, nunca lo sube, y un
valor que no sea un entero positivo aborta la corrida antes del primer test.
No aplica a preview ni a producción, y en CI no se pone: el runner abre los 3
que da el cálculo. La exporta quien desarrolla, a mano, cuando la necesita.

`START_DELAY_MS`: no aplica al desarrollo normal ni a preview, producción o
CI como despliegue. Solo existe dentro del fixture de
`tests/unit/scripts/ui-preflight.test.ts`, que la pone a sí mismo.

`MIGRATIONS_TEST_DATABASE_URL`: opcional en local, y solo útil a quien tenga un
Postgres a mano: los tests del aplicador de migraciones crean y destruyen bases
desechables desde esa conexión, y se saltan solos si no está. No aplica a
preview ni a producción. En CI la pone `migrations.yml`, apuntando al Postgres
efímero del propio runner. **Nunca apunta a un proyecto de Supabase:** esos
tests truncan y borran bases.

`REQUIRE_MIGRATIONS_POSTGRES`: no se pone en local. No aplica a preview ni a
producción. En CI la pone solo `migrations.yml`, a `1`, para que la falta de
Postgres sea un fallo en vez de un salto silencioso. `checks.yml` no la pone a
propósito: ahí `npm test` corre sin base y saltarse esos tests es lo correcto.

`SEED_ANCHOR_DATE`: sólo local, y opcional. Es el "hoy" (`YYYY-MM-DD`) del
club que siembra `npm run db:seed-load-test` (#524); vacía, vale hoy en
Melbourne. Sirve para repetir las fechas de otro sembrado. No aplica a
preview, producción ni CI.

`LOAD_TEST_LOCAL_SUPABASE`: local y CI. A `1`, enciende la prueba de
integración del sembrado, que necesita el Supabase local arrancado y sin
socios. En CI la pone solo `sembrado-carga.yml`, después de levantar el
Supabase local del runner con la acción de #535. No aplica a preview ni a
producción.

`SUPABASE_PRODUCTION_DB_URL`: la cadena de conexión con la que
`migraciones-produccion.yml` aplica el esquema en `volleytip-clubs-prod`. **No está
en `.env.example` a propósito**, y no porque se haya olvidado: enumerarla ahí
invitaría a pegar la conexión de producción en un `.env.local`, que es justo lo
que RF-4 prohíbe. No existe en local, ni en preview, ni en las variables de
Vercel, ni en los secretos generales del repositorio. Vive sólo en los secretos
del entorno `Production` de Actions, y la pone quien administre el repositorio
con la cadena que da el dashboard de Supabase (Connect, Session pooler, que es
la que funciona desde un runner de GitHub). Es la credencial con la que un error
cuesta más caro: escribe en el esquema de la base con los datos reales del club.

`RESEND_API_KEY`: la clave de la API de Resend, con la que la aplicación manda
el correo transaccional. Vive sólo en producción, en el ámbito Production de
Vercel, y la pone quien administre el proyecto con una clave creada en el panel
de Resend (API Keys). **No está en `.env.example` a propósito:** en local, en
preview y en CI no existe, para que nada fuera de producción mande correos de
verdad. Ver "Correo transaccional".

`EMAIL_FROM`: el remitente de esos correos, hoy
`Victoria Seadragons <seadragons@volleytip.com>`. No es secreta. Vive donde vive
la clave, sólo en el ámbito Production de Vercel, porque sin la clave no sirve
de nada y porque el dominio tiene que estar verificado en esa misma cuenta de
Resend. Tampoco está en `.env.example`. Mudar el remitente al dominio del club
es cambiar esta variable.

**Qué protege este documento y qué no.** `tests/unit/entornos-doc.test.ts`
rechaza cualquier cadena con forma de clave de Supabase, en los dos formatos que
Supabase entrega: el JWT clásico y el nuevo con prefijo `sb_`. Nombrar una
variable no es filtrarla, así que el catálogo de arriba las nombra todas. Lo que
nunca puede aparecer aquí es un valor.
