# PRD: V1 · Aislamiento demostrado con dos clubes

**Estado:** aprobado · **Fecha:** 8 de diciembre de 2026 · **Autor:** sesión de planificación (Claude Code)

Fuente: la fila V1 de `docs/plan-maestro.md`, el brief `docs/briefs/volleytip-clubes.md` y el PRD de E25 (rama `prd-e25` de `cjgomezr/volleytip-clubs`), del que salen RF-5 y RF-8. Esta épica toma esos dos requisitos y los amplía. El resto de E25 (el club de la petición, la marca, el registro, la sesión, los correos) es V2 y V3, con dos cambios ya decididos: el club va en la ruta y una persona puede estar en varios clubes.

Decisiones tomadas en la sesión, que el dueño puede revertir:

- **D1.** La suite entra por la puerta de verdad: peticiones HTTP a la app arrancada, con la cookie de sesión de un miembro real, pasando por `src/proxy.ts` y por el handler. Llamar a las funciones de dominio con dobles no demuestra nada sobre la frontera.
- **D2.** La suite crea sus dos clubes en cada corrida, con slugs propios, y los borra al terminar. No usa el club sembrado ni lo toca.
- **D3.** Lo que la suite encuentre se arregla dentro de esta épica (ratificada por el dueño). V1 no cierra con fugas conocidas y V2 no empieza hasta entonces.
- **D4.** Cerrar la lectura pública de `clubs` pasa de Should (E25) a Must (ratificada por el dueño). En un producto donde cualquiera se registra, un miembro de un club no tiene por qué poder leer la fila de otro.

## 1. Problema

VolleyTip Clubes va a meter muchos clubes en una sola base. El esquema está preparado: 45 de las 47 tablas llevan `club_id` y las claves foráneas compuestas impiden mezclar filas de dos clubes. Pero nadie lo ha probado con dos clubes a la vez, porque la base nunca ha tenido más de uno.

Y lo que separa a un club de otro no es lo que parece:

- **RLS no es la barrera principal.** 67 archivos de `src/` usan el cliente de servicio, que se salta las políticas. En esos caminos lo único que impide ver otro club es que cada consulta lleve su filtro por `club_id`, escrito a mano. Son 122 archivos de rutas. Un filtro olvidado no falla en ningún test de hoy, porque con un solo club la respuesta es la misma con filtro o sin él.
- **Los identificadores viajan en el cuerpo.** Un endpoint puede filtrar bien su listado y aceptar a la vez el `id` de un grupo, un socio o un evento de otro club dentro de un alta o una edición.
- **La lista de clubes es pública.** Cualquier visitante sin sesión puede leer `clubs`, `club_sign_in_texts` y `club_social_links` enteras, y cualquier miembro con sesión lee la fila de todos los clubes.

V2 y V3 van a reescribir la frontera de cada petición. Hacerlo sin esta red es no saber si lo que se rompió ya estaba roto.

## 2. Usuarios y contexto

- **El Admin de un club:** confía en que sus socios, sus pagos y las evaluaciones de sus jugadores, muchos de ellos menores, no los ve nadie de fuera.
- **El dueño de la plataforma:** necesita poder decir que el aislamiento está probado, y verlo en verde en cada PR.
- **Los workers de la fábrica:** necesitan que añadir una tabla o un endpoint sin cubrirlo sea un test en rojo, no una costumbre que recordar.
- **Hoy lo resuelven así:** revisión de código y la convención de filtrar por `club_id`. Hay tests unitarios que mencionan "otro club" con dobles, y 19 archivos de pruebas de RLS con un solo club.

## 3. Objetivo y métricas de éxito

- Objetivo: demostrar, con dos clubes reales en la base, que ningún camino de la app deja a un miembro de un club leer o cambiar algo de otro, y que eso siga siendo cierto con cada cambio.
- Métricas:
  - El inventario (RF-6) no tiene nada pendiente: cada ruta, tabla, bucket y función está cubierta o exenta con su motivo.
  - La lista de fugas conocidas (RF-9) está vacía.
  - La suite corre dentro del check obligatorio `checks` en cada PR y añade menos de 6 minutos.
  - Un cliente sin sesión no puede listar clubes.

## 4. Alcance

**Incluido:**

