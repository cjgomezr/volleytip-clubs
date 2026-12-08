# Plan maestro — Release 1

Plataforma web del club Victoria Seadragons (rugby subacuático, Melbourne).
Fuente: `docs/SRD_Victoria_Seadragons_Club_Platform.md` (v1.4). Cada epic es
un issue de GitHub con label `epic`; sus tickets ejecutables se crean como
sub-issues al aprobar el PRD del epic (`docs/prd/<epic>.md`). Los epics no
llevan label `pending` y no son elegibles directos para la cola de la
fábrica: solo sus tickets lo son.

## Epics

| Epic                                                               | Alcance / FRs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Tamaño        | Depende de                    | Issue     |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ----------------------------- | --------- |
| **E1** — Fundación técnica                                         | Esquema base con `club_id` + RLS, convención API v1, tabla `audit_log`, app shell + tema claro/oscuro, tokens de marca y mockups del prototipo. FR-079 · NFR-009, NFR-010 · CON-002, CON-004                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | S (6 tickets) | —                             | #1        |
| **E2** — Autenticación y cuentas                                   | Signup/login email+password; estado `incomplete` y completar registro; menores con consentimiento de tutor; reset de password; sign-out. Google y Apple aplazados a Release 2 (ver nota abajo). FR-001–003, FR-006–009, FR-081–083 · INT-006 · NFR-005/007/012                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | L (7)         | E1, E16a                      | #2        |
| **E3** — Roles y RBAC                                              | 4 roles con permission matrix aplicado en servidor (RLS + handlers, NFR-004); solicitudes de rol; cambio de rol; auditoría. FR-010–014 · NFR-004                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | M (9)         | E2                            | #3        |
| **E4** — Grupos                                                    | CRUD de grupos, asignación de miembros, base de targeting para eventos y noticias. FR-023–027                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | M (5)         | E3                            | #4        |
| **E5** — Directorio y perfiles                                     | Directorio con búsqueda/filtro/orden, alta por Admin con AUF (BR-008) e invitación por email, perfil propio editable, baja de miembro. FR-015–022, FR-084, FR-085 · BR-008                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | L (9)         | E3, E4                        | #5        |
| **E6** — Notificaciones (core)                                     | Centro de notificaciones in-app, badge de no-leídas, marcar todo leído. FR-073–075                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | M (5)         | E2                            | #6        |
| **E7** — Calendario y eventos + RSVP                               | Eventos puntuales y recurrentes (semanal), 4 tipos, targeting por audiencia, agenda, RSVP con agregados, notificación al crear; editar y cancelar eventos y series. FR-028–037                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | L (12)        | E4, E6                        | #7        |
| **E8** — Asistencia                                                | Registro Present/Late/Absent por sesión, contadores en vivo, % de asistencia sobre sesiones elegibles para directorio/perfil/dashboard. FR-038–042                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | M (4)         | E7                            | #8        |
| **E9** — Evaluaciones                                              | Ratings 1–10 por categoría configurable, OVR a 1 decimal, set de categorías inmutable por evaluación, visibilidad estricta Admin/Coach garantizada por RLS. FR-050–056                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | M (5)         | E3, E5                        | #9        |
| **E10** — Team builder                                             | Modo manual + auto-balance determinista server-side (< 2s para 30 jugadores, NFR-002), no evaluados a 5.0 virtual, swap sugerido, vista del jugador asignado. FR-043–049, FR-086 · NFR-002                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | L (6)         | E7, E9                        | #10       |
| **E11** — Noticias y documentos                                    | Posts con adjuntos (PDF/doc/imagen) vía Supabase Storage, targeting a grupos, feed cronológico inverso, notificaciones; editar y retirar una publicación. FR-057–061                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | L (7)         | E4, E6                        | #11       |
| **E12** — Stripe base                                              | 3 membresías en AUD (Full, Student, Casual), cargo mensual recurrente para los planes recurrentes, panel de plan, cambio de plan al siguiente ciclo, tarjeta tokenizada (NFR-006), historial, webhooks. FR-062/063/065–068 · INT-001/002/003 · NFR-006                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | L (6-7)       | E2, E6                        | #12       |
| **E13** — Stripe avanzado                                          | Packs prepagos Casual con decremento por asistencia y saldo congelado al cambiar de plan, levies one-off gestionados en Stripe, recuperación de pago fallido, aviso pre-renovación. FR-064/069–072/080/087 · INT-007                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | L (5-6)       | E12, E8                       | #13       |
| **E14** — Dashboard y búsqueda global                              | Dashboard con 4 tiles + próximos eventos + últimas noticias; búsqueda global agrupada por tipo (miembros/eventos/noticias). FR-076–078                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | M (4)         | E7, E8, E11                   | #14       |
| **E15** — Privacidad y datos personales                            | Aviso de privacidad en el registro, exportación de los datos del miembro, borrado o anonimización dentro de 30 días, política de retención tras la baja. NFR-011 · CON-006                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | M (4)         | E2, E5                        | #15       |
| **E16a** — Entornos y despliegue                                   | Proyecto de Supabase de producción separado del de desarrollo, despliegue en Vercel desde `main` con preview por PR, secretos por entorno, migraciones aplicadas por CI, monitoreo de disponibilidad. NFR-003 · NFR-011                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | M (7)         | —                             | #16       |
| **E16b** — Scheduler y prueba de carga                             | `pg_cron` con la limpieza nocturna (registros de cupos a los 90 días, bitácora a los 12 meses, notificaciones de todos), más la prueba de carga sobre un dataset sembrado de 500 miembros, 5.000 ocurrencias y 50.000 asistencias. FR-031 y FR-072 ya no le tocan (ver nota abajo). NFR-001/008, NFR-010                                                                                                                                                                                                                                                                                                                                                                                                                        | M (4)         | E16a, E7, E8, E12, E20 (#534) | #521      |
| **E17** — Bilingüe (inglés y español)                              | Catálogo de mensajes por idioma, idioma por cookie con el navegador como respaldo, interruptor junto al del tema, pantallas y correos en inglés y español, y un test que impide que se cuele texto sin traducir. Añadido después del plan.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | M (8)         | ninguna                       | #181      |
| **E18a** · Marca configurable por club                             | Nombre, iniciales, logo, colores base y textos del inicio de sesión configurables por el Admin; la marca sale del código; posiciones de juego configurables por club; un club por instalación (relaja ASS-002). Añadido después del plan.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | L (9-11)      | E3, E5                        | #258      |
| **E18b** · Alta de clubes y publicación                            | Alta de un club nuevo (proyecto, migraciones, siembra, variables, dominios) y publicación de la misma versión a cada instalación, con el registro de qué versión tiene cada una. Bloqueada por B6. Añadido después del plan.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | M (4-5)       | E18a, B6                      | por crear |
| **E19** · Directorio para la administración                        | Teléfono propio opcional y contacto de emergencia obligatorio en el perfil, con aviso que no bloquea; contacto visible según el rol (Admin y Committee correo y teléfono, Coach el de emergencia); filtros combinables por posición, grupo, AUF, membresía y datos que faltan; exportar a CSV; correo desde el directorio sin gastar la reserva de los correos de cuenta. FR-088 a FR-093 (SRD v1.6). Añadido después del plan.                                                                                                                                                                                                                                                                                                 | M (6)         | E5, E12, E4                   | #495      |
| **E20** · CI con su propio Supabase                                | Cada corrida de CI levanta su propio Supabase dentro del runner con las migraciones del repo, en vez de usar `seadragons-dev`: primero el `checks`, luego la visual, y al final se quita la cola de turnos. Las máquinas siguen con dev. Baja los logs de dev, quita los fallos por dev lenta y deja correr los PR en paralelo. Añadido después del plan.                                                                                                                                                                                                                                                                                                                                                                       | M (5)         | E16a, E0                      | #534      |
| **E21** · Rediseño del directorio                                  | El directorio con el diseño de Claude Design (`docs/design/directorio-admin/`): una sola barra con popover de filtros, lista compacta con orden por columnas y puntos de estado, panel lateral con la ficha rápida y el resumen del club, selección múltiple con cambio de rol en bloque, y la versión de móvil con hoja inferior y acciones al deslizar. Iconos de Phosphor. Todos los roles, cada uno con lo que ya puede. Añadido después del plan.                                                                                                                                                                                                                                                                          | L (8)         | E5, E19                       | por crear |
| **E22** · Rediseño de las noticias                                 | Las noticias con el diseño de Claude Design (`docs/design/design_handoff_news/`): portada opcional con el fondo de la categoría cuando falta, tarjeta destacada en el feed, una publicación fijada por club con fecha de fin (solo el Admin), lista con miniaturas, cuerpo en Markdown seguro con editor de Escribir y Vista previa, e imágenes dentro del cuerpo, en escritorio y en móvil. Añadido después del plan.                                                                                                                                                                                                                                                                                                          | L (14)        | E11, E21                      | #589      |
| **E23** · Rediseño de pagos                                        | Pagos con el diseño de Claude Design (`docs/design/design_handoff_payments/`): pestañas Mi membresía y Extras del club, tira del plan, extras opcionales en filas con compra de varias unidades, talla al comprar, historial agrupado por mes con filtro, método, recibo de Stripe y CSV, y la pestaña de gestión con vendidos, compradores y extras cerrados, sin cifras de dinero ni faltantes, en escritorio y en móvil. Añadido después del plan.                                                                                                                                                                                                                                                                           | L (11)        | E12, E13, E21                 | #626      |
| **E24** · Rediseño del calendario                                  | El calendario con el diseño de Claude Design (`docs/design/design_handoff_calendar/`): colores y fondo por tipo, imagen opcional, hora de fin y eventos de varios días, lugar con buscador (Photon, con los del club primero), enlace a Google Maps y mapa embebido si cumple, filtro por tipo, agenda con panel en lugar del acordeón, .ics de la sesión, formulario con resumen de la repetición y partir una serie desde una sesión, en escritorio y en móvil. Añadido después del plan.                                                                                                                                                                                                                                     | L (18)        | E7, E8, E21, E22              | #640      |
| **E26** · Rediseño de la configuración del club                    | La configuración del club y el menú de cuenta con el diseño de Claude Design (`docs/design/design_handoff_club_settings/`): cuatro secciones (General, página de inicio de sesión, posiciones y packs) en pestañas en escritorio y en lista en el móvil, barra de cambios sin guardar con pregunta al salir, vista previa de la marca y de la entrada, posiciones y packs en tablas compactas que se ordenan arrastrando (dnd-kit), hoja de edición de posiciones en el móvil, y el menú de cuenta con Claro · Oscuro · Sistema e idioma, sin endpoints nuevos. Añadido después del plan.                                                                                                                                       | L (11)        | E10, E13, E17, E18a, E19      | #714      |
| **E27** · Rediseño del inicio                                      | El inicio con el diseño de Claude Design (`docs/design/design_handoff_dashboard/`): tarjeta Próximo con RSVP, equipo publicado y aviso de reparto sin publicar, franja de siete días, mi asistencia de la temporada con las últimas 10 y la membresía (Player), pendientes y números del club (Admin, Coach y Committee), noticias con portada y sin leer, y el mismo inicio en lectura para el socio restringido. Añade el inicio de temporada configurable en General. Añadido después del plan.                                                                                                                                                                                                                              | L (9)         | E8, E10, E14, E22, E24, E26   | #743      |
| **E28** · Rediseño del Team builder                                | El Team builder con el diseño de Claude Design (`docs/design/design_handoff_teams/`): nombre y color de los equipos a nivel de club con doce colores de peto con nombre propio, fotos con el anillo del equipo, Auto-balance en un solo botón, totales con barra partida, cobertura de puestos con aviso de sin portero, filas con botones de icono, banco con Añadir por equipo, y en el móvil pestañas y barra fija de guardar y publicar. Añadido después del plan.                                                                                                                                                                                                                                                          | L (8)         | E10, E26                      | #754      |
| **E29** · Rediseño de la hoja de asistencia                        | La hoja de asistencia con el diseño de Claude Design (`docs/design/design_handoff_attendance/`): filas de una línea, nombres sin subrayado con ↗ para el Admin, punto por socio con cambios sin guardar y el número en Guardar, totales en una barra apilada, fichas de sesión más pequeñas, y en el móvil segmento de solo iconos y barra de guardar fija. Sin datos ni endpoints nuevos. Añadido después del plan.                                                                                                                                                                                                                                                                                                            | M (3)         | E8                            | #763      |
| **E30** · Rediseño del perfil y de la ficha del socio              | El perfil propio y la ficha del socio con el diseño de Claude Design (`docs/design/design_handoff_profile/`): una sola disposición con cabecera, tarjetas que se leen y se editan por separado, franja de datos que faltan, franja de AUF pendiente, columna con membresía, asistencia de la temporada, grupos, evaluación y rol, menú ⋯ del Admin, y la ficha en lectura para Committee y Coach. Añadido después del plan.                                                                                                                                                                                                                                                                                                     | L (8)         | E5, E19, E27                  | #769      |
| **E31** · Rediseño de Evaluaciones                                 | Evaluaciones con el diseño de Claude Design (`docs/design/design_handoff_evaluations/`): pestañas Jugadores y Categorías, tabla de jugadores con búsqueda, filtro de sin evaluar, posición y orden en la URL, panel lateral con el resumen de la plantilla (pendientes, media por categoría y más tiempo sin revisar) o la ficha del jugador con OVR en vivo y Guardar y siguiente, categorías en una tabla compacta que se ordena arrastrando (dnd-kit) y se renombra en línea, y en el móvil la lista y la ficha a pantalla completa. Guarda quién hizo la última edición (migración 0078). Añadido después del plan.                                                                                                         | L (7)         | E9, E26                       | #816      |
| **E32** · Rediseño de Grupos                                       | Grupos con el diseño de Claude Design (`docs/design/design_handoff_groups/`): lista compacta con crear arriba, uso de cada grupo y tres avatares, panel del grupo con renombrar en línea, borrar con aviso de lo que pierde la audiencia, buscar y quitar miembros, añadir a varios a la vez con casillas (endpoint idempotente), "Audiencia de" con los eventos y noticias que lo usan, Escribir a todos con el redactor del Directorio y Abrir en el directorio filtrado; en el móvil, lista, pantalla del grupo, selector a pantalla completa y hoja ⋯. Sin migraciones. Añadido después del plan.                                                                                                                           | L (7)         | E4, E7, E11, E19              | #825      |
| **E33** · Rediseño del correo y de la invitación del Directorio    | El redactor de correo y el alta de un socio con el diseño de Claude Design (`docs/design/design_handoff_email/`, `docs/design/design_handoff_invite/`): destinatarios en fichas plegables y añadir por nombre, mensaje con negrita, cursiva, enlaces y listas en HTML y texto (sin dependencias nuevas), vista previa, cupo visible y confirmación con el cupo antes y después; la invitación como panel bajo la cabecera del Directorio con solo nombre y correo obligatorios, AUF los dos o ninguno, errores con enlace al socio que ya tiene el correo, vista previa de la invitación, reenviar e invitar a otro; países más comunes del club. SRD v1.7 (FR-020, AC-011, FR-093). Sin migraciones. Añadido después del plan. | L (8)         | E5, E19, E32                  | #856      |
| **E34** · Mínimos por posición en el auto-balance                  | Quita el rol de juego (los tres fijos de `POSITION_COVERAGES` y el `check` de `club_positions.coverage` en `0046`) y lo cambia por un "mínimo por equipo" en cada posición del club, de 0 en adelante: migración que pone 1 a las posiciones que hoy tienen rol, auto-balance y sugerencia que intentan cumplir los mínimos antes de igualar el nivel (sin bloquearse si no hay jugadores suficientes), el campo numérico en Club → Positions en escritorio y móvil, y fichas de cobertura y aviso de "falta {posición}" genéricos en el builder. Sirve para cualquier deporte sin tabla de roles. PRD: `docs/prd/e34-minimos-por-posicion.md`; SRD v1.8 (FR-046, AC-019). Añadido después del plan.                            | M (5)         | E26, E28                      | #884      |
| **E35** · Entrenamiento: rutinas y ciclos                          | Sección nueva desde el handoff de Claude Design (`docs/design/design_handoff_training/`): el Coach y el Admin arman rutinas (ejercicios de la biblioteca free-exercise-db copiada a la base o del club, títulos de sección) y las reparten en un ciclo de semanas × días hacia un evento opcional, con hasta dos rutinas por día y una nota y una dosis por semana (series, repeticiones y % o RPE); el socio al día ve la semana, la rutina del día con fotos, consejos y YouTube, y sus kilos calculados desde sus marcas privadas (1RM), que nadie más ve. Pantalla bloqueada para quien no está al día. En "Más" en el móvil. PRD: `docs/prd/e35-entrenamiento.md`. Añadido después del plan.                               | L (17)        | E12, E26                      | #895      |
| **E36** · Plantilla Excel del entrenamiento                        | Descargar el ciclo como plantilla Excel y subirla rellena, con revisión antes de escribir (`EXCEL_TEMPLATE.md` del handoff de E35). Sin PRD todavía. Añadido después del plan.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | M             | E35                           |           |
| **E37** · Redes del club, vídeo de la sesión y nombre del registro | Tres mejoras pequeñas: el Admin pone las redes del club (Instagram, TikTok, YouTube, Facebook, WhatsApp, web) y se ven en la entrada y al final de "More" solo si están puestas; Coach, Committee y Admin cuelgan el enlace de YouTube de cada sesión del calendario, con aviso en la campana a la audiencia; y el nombre del registro federativo (hoy "AUF", escrito a fuego) pasa a ser del club, para que la app sirva a cualquier deporte. PRD: `docs/prd/e37-redes-video-licencia.md`. Añadido después del plan.                                                                                                                                                                                                           | M (5)         | E7, E18a, E26                 | #962      |
| **E38** · Ciclos de entrenamiento por grupo                        | Varios ciclos activos a la vez: cada ciclo es de todo el club o de uno o más grupos, sin que dos activos se solapen en un grupo (activar archiva lo que choca, tras confirmar). El socio ve solo los ciclos de sus grupos y el de todo el club; Coach y Admin ven todos. Si le toca más de uno, un selector arriba que recuerda el último elegido; siempre en la semana en curso. Cambia D5 de E35. PRD: `docs/prd/e38-ciclos-por-grupo.md`. Añadido después del plan.                                                                                                                                                                                                                                                          | M (4)         | E35, E4, E32                  | #977      |

E15 y E16 se añadieron el 23 de agosto de 2026, después del plan original, al
resolver los huecos P2, P3 y P4 de `docs/preguntas-abiertas.md`.

E17 se añadió el 16 de septiembre de 2026, también después del plan original, a
petición del dueño: el club está en Melbourne y la mayoría de sus miembros habla
inglés, pero la plataforma se escribió entera en español. No depende de ningún
epic y nadie depende de ella, pero **se trabaja antes de E3**: con la
infraestructura de traducción puesta, cada pantalla que venga después nace en
los dos idiomas en vez de tener que revisarse más tarde. PRD en
`docs/prd/e17-bilingue.md`.

E18 se añadió el 22 de septiembre de 2026, a petición del dueño: quiere vender la
licencia de uso a otros clubes, no necesariamente de rugby subacuático, y cada
uno tiene que poder poner su logo, su nombre, sus colores y los textos del
inicio de sesión sin tocar el código. El alcance es **un club por instalación**:
cada cliente sigue con su propio despliegue y su propia base, así que esto
relaja ASS-002 ("la marca es fija en la Release 1") sin construir el
multi-cliente real. Varios clubes en una instalación, direcciones por club, alta
de clubes y cobrarle al club quedan fuera; `club_id` y RLS en toda tabla
(NFR-009) siguen siendo la base para cuando se decida. Depende de E3 (el rol
Admin) y de E5 (el almacenamiento que monta la foto de perfil), y **se trabaja
después de E5**. Con una advertencia: sacar la marca del código conviene
hacerlo antes de E7 y E11, porque cada pantalla nueva nace con el nombre escrito
a mano y habría que volver a revisarla.

Un club por instalación solo funciona si instalar y actualizar no se hace a
mano, así que el alcance original incluía también **cómo se opera ese modelo**:

- **El alta de un club nuevo**, con un procedimiento escrito y, en lo posible,
  un script: crear el proyecto de Supabase, aplicar las migraciones, sembrar la
  fila del club con su marca, cargar las variables de entorno, el dominio de la
  aplicación y el del correo en Resend.
- **La publicación a todas las instalaciones**: llevar la misma versión a cada
  club, con las migraciones antes que el código, y un registro de qué versión
  tiene cada uno para que ninguno se quede atrás sin que se note.

El 22 de septiembre de 2026 se sumó a E18 una pieza más: **las posiciones de
juego configurables por club**. Hoy Goalkeeper, Defender y Forward están fijas
en la base, y un club de otro deporte no podría usar la aplicación. Cada club
podrá renombrarlas, agregar o quitar, decidiendo qué pasa con los miembros que
tenían una posición que se quita. Conviene resolverlo **antes de E10**, porque
el auto-balance del team builder reparte por posición.

### La partición en E18a y E18b

El 23 de septiembre de 2026, antes de escribir su PRD, **E18 se partió en E18a y
E18b**. El criterio es el mismo con el que se partió E16, y es de bloqueo, no de
tamaño: las dos piezas que operan el modelo (el alta de un club y la publicación
de versiones) dependen de B6, la decisión de a quién pertenecen las cuentas de
cada instalación, y esa decisión no tiene fecha. Las otras dos, sacar la marca
del código y hacer configurables las posiciones, no dependen de nada y son justo
lo que conviene hacer antes de E7 y E11.

- **E18a** conserva el issue #258, renombrado: marca fuera del código y
  posiciones configurables. Sus tickets van en dos tandas, la marca antes de E7
  y E11, las posiciones antes de E10.
- **E18b** se crea cuando B6 esté resuelta: el alta de clubes y la publicación
  de versiones.

Mantenerlas juntas habría dejado la épica abierta indefinidamente con su barra
de progreso congelada, que es lo que ya pasó con E16. El riesgo de partirlas hay
que decirlo en voz alta: **mientras E18b no se escriba, el modelo de un club por
instalación no se puede operar de verdad.** Vender una licencia exige que exista
el alta, así que E18b es condición para el primer cliente, no un extra.

Una consecuencia de esquema: E18a decide dónde vive la marca (tabla propia o
columnas en `clubs`) y siembra la fila del club, así que E18b se apoya en eso en
vez de reabrirlo.

Queda una decisión de negocio abierta, que el dueño toma antes de escribir el
PRD: **de quién son las cuentas** de Supabase, Vercel, Resend y Stripe. Si son
del club, el club paga su infraestructura directamente, pero tiene acceso a todo
y es más difícil controlar la licencia y las versiones. Si son del dueño, la
infraestructura va dentro de la cuota y las versiones se controlan desde un solo
sitio, pero la factura y el riesgo son suyos. Esa respuesta cambia el script de
alta y el de publicación, así que **bloquea a E18b y solo a E18b**: E18a se
puede escribir y trabajar sin ella.

El 23 de septiembre de 2026, al escribir su PRD, **E7 creció de 6-8 tickets a
12**: el dueño decidió que editar y cancelar eventos entra en la épica, para un
evento suelto, una ocurrencia y una serie entera. El SRD no lo pedía, pero un
club que publica la temporada de una vez se equivoca en alguna fecha, y sin
esto la única salida era dejar el error publicado. Cancelar marca el evento en
vez de borrarlo, para que E8 no pierda el historial. Sus pantallas esperan a
#293, que saca el nombre del club de los catálogos, como ya pedía el orden de
E18a. PRD en `docs/prd/e7-calendario-eventos-rsvp.md`.

El 24 de septiembre de 2026, al escribir su PRD, **E11 creció de 4-5 tickets a
7**, por el mismo motivo que E7: el dueño decidió que se pueda editar y retirar
una publicación. Retirar la oculta, no la borra. Lo demás que engorda la épica
son los adjuntos, que el SRD despachaba en una línea (FR-058) y que traen sus
límites, su bucket privado y sus direcciones firmadas. Se avisa al publicar y
nunca al editar, que es lo que mantiene creíble la campana de E6. PRD en
`docs/prd/e11-noticias-documentos.md`.

El 28 de septiembre de 2026, con E7 a un ticket de cerrarse, se escribió el
PRD de **E8** y pasó de 4 a 5 tickets: la fórmula del porcentaje (FR-042) y
las pantallas que lo pintan se separan en dos. El dueño decidió que solo los
entrenamientos llevan hoja, que una sesión sin hoja guardada no cuenta para
nadie, y que Admin y Coach corrigen sin límite de tiempo, con bitácora. La
tasa del club de los últimos 30 días se sirve aquí para que E14 solo la pinte.
PRD en `docs/prd/e8-asistencia.md`.

El 28 de septiembre de 2026, con E7 cerrada, se escribió el PRD de **E10**
con 6 tickets, los que el plan estimaba. La escuadra sale del RSVP (B7): los
"Sí" entran a la lista y los "Quizás" quedan aparte para arrastrarlos. Para
que el auto-balance sepa cuál es el portero con posiciones que el club
renombra (E18a), cada posición lleva una función (`goalkeeper`, `defender`,
`forward` o ninguna), y las tres sembradas nacen con la suya. Guardar no
avisa; publicar avisa a los asignados. El jugador ve su equipo y la
alineación, nunca los OVR. E10 no depende ya de E8: armar equipos con la hoja
de asistencia queda fuera de alcance. PRD en `docs/prd/e10-team-builder.md`.

El 2 de octubre de 2026, con E12 a dos tickets de cerrarse, se escribió el PRD
de **E13** con 7 tickets (#468 a #474), uno más que lo estimado: el saldo de
un Casual y su pantalla se separan. El dueño decidió que un Casual está al día
mientras le queden sesiones y nunca queda a deber, que los packs de inicio son
de 5 y 10 sesiones, que el aviso de renovación sale siete días antes por correo
y en la campana, y que los levies los ve y los paga cualquier socio. El aviso
de renovación lo dispara Stripe con `invoice.upcoming`, así que E13 ya no
espera por `pg_cron` y E16b no tiene que moverlo. PRD en
`docs/prd/e13-stripe-avanzado.md`.

El 7 de septiembre de 2026, al escribir su PRD, **E16 se partió en E16a y
E16b**. El motivo es de secuencia, no de tamaño: sus jobs de `pg_cron` necesitan
las tablas de eventos (E7) y de membresías (E12), y la prueba de carga exige
sembrar miembros, ocurrencias y asistencias (E5, E7, E8). Nada de eso existe
todavía, mientras que entornos, secretos y despliegue se pueden hacer hoy y son
lo único que separa a E2 de arrancar. Mantenerlas juntas habría dejado la épica
abierta durante meses con su barra de progreso congelada. E16a conserva el issue
#16, renombrado, con sus 7 tickets (#89–#95); E16b se creará cuando sus
dependencias estén cerca.

La partición **invierte dos flechas del grafo original**, y conviene decirlo en
voz alta porque cambia lo que puede empezar cuándo. E7 y E13 dependían de E16
por el scheduler: E7 para materializar ocurrencias recurrentes (FR-031), E13
para el aviso pre-renovación (FR-072). Ese scheduler es ahora E16b, y E16b
depende de las tablas que crean E7 y E12. Leído al derecho: **E7 y E13 se
entregan sin `pg_cron`**, generando lo que necesiten en el momento de escribir,
y E16b llega después a mover esos trabajos al scheduler. Ninguno de los dos
espera ya por infraestructura. Lo único que sigue esperando por E16a es E2, que
necesita un dominio estable al que apunten los enlaces de recuperación de
contraseña que salen por correo.

El 7 de octubre de 2026, al escribir su PRD (`docs/prd/e16b-scheduler-y-carga.md`), **E16b dejó de mover esos dos trabajos**. FR-031 ya se cumple: al crear una serie se generan todas sus ocurrencias, y una serie dura como mucho un año. FR-072 lo dispara Stripe con `invoice.upcoming` desde E13. El trabajo programado que le queda a E16b es la limpieza de datos viejos que varias migraciones dejaron prometida "para E16". Su prueba de carga corre sobre un Supabase local, así que depende de la épica de CI con su propio Supabase.

El 11 de septiembre de 2026, antes de escribir su PRD, **E2 recortó su alcance:
el inicio de sesión con Google y con Apple se aplaza a Release 2.** El motivo es
el costo, y es solo el de Apple: su inicio de sesión es una prestación del Apple
Developer Program, 99 dólares al año, y la regla del proyecto es que si hay que
pagar, no se hace. Google es gratis y sale igualmente, porque entregar uno solo
obliga a escribir dos veces la pantalla de completar registro y ese trabajo no
se ahorra. En Release 2 los 99 dólares dejan de ser opcionales, porque la tienda
de Apple obliga a ofrecer su inicio de sesión si la aplicación ofrece el de otro
proveedor. FR-004, FR-005, INT-004 e INT-005 quedan sin cubrir hasta entonces, y
la decisión está razonada en `docs/prd/e2-autenticacion-cuentas.md`. Lo que
esta entrega sí construye es la pieza que un proveedor externo necesita el día
que entre: el estado `incomplete` y la pantalla de completar registro, que
FR-083 pide igual para el camino de correo.

## Grafo de dependencias y carriles paralelos

```mermaid
graph LR
  E1 --> E2 --> E3 --> E4
  E16a --> E2
  E7 --> E16b
  E8 --> E16b
  E12 --> E16b
  E3 --> E5
  E4 --> E5
  E2 --> E6

  subgraph Deportivo
    E7 --> E8
    E9 --> E10
    E7 --> E10
  end
  subgraph Comunicacion
    E11
  end
  subgraph Billing
    E12 --> E13
  end

  E4 --> E7
  E6 --> E7
  E3 --> E9
  E5 --> E9
  E4 --> E11
  E6 --> E11
  E2 --> E12
  E6 --> E12
  E8 --> E13
  E2 --> E15
  E5 --> E15
  E3 --> E18a
  E5 --> E18a
  E18a --> E18b
  E7 --> E14
  E8 --> E14
  E11 --> E14
```

E16a no depende de nadie y corre en paralelo a E1: hay que tenerlo listo antes de
E2, porque autenticar contra Supabase pide un entorno real, y antes de E7, que
necesita el scheduler para generar las ocurrencias recurrentes.

Tras completar el tronco común (E1/E16a → E2 → E3 → E4/E5 → E6) se abren **tres
carriles paralelos** que no compiten entre sí y pueden avanzar de forma
independiente en la fábrica:

1. **Deportivo:** E7 (eventos) → E8 (asistencia) y E9 (evaluaciones) → E10
   (team builder, que necesita eventos y evaluaciones; la asistencia quedó
   fuera de su alcance el 28 de septiembre de 2026).
2. **Comunicación:** E11 (noticias y documentos).
3. **Billing:** E12 (Stripe base) → E13 (Stripe avanzado, que además consume
   la asistencia de E8 para decrementar packs Casual).

E15 (privacidad) puede entrar en cualquier momento tras E5, y conviene cerrarlo
antes de go-live porque CON-006 lo hace condición para procesar datos de
miembros. E14 (dashboard y búsqueda global) cierra Release 1 porque agrega datos
de casi todos los epics anteriores.

E18a se cuela entre E5 y esos carriles, y no por dependencia sino por coste de
retrabajo: **su tanda de la marca va antes de abrir E7 y E11**, porque cada
pantalla nueva nace con el nombre del club escrito a mano y habría que volver a
revisarla entera. Su tanda de las posiciones va **antes de E10**, que reparte
los equipos por posición.

## Racional del orden

- **Auth y roles primero (E1 → E2 → E3).** Todo el permission matrix del SRD
  (sección 4) se aplica en servidor; sin cuentas ni RBAC no se puede construir
  ninguna funcionalidad con la seguridad correcta desde el inicio, en lugar de
  retrofitearla.
- **Notificaciones antes que sus consumidores (E6 antes de E7/E11/E12).**
  Eventos, noticias, asignación de equipos y pagos emiten notificaciones a
  través del core de E6; construirlo primero evita reescrituras en cada epic
  posterior.
- **Infraestructura en paralelo al día uno (E16a).** Sin entorno desplegado ni
  migraciones aplicadas en CI, E2 se queda sin dónde autenticar y E7 sin dónde
  correr el job de recurrencias. No tiene dependencias, así que arranca junto a
  E1 sin bloquear a nadie.
- **Stripe al final del arranque (E12/E13 tardíos).** El billing depende de
  cuentas estables y del core de notificaciones, requiere coordinar llaves de
  la cuenta Stripe del club con el comité (modo test primero), y E13 necesita
  además la asistencia de E8 para los packs casual. Se aborda cuando el
  núcleo del club ya es estable.

## Decisiones técnicas transversales

- **Stack (fijado en el bootstrap, ver `CLAUDE.md`).** Next.js 16 (App Router)
  con TypeScript estricto, Supabase (Postgres, Auth, Storage) como backend,
  Stripe desde E12, Vitest para unidad e integración y Playwright para
  regresión visual y accesibilidad. El servidor de desarrollo sirve en el
  puerto 3417, propio de este proyecto.
- **API-first bajo `app/api/v1` (CON-002).** Toda la lógica se expone como
  API REST JSON versionada desde el día uno, porque Release 2 es una app
  móvil React Native que consumirá exactamente los mismos endpoints.
- **`club_id` + RLS en toda tabla desde el día uno (NFR-009).** Aunque
  Release 1 opera un solo club (CON-004), cada tabla nace con `club_id` y
  políticas RLS, para que el multi-club futuro no requiera migración de
  datos ni reescritura de seguridad.
- **`audit_log` en E1 (NFR-010).** La tabla de auditoría forma parte de la
  fundación para que los epics posteriores (roles, membresías, pagos)
  registren acciones sensibles desde su primera versión.
- **Supabase Auth nativo para E2.** Email/password, reset e invitaciones se
  resuelven con las capacidades nativas de Supabase Auth en lugar de código
  propio, reduciendo el tamaño efectivo del epic más riesgoso. Google y Apple
  quedan aplazados a Release 2 (ver la nota de E2 arriba), y el día que entren
  lo hacen sobre el mismo servicio.
- **Resend como proveedor de correo transaccional (INT-006), decidido el 11 de
  septiembre de 2026.** Su plan gratuito da 3.000 correos al mes con tope de
  100 al día y hasta tres dominios verificados, que sobra para el volumen del
  club. Sustituye al servicio incorporado de Supabase, que manda 2 correos por
  hora y su propia documentación desaconseja para producción. Lo usan la
  recuperación de contraseña (E2), las invitaciones de miembros (E5) y los avisos
  de cobro (E12). **Depende de que el club tenga dominio propio**: sin un
  remitente verificado, Resend solo escribe al correo de la propia cuenta. Esa
  compra sigue sin decidirse y es lo único que separa al correo de funcionar
  con miembros reales.
- **Un solo estado de cuenta incompleta (FR-083).** Falta de datos de registro
  y falta de consentimiento de tutor comparten el estado `incomplete`, en vez
  de dos máquinas de estado paralelas.
- **Privacidad de evaluaciones por RLS (BR-007).** La visibilidad
  Admin/Coach-only de los ratings (FR-055, AC-023) se garantiza en la base
  de datos (políticas RLS), no solo en la UI: un Player nunca puede leer
  scores, ni los propios, por mucho que ataque la API directamente.
- **Stripe como única fuente de verdad de billing (CON-003).** Suscripciones,
  cargos one-off y estado de pago se leen de Stripe vía API + webhooks
  (INT-001/002/007); la plataforma nunca persiste PAN ni CVV (NFR-006).
- **`pg_cron` como scheduler (E16b).** Los trabajos programados viven en la
  base de datos, no en un cron externo, para no añadir una pieza de
  infraestructura más de la que depender.
- **El diseño manda sobre el design system (E1).** Los tokens de marca y las
  pantallas salen de `docs/Seadragons Platform.dc.html`, el handoff de Claude
  Design, no de valores por defecto.

### Política de avisos (decidida el 21 de septiembre de 2026)

Quién se entera de qué, y por dónde. Sin esta regla, cada epic con avisos
(E6, E7, E11) la decide por su cuenta, y el propio SRD advierte del riesgo:
si todo notifica, nadie lee las notificaciones.

- **Dentro de la aplicación (E6) se avisa todo lo que la persona puede ver
  estando dentro.** Que su rol cambió, sea por decisión directa de un Admin
  (#211) o por la aprobación de su solicitud (#210); que su solicitud de rol
  fue rechazada, que hoy no se avisa en ninguna parte; y lo que el plan ya
  trae: un evento dirigido a su audiencia (E7) y una noticia publicada (E11).
- **Por correo sólo va lo que no puede ver dentro, o lo que exige actuar
  fuera.** Confirmar la cuenta y recuperar la contraseña, que ya existen; la
  invitación a un miembro nuevo (#243); la baja de la cuenta, porque quien
  queda `inactive` no puede entrar y un aviso interno no lo vería nunca; y
  los avisos de cobro que define el SRD (E12, E13).
- **Un cambio de rol no pide nada a la persona**, así que no lleva correo: se
  entera al entrar, y el aviso interno le explica por qué cambió su menú.

Queda anotado un caso sin resolver: ser nombrado Admin es el único cambio que
entrega responsabilidad sobre los datos de los demás. La política lo deja en
el aviso interno, y el club puede pedir un correo ahí cuando se escriba el
PRD de E6.

## El rol da permisos, no participación

Decidido el 23 de septiembre de 2026 (B7 en `docs/preguntas-abiertas.md`), al
salir el caso del Coach que también juega. Cada persona tiene **un** rol, el que
le da sus permisos, y se mantienen los cuatro de FR-012.

De ahí sale una regla que E7, E8 y E10 heredan: **quién participa en una sesión
sale del RSVP y de los grupos, nunca del rol.** Los equipos se arman con quienes
confirmaron asistencia, y la asistencia se registra a quien fue, sea Coach o
Player. Un filtro por rol `Player` en el team builder dejaría fuera al Coach que
juega. Si hace falta distinguir quién entrena de quién dirige, es un grupo de
E4, no un rol.

E19 se añadió el 5 de octubre de 2026, a petición del dueño: el directorio
enseña lo que el club comparte con todos, pero no sirve para administrar. Admin
y Committee no tienen a mano el correo ni el teléfono de los socios, el único
filtro es el rol, y el club no guarda ningún contacto de emergencia. Amplía E5
y lee el estado de la membresía de E12 y los grupos de E4, todas ya entregadas.
El teléfono y el contacto de emergencia no se piden al crear la cuenta: se
completan en el perfil, con un aviso que no bloquea nada. PRD en
`docs/prd/e19-directorio-administracion.md`.

## Trazabilidad

`docs/SRD_Victoria_Seadragons_Club_Platform.md` → este documento →
`docs/prd/<epic>.md` (uno por epic, escrito con la skill `write-prd` al
iniciar cada epic) → tickets ejecutables (`write-ticket`, sub-issues del
epic) → código + tests.

Las decisiones que cerraron los bloqueadores de la auditoría están registradas
en `docs/preguntas-abiertas.md`, y el plan de la sesión que las cerró en
`docs/plan-sesion-2026-08-23-cierre-preguntas.md`.

## Estado

Todos los epics están **Pendientes** salvo anotación en contrario. E1 y E16a son
los primeros en trabajarse por no tener dependencias; E1 es el único con PRD y
tickets escritos (`docs/prd/e1-fundacion-tecnica.md`).

# Plan maestro: VolleyTip Clubes

Añadido el 7 de diciembre de 2026. Desde aquí este repositorio deja de ser el
gestor de un club y pasa a ser un producto de VolleyTip para clubes de
voleibol en Colombia. Fuente: `docs/briefs/volleytip-clubes.md`, que parte de
`docs/briefs/plataforma-clubes.md`.

Todo lo de arriba (Release 1, E1 a E38) es el historial del código heredado.
Sus números de issue (`#NNN`) son de `cjgomezr/sea-dragons-web`, no de este
repositorio. Las épicas de aquí llevan el prefijo **V** para que no se
confundan con aquellas.

Objetivo de esta entrega: que un club de voleibol llegue a la landing, cree su
espacio solo, invite a sus socios y les cobre por la app.

Primer hito, el piloto interno (V0 a V8): el dueño crea un club desde la web,
define cuotas y productos, entra como socio y paga con las credenciales de
prueba de Mercado Pago. Todo sobre los planes gratuitos de Vercel y Supabase y
sin landing, en `volleytip-clubs.vercel.app`. V9, V10 y V11 van después.

## Épicas

| Épica                                          | Alcance                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Tamaño | Depende de     | Issue |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ | -------------- | ----- |
| **V0** · Puesta a punto del repositorio        | CI encendido en este repositorio, con la base desechable de E20. Nombres de los proyectos (`volleytip-clubs-dev` y `-prod`) en el guardia de entornos y en `docs/entornos.md`. Versión de Node igual en Vercel y en `.nvmrc`. Etiquetas de la fábrica creadas. Sin esto ningún ticket posterior tiene red.                                                                                                                                                                                                                                                                     | S      | ninguna        | #1    |
| **V1** · Aislamiento demostrado con dos clubes | La suite de integración que siembra dos clubes y ataca cada listado, cada endpoint y cada tabla con un miembro de cada rol (RF-5 del PRD de E25). Cierra la lectura pública de `clubs` y de los textos de entrada (RF-8). Va antes de tocar la frontera: lo que falle es un hallazgo.                                                                                                                                                                                                                                                                                          | L      | V0             | #8    |
| **V2** · El club en la ruta                    | Cada club vive en `/<slug>`. El club de la petición se resuelve una vez, en la frontera, y viaja hasta el handler. Marca, manifiesto y metadatos del club de la ruta, con caché por club. Registro, confirmación y recuperación en ese club. Correos con la marca y los enlaces del club de quien los recibe. Pantalla "club no encontrado". Desaparece `DEFAULT_CLUB_SLUG`.                                                                                                                                                                                                   | L      | V1             |       |
| **V3** · Una persona en varios clubes          | Una identidad por persona y una ficha por club: se quita el único de `members.user_id` y todo lo que busca "la ficha de este usuario" pasa a "la ficha de este usuario en el club de la ruta". Pantalla "Mis clubes" y cambio de club sin volver a entrar. Quien no tiene ficha en un club no entra a él. Invitación a alguien que ya tiene cuenta.                                                                                                                                                                                                                            | L      | V2             |       |
| **V4** · País del club: moneda, hora e idioma  | Moneda por club, con pesos colombianos sin decimales. Zona horaria por club (`America/Bogota` por defecto) en calendario, horas de entrenamiento, tareas programadas y correos. Español como idioma por defecto. Sale `Australia/Melbourne` y AUD del código.                                                                                                                                                                                                                                                                                                                  | L      | V0             |       |
| **V5** · Marca VolleyTip y voleibol            | Colores, nombre y logo de VolleyTip en la entrada, los correos y la app sin club. Sale "Victoria Seadragons" del código, de los catálogos y de la semilla. Posiciones, categorías de evaluación y mínimos por posición de voleibol como valores por defecto de un club nuevo. La biblioteca general de ejercicios se queda para todos los clubes; sale de la semilla lo que sea de rugby subacuático.                                                                                                                                                                          | M      | V0             |       |
| **V6** · Crear club desde la web               | Quien se registra crea su club: nombre, slug, ciudad, logo y colores, y queda como Admin. El club nace con sus valores por defecto (V5) y su país (V4). Slugs reservados y validados. Protección contra abuso (correo confirmado, límite por persona, Turnstile). Enlace de invitación para socios. Aceptación de términos.                                                                                                                                                                                                                                                    | L      | V2, V3, V4, V5 |       |
| **V7a** · Cobros: cuotas y registro de pagos   | El catálogo de lo que el club cobra vive en nuestra base. El club define cuotas y a quién aplican; la app genera el cobro de cada socio en cada periodo. Pantalla de quién pagó y quién debe, pago marcado a mano (efectivo o transferencia), recordatorios y exportación. Funciona sin pasarela. Sustituye las membresías atadas a Stripe.                                                                                                                                                                                                                                    | L      | V2, V4         |       |
| **V7b** · Productos con stock                  | El club crea productos sueltos desde la app (un uniforme, una inscripción), con precio, opciones (tallas) y para todo el club o para grupos concretos. El socio los ve en Pagos y los compra por su cuenta; la compra genera un cobro de V7a. Unidades disponibles por opción, o sin límite: la unidad se aparta al iniciar la compra, se devuelve si el cobro se cancela o vence, y nunca se vende dos veces la última. "Quedan N" y "agotado" para el socio, ajuste a mano y ventas por producto para el Admin. Sustituye los productos creados en el panel de Stripe (E13). | L      | V7a            |       |
| **V8** · Pagos en línea con Mercado Pago       | El club conecta su cuenta de Mercado Pago desde la app (OAuth). El socio paga sus cobros en línea y el dinero entra a la cuenta del club. Avisos de pago (webhook), conciliación con los cobros de V7a y V7b, devoluciones (con su efecto en el stock) y desconexión. La pasarela va detrás de una interfaz para poder sumar otra. Se retira el código de Stripe.                                                                                                                                                                                                              | L      | V7a, V7b       |       |
| **V9** · Panel de plataforma                   | Rol de VolleyTip por encima de los clubes, en su propia tabla y con doble factor. Lista de clubes, ficha de un club, suspender y reactivar, y métricas básicas. Acceso de soporte con permiso del Admin y registro en la bitácora del club.                                                                                                                                                                                                                                                                                                                                    | M      | V6             |       |
| **V10** · Landing en volleytip.com             | Página del producto en el sitio de VolleyTip, en español e inglés, con qué es, para quién, capturas y el botón "Crear mi club". Los tickets viven en `cjgomezr/volleytip-web`; aquí queda la fila para ver la dependencia. Incluye apuntar la dirección definitiva a la app.                                                                                                                                                                                                                                                                                                   | M      | V6             |       |
| **V11** · Legal y salida a producción          | Términos, política de privacidad (Ley 1581 de 2012) y tratamiento de datos de menores. Vercel y Supabase en plan de pago, Resend con el volumen del lanzamiento, copias de seguridad y monitoreo. Lista de comprobación antes de abrir la landing.                                                                                                                                                                                                                                                                                                                             | M      | V6, V8         |       |

Fuera de esta entrega, a propósito:

- **Planes, topes y cobro a los clubes.** El piloto es gratis. Se diseña con
  uso real.
- **Cuentas "en prueba" y cola de espera.** Existen para proteger la factura
  del club, que todavía no hay.
- **Débito automático de la cuota con tarjeta.** V7a genera el cobro de cada
  periodo y V8 lo deja pagar en línea; el cobro sin intervención del socio
  llega después.
- **Pedidos, entregas e historial de inventario.** V7b lleva cuántas unidades
  quedan de cada producto y de cada talla. No sigue el pedido hasta la
  entrega ni guarda los movimientos del inventario.
- **Otra pasarela (Wompi) y otros países.**
- **Subdominio o dominio propio por club.**

## Carriles y orden

```mermaid
flowchart LR
  V0 --> V1 --> V2 --> V3 --> V6
  V0 --> V4 --> V6
  V0 --> V5 --> V6
  V2 --> V7a --> V7b --> V8
  V4 --> V7a
  V6 --> V9
  V6 --> V10
  V6 --> V11
  V8 --> V11
```

- **Carril A (varios clubes):** V1, V2, V3. Es el camino crítico y toca la
  frontera de cada petición, así que no se paraleliza consigo mismo.
- **Carril B (Colombia y marca):** V4 y V5. No tocan la frontera y pueden ir a
  la vez que el carril A desde el primer día.
- **Carril C (cobros):** V7a arranca cuando V2 y V4 cierran, en paralelo con
  V3 y V6, y V7b la sigue. V8 necesita además las credenciales de la
  aplicación de Mercado Pago; para el piloto interno bastan las de prueba.
- **Cierre:** V6 junta los tres carriles. V9, V10 y V11 van después y entre
  ellas no se bloquean.

Por qué este orden:

- **V1 antes que V2.** El esquema ya separa por `club_id`, pero nadie lo ha
  probado con dos clubes. La suite es la red para todo lo que viene.
- **V2 antes que V3.** Primero la app deja de suponer un solo club; después
  una persona puede estar en varios. Hacerlo al revés obliga a tocar dos veces
  cada consulta de "la ficha del usuario".
- **V7a y V7b separadas de V8.** Llevar los cobros y marcar pagos a mano ya le
  quita trabajo al club, no depende de ningún tercero, y deja a Mercado Pago
  como una forma más de pagar un cobro que ya existe.
- **V7b antes que V8.** Cuándo se aparta una unidad y cuándo se devuelve se
  decide con el cobro a mano, que es el caso simple. La pasarela llega con esa
  regla ya escrita y sólo añade el pago que no se completa.
- **V10 al final.** La landing no se abre hasta que crear un club funcione de
  punta a punta.

## Decisiones técnicas transversales

1. **Dirección de la app: `clubes.volleytip.com/<slug>`.** Decidido el 7 de
   diciembre de 2026. La landing vive en `volleytip.com/clubes`, dentro de
   `volleytip-web`, y su botón lleva a la app. Es un subdominio del dominio
   que ya es de VolleyTip: pide un registro DNS (CNAME a Vercel) y no toca ni
   el sitio ni Resend. Se descartó `volleytip.com/clubes/<slug>`, porque el
   sitio tendría que reenviar a Vercel todo el tráfico de los clubes y una
   caída del sitio tumbaría la app, y `volleytip.net`, porque saca al club del
   dominio donde llegó y del que salen los correos. El registro DNS se crea en
   V10; hasta entonces la app responde en `volleytip-clubs.vercel.app`.
2. **El club se resuelve en la frontera.** `src/proxy.ts` lee el slug de la
   ruta una vez y lo pasa al handler, como hoy hace con el rol. Ningún
   endpoint lo calcula por su cuenta. RLS sigue siendo la red de abajo.
3. **Identidad y ficha son cosas distintas.** La identidad es de Supabase
   Auth; la ficha (`members`) es por club y lleva rol, estado y todo lo demás.
   El club no va en el token de sesión.
4. **Una sola sesión para todos los clubes.** Lo permite el dominio único. Lo
   que impide ver otro club no es la cookie: es la ficha y RLS.
5. **Moneda y zona horaria son datos del club**, nunca constantes. Los montos
   se guardan en la unidad menor de la moneda.
6. **Los cobros viven en nuestra base.** La pasarela sólo cobra. Un cobro
   existe aunque el club no tenga pasarela, y un pago en línea y uno marcado a
   mano cierran el mismo cobro.
7. **La pasarela va detrás de una interfaz** con una sola implementación,
   Mercado Pago. No se construye soporte para elegir entre varias hasta que
   exista la segunda.
8. **La plata del socio nunca pasa por VolleyTip.** El cobro se crea con el
   token de la cuenta del club. Los tokens se guardan cifrados y sólo los lee
   el servidor.

## Estado

V0 tiene PRD aprobado (`docs/prd/v0-puesta-a-punto.md`) y sus tickets (épica #1, tickets #2 a #7). V1 tiene PRD aprobado (`docs/prd/v1-aislamiento-dos-clubes.md`) y sus tickets (épica #8, tickets #9 a #21). Las
demás épicas no tienen PRD ni issue todavía. El PRD de E25 (en la rama `prd-e25`
de `sea-dragons-web`) es la base de V1 y V2, con dos cambios: el club va en la
ruta y no en el subdominio, y una persona puede estar en varios clubes.