- El arnés: dos clubes de prueba con datos en todos los dominios y un miembro de cada rol en cada uno.
- La suite de aislamiento sobre la API, sobre las tablas con sesión directa (RLS), sobre Storage y sobre las funciones de la base.
- El inventario que obliga a cubrir lo nuevo.
- El cierre de la lectura pública de `clubs`, `club_sign_in_texts` y `club_social_links`.
- La limpieza nocturna de la base, probada con dos clubes.
- El arreglo de cada fuga que la suite encuentre.

**Explícitamente fuera (por ahora):**

- **El club en la ruta.** Es V2. Aquí la app sigue resolviendo el club por la ficha del miembro y por `DEFAULT_CLUB_SLUG` en las pantallas sin sesión.
- **Una persona en dos clubes.** Es V3. `members.user_id` sigue siendo único y la suite usa identidades distintas en cada club. Cuando V3 lo cambie, amplía esta suite con el caso de una identidad con dos fichas.
- **Aislamiento de permisos dentro de un club** (qué ve un Player frente a un Coach). Ya lo cubren las pruebas de RBAC y de RLS heredadas.
- **Llamadas reales a Stripe.** CI no tiene sus secretos. De pagos se prueba lo que vive en nuestra base: historial, membresías, ventas. El resto llega con V7a y V8.
- **Capturas y pruebas visuales.** La suite no abre pantallas.
- **Pruebas de penetración externas** y límites de peticiones.

## 5. Requerimientos funcionales

En todos los criterios, A y B son los dos clubes de prueba, y "un miembro de A" significa cada uno de los cuatro roles (`Admin`, `Coach`, `Committee`, `Player`) salvo que se diga otra cosa. El atacante que más importa es el Admin de A: es quien más puede dentro de su club.

### RF-1 · Dos clubes de prueba con los mismos datos · Must

El arnés crea A y B con datos equivalentes en todos los dominios, para que una fuga tenga algo que mostrar.

- **Dado** una corrida de la suite, **cuando** arranca, **entonces** existen dos clubes con slug único de esa corrida, cada uno con un miembro activo de cada rol y con al menos una fila en cada tabla que lleva `club_id`.
- **Dado** los datos de B, **cuando** se siembran, **entonces** llevan un marcador reconocible (el nombre del club B en cada texto visible), para poder buscarlo en cualquier respuesta.
- **Dado** que la corrida termina, bien o mal, **cuando** corre la limpieza, **entonces** los dos clubes y todo lo suyo desaparecen, y el club sembrado queda como estaba.
- **Dado** dos corridas a la vez (dos PR, o CI y una persona), **cuando** siembran, **entonces** no chocan ni se ven entre sí.
- **Dado** las identidades de los miembros, **cuando** el arnés las necesita, **entonces** salen de la reserva de socios de prueba (`tests/support/test-member-pool.ts`) y no se crean identidades nuevas en cada corrida.
- **Dado** un club de prueba que una corrida muerta dejó atrás hace más de dos horas, **cuando** arranca la siguiente, **entonces** lo borra.

### RF-2 · Ningún listado devuelve filas de otro club · Must

- **Dado** un miembro de A, **cuando** pide cada endpoint que devuelve una lista o un resumen (directorio, grupos, eventos y agenda, noticias, avisos, panel, búsqueda, asistencia, evaluaciones, equipos, entrenamiento, historial de pagos, ventas, bitácora), **entonces** ninguna fila es de B y el marcador de B no aparece en ninguna parte de la respuesta.
- **Dado** un endpoint que devuelve cuentas o totales (el panel, las estadísticas de asistencia), **cuando** lo pide un miembro de A, **entonces** los números son los de A solo.
- **Dado** la búsqueda, **cuando** un miembro de A busca el marcador de B, **entonces** no hay resultados.
- **Dado** una exportación (el CSV del directorio), **cuando** la descarga un Admin de A, **entonces** no contiene ninguna fila de B.

### RF-3 · El identificador de otro club no sirve para nada · Must

- **Dado** el identificador de una fila de B, **cuando** un miembro de A la pide, la edita o la borra por la API, **entonces** recibe la misma respuesta que con un identificador que no existe (404 con el mismo cuerpo), y la fila de B no cambia.
- **Dado** un alta o una edición en A cuyo cuerpo lleva el identificador de algo de B (un socio de B en un grupo de A, un grupo de B como audiencia de un evento de A, un ejercicio de B en una rutina de A, una posición de B en la ficha de un socio de A), **cuando** la manda un Admin de A, **entonces** la API la rechaza y no se crea ni se cambia nada en ninguno de los dos clubes.
- **Dado** una acción sobre un socio (cambiar rol, cambiar estado, decidir una solicitud de rol, consentimiento del tutor), **cuando** un Admin de A la dirige a un socio de B, **entonces** recibe 404 y el socio de B queda igual.
- **Dado** cualquiera de esos intentos, **cuando** se mira la bitácora de B, **entonces** no hay ninguna entrada nueva.

### RF-4 · Con sesión directa a la base no se ve otro club · Must

Un miembro puede saltarse la app y hablar con la base con su propia sesión y la llave anónima, que es pública.

- **Dado** un miembro de A con sesión, **cuando** consulta directamente cada una de las 47 tablas, **entonces** no recibe ninguna fila de B.
- **Dado** el mismo miembro, **cuando** intenta insertar, editar o borrar una fila con el `club_id` de B en cualquier tabla, **entonces** la base lo rechaza o no afecta a ninguna fila.
- **Dado** un cliente sin sesión, **cuando** consulta cada tabla, **entonces** no recibe ninguna fila de ningún club.
- **Dado** cada función de la base, **cuando** la llama un cliente sin sesión o un miembro con sesión, **entonces** la base la niega, salvo las que estén en una lista explícita con su motivo (hoy, `health_probe`).

### RF-5 · Los archivos de un club no los alcanza otro · Must

- **Dado** un archivo de B en cada bucket de Storage (logo, fotos de socios, portadas de eventos y de noticias, imágenes y adjuntos de noticias, imágenes de ejercicios del club), **cuando** un miembro de A intenta leerlo, listarlo, sobrescribirlo o borrarlo con su sesión, **entonces** Storage lo niega.
- **Dado** un endpoint que devuelve una dirección firmada de un archivo, **cuando** un miembro de A le pasa la ruta o el identificador de un archivo de B, **entonces** no la devuelve.
- **Dado** un bucket que es público a propósito (el logo del club, que se ve antes de entrar), **cuando** se revisa el inventario, **entonces** está exento con ese motivo escrito.
- **Dado** la biblioteca general de ejercicios, **cuando** la piden A y B, **entonces** los dos ven las mismas imágenes: no es de ningún club y está exenta con ese motivo.

### RF-6 · El inventario obliga a cubrir lo nuevo · Must

Un test recorre el código y la base y compara con lo que la suite cubre.

- **Dado** un archivo `route.ts` bajo `src/app/api/v1`, **cuando** no está cubierto por la suite ni exento con un motivo, **entonces** el test falla y lo nombra.
- **Dado** una tabla, un bucket o una función de la base, **cuando** no está cubierto ni exento, **entonces** el test falla y lo nombra.
- **Dado** una entrada del inventario que apunta a una ruta, tabla, bucket o función que ya no existe, **cuando** corre el test, **entonces** falla: el inventario no acumula entradas muertas.
- **Dado** una exención, **cuando** se lee, **entonces** lleva un motivo de una línea (por ejemplo, "`/api/v1/health` no devuelve datos de club").
- **Dado** las rutas todavía sin cubrir mientras dura la épica, **cuando** corre el test, **entonces** pasan sólo si están en la lista de pendientes con el número de su ticket. La épica no cierra hasta que esa lista esté vacía.

### RF-7 · La lista de clubes no es pública · Must

- **Dado** un cliente sin sesión, **cuando** consulta directamente `clubs`, `club_sign_in_texts` o `club_social_links`, **entonces** no recibe ninguna fila.
- **Dado** un miembro de A con sesión, **cuando** consulta esas tres tablas, **entonces** sólo ve las filas de A.
- **Dado** la pantalla de entrada, el registro, la recuperación de contraseña, el manifiesto y los metadatos de la página, **cuando** se abren sin sesión, **entonces** siguen mostrando el nombre, el logo, los colores, los textos y las redes del club, leídos desde el servidor.
- **Dado** el cambio, **cuando** corre la suite visual, **entonces** ninguna captura cambia.

### RF-8 · La limpieza nocturna respeta a cada club · Should

- **Dado** A con registros vencidos y B con registros vigentes del mismo tipo, **cuando** corre la limpieza nocturna de la base (`purge_expired_records`, la poda de avisos), **entonces** borra los de A y no toca los de B.
- **Dado** los dos clubes con registros vencidos, **cuando** corre, **entonces** limpia los dos.

### RF-9 · Cada fuga encontrada queda a la vista hasta que se arregla · Must

- **Dado** que la suite encuentra una fuga, **cuando** se abre su incidente, **entonces** el caso entra en la lista de fugas conocidas con el número del issue, y el test de ese caso afirma que la fuga sigue ahí.
- **Dado** que alguien arregla la fuga, **cuando** corre la suite, **entonces** ese test falla hasta que el caso sale de la lista. No se puede arreglar una fuga y dejarla anotada como abierta.
- **Dado** la lista de fugas conocidas, **cuando** se cierra la épica, **entonces** está vacía, y un test lo exige desde ese momento.

### RF-10 · La regla queda escrita para quien viene después · Should

- **Dado** la skill `nextjs-supabase-practices`, **cuando** un worker la carga para un ticket que añade una tabla, un endpoint, un bucket o una función, **entonces** lee que tiene que ampliar la suite de aislamiento en el mismo PR, y cómo.
- **Dado** `docs/entornos.md`, **cuando** se lee, **entonces** explica cómo correr la suite en una máquina y qué hace con los clubes de prueba.

## 6. Casos borde y estados de error

- **Un 404 que delata.** Si pedir un identificador de B responde distinto que pedir uno inventado (403 frente a 404, otro mensaje, otro tiempo evidente), un atacante puede enumerar lo que existe en otros clubes. RF-3 exige la misma respuesta.
- **Socio dado de baja o pendiente en A.** Tampoco ve nada de B. Se prueba con un socio inactivo de A además de los cuatro roles activos.
- **Club B vacío.** Un club recién creado, sin datos, no rompe ningún listado de A ni recibe datos por defecto de A. Los disparadores que siembran posiciones, categorías de evaluación y packs al crear un club dejan en B sólo lo de B.
- **Filas compartidas a propósito.** La biblioteca de ejercicios (`club_id` vacío) y `stripe_events` no son de ningún club. Están exentas con su motivo, y la suite comprueba que una fila de biblioteca no se puede editar desde un club.
- **Totales y cuentas.** Una fuga puede ser un número: un contador de socios que suma los dos clubes. Los datos de A y B se siembran con cantidades distintas para que se note.
- **Identificadores en la ruta y en el cuerpo a la vez.** La ruta nombra algo de A y el cuerpo algo de B. Es el caso de RF-3 que más fácil se escapa.
- **Avisos y correos.** Una acción en A no genera avisos para socios de B. Los correos no salen en la suite; se comprueba la fila del aviso y a quién va dirigida.
- **La limpieza falla a mitad.** Los clubes de prueba que queden los borra la corrida siguiente (RF-1). En `volleytip-clubs-dev`, mientras tanto, son clubes de más que nadie ve salvo por la lectura pública, que RF-7 cierra.
- **Corrida en una máquina contra dev.** Funciona igual que en CI, con la reserva de socios. No crea identidades nuevas pasada la primera vez.
- **RF-7 y la caché de la marca.** La marca se lee en el servidor y hoy se guarda en una caché única. El cambio no puede dejar esa caché sirviendo la marca de otro club; el reparto por club es de V2, aquí basta con no empeorarlo.
- **Una ruta nueva en un PR que no sabe de la suite.** El inventario la deja en rojo con un mensaje que dice qué archivo editar y enlaza la skill.

## 7. UX / UI

Sin interfaz nueva. RF-7 cambia de dónde lee la marca la pantalla de entrada, no cómo se ve: la suite visual tiene que pasar sin regenerar capturas. Viewports y temas: los que ya cubre.

## 8. Requerimientos no funcionales

- **Seguridad:** la suite usa la llave de servicio sólo para sembrar y para comprobar que una fila de B no cambió. Todo ataque se hace con la sesión de un miembro o sin sesión. Nunca se salta una comprobación para que salga verde.
- **Tiempo:** menos de 6 minutos añadidos al check `checks`. Los dos clubes se siembran una vez por corrida, no una vez por test.
- **Dónde corre:** dentro del check obligatorio `checks`, contra el Supabase local que CI levanta para sí. Un job aparte no bloquearía el merge con la regla de V0.
- **Determinismo:** ningún test depende del orden ni de datos de otra corrida. Un fallo intermitente se trata como dice `CLAUDE.md`: tres corridas y `needs-human`, nunca un `skip`.
- **Legibilidad del fallo:** un caso en rojo dice el endpoint o la tabla, el rol del atacante y qué dato de B apareció.
- **Sin dependencias nuevas** de ejecución.

## 9. Preguntas abiertas

Respondidas por el dueño el 8 de diciembre de 2026:

- [x] **1. ¿Las fugas se arreglan dentro de V1 (D3)?** Sí. Son incidentes de prioridad alta colgados de esta épica, y V2 no empieza hasta que la lista de fugas conocidas esté vacía.
- [x] **2. ¿V1 espera a que cierre el ticket #3 de V0?** Sí. Los tickets de V1 sin otra dependencia nacen bloqueados por el #3, que cambia nombres en unos 110 archivos, muchos de ellos tests.
- [x] **3. ¿Cerrar la lectura pública de clubes es obligatorio (D4)?** Sí, Must.

Respondida por el ticket de Storage (#18) el 27 de diciembre de 2026:

- [x] **4. ¿Qué buckets son públicos hoy y cuáles deberían serlo?** Son públicos `club-logos` y `training-exercise-images`; los demás son privados. El logo tiene que serlo. El de ejercicios sólo debería serlo para la biblioteca general: las fotos que sube cada club se abren desde otro, y eso es la fuga #46. La lista completa está en `docs/entornos.md`, "Buckets de Storage".

## 10. Descomposición en tickets (para write-ticket)

| #   | Título propuesto                                                                                                  | Tamaño | Depende de | Auto-merge sugerido                                     |
| --- | ----------------------------------------------------------------------------------------------------------------- | ------ | ---------- | ------------------------------------------------------- |
| 1   | Siembra dos clubes de prueba con datos en todos los dominios y un miembro de cada rol                             | M      | ninguna    | No: es la base de la prueba de seguridad                |
| 2   | Exige con un inventario que cada ruta, tabla, bucket y función esté cubierta, exenta o pendiente con ticket       | S      | 1          | No: decide qué cuenta como probado                      |
| 3   | Demuestra el aislamiento en cuentas, socios y solicitudes de rol (`account`, `auth`, `members`, `role-requests`)  | M      | 2          | No: prueba de la frontera de seguridad                  |
| 4   | Demuestra el aislamiento en directorio, grupos, búsqueda, panel y avisos                                          | M      | 2          | No: prueba de la frontera de seguridad                  |
| 5   | Demuestra el aislamiento en eventos, asistencia, equipos y evaluaciones                                           | M      | 2          | No: prueba de la frontera de seguridad                  |
| 6   | Demuestra el aislamiento en noticias y en la configuración del club                                               | M      | 2          | No: prueba de la frontera de seguridad                  |
| 7   | Demuestra el aislamiento en entrenamiento                                                                         | M      | 2          | No: prueba de la frontera de seguridad                  |
| 8   | Demuestra el aislamiento en membresías, cobros y ventas, sin llamar a Stripe                                      | M      | 2          | No: toca pagos                                          |
| 9   | Demuestra con sesión directa que ninguna tabla ni función deja ver o tocar otro club                              | M      | 1          | No: prueba las políticas RLS                            |
| 10  | Demuestra que los archivos de un club no los alcanza otro en ningún bucket                                        | M      | 1          | No: prueba las políticas de Storage                     |
| 11  | Cierra la lectura pública de clubes, textos de entrada y redes                                                    | M      | ninguna    | No: cambia políticas RLS y lo que se ve antes de entrar |
| 12  | Demuestra que la limpieza nocturna respeta a cada club                                                            | S      | 1          | No: prueba borrados                                     |
| 13  | Escribe en la skill y en la guía de entornos cómo ampliar y cómo correr la suite, y exige la lista de fugas vacía | S      | 3 a 12     | No: el test de lista vacía cierra la épica              |

Los tickets 3 a 8 son paralelos entre sí una vez fusionado el 2. Para que no choquen, el inventario se reparte en un archivo por dominio, no en una sola lista. El 9, el 10 y el 12 sólo necesitan el arnés. El 11 no depende de nada y puede ir el primero.

Cada ticket de cobertura (3 a 10 y 12) abre un incidente por cada fuga que encuentre, con `scripts/file-incident.sh`, y la deja en la lista de fugas conocidas (RF-9). No la arregla dentro del mismo PR: el arreglo es otro PR, con su propia revisión.

El tamaño de la épica en `docs/plan-maestro.md` pasa de M a L: son 13 tickets.
