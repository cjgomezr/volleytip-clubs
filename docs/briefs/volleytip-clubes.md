# VolleyTip Clubes: el producto para clubes de voleibol en Colombia

**Estado:** borrador para discutir · **Fecha:** 7 de diciembre de 2026 · **Dueño:** Camilo (cjgomezr)

Este repositorio nació como copia del gestor del club Victoria Seadragons
(`cjgomezr/sea-dragons-web`). Desde hoy es otro producto: un gestor de clubes
con la marca VolleyTip, que se vende a clubes de voleibol en Colombia. Un club
entra a la web de VolleyTip, se registra y tiene su espacio el mismo día, sin
que nadie de VolleyTip intervenga.

Este documento es la fuente del plan de `docs/plan-maestro.md` (sección
"VolleyTip Clubes"). Parte de `docs/briefs/plataforma-clubes.md`, escrito el 6
de noviembre de 2026 para el mismo modelo de negocio en Australia, y anota qué
se mantiene y qué cambia.

## 1. Decisiones del 7 de diciembre de 2026

| Tema                         | Decisión                                                                                                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Mercado                      | Clubes de voleibol en Colombia. Español por defecto, pesos colombianos y hora de Colombia.                                                                                                             |
| Marca                        | VolleyTip. Colores y nombre de VolleyTip en la app; cada club conserva su logo y sus colores dentro de su espacio.                                                                                     |
| Dirección de cada club       | `clubes.volleytip.com/<slug>`: un solo dominio para todos, con el club en la ruta. Sin subdominio por club.                                                                                            |
| Una persona, varios clubes   | Sí: una cuenta sirve para todos los clubes de la persona, y cambia de uno a otro sin volver a entrar.                                                                                                  |
| Landing                      | En volleytip.com, dentro del sitio actual (`cjgomezr/volleytip-web`), con el botón "Crear mi club".                                                                                                    |
| Cobro a los clubes           | Gratis mientras dura el piloto. Los planes y los topes se deciden con uso real.                                                                                                                        |
| Cobros del club a sus socios | Entran en la primera versión. Cobrar es el trabajo más pesado de un club; sin eso la app no le quita carga.                                                                                            |
| Pasarela                     | Mercado Pago, con la cuenta de cada club. La plata de los socios entra directo a la cuenta del club; lo que el club le pague a VolleyTip entra a la cuenta de VolleyTip. Los dos flujos no se mezclan. |
| Cuentas de servicio          | Todo a nombre de VolleyTip: Supabase (`volleytip-clubs-dev` y `volleytip-clubs-prod`), Vercel (`volleytip-clubs`) y Resend sobre `volleytip.com`. Ver `docs/entornos.md`.                              |

## 2. Qué cambia respecto al brief de noviembre

| Tema                | Brief de noviembre                                              | Ahora                                                                                                         |
| ------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Dominio             | Dominio nuevo, con subdominio por club y DNS comodín            | Un solo dominio de VolleyTip y el club en la ruta. No hay DNS comodín ni cambio de nameservers.               |
| Sesión              | Una sesión por subdominio; al cambiar de club se entra otra vez | Una sesión para todos los clubes de la persona.                                                               |
| Pasarela            | Stripe Connect (el club cobra) y Stripe Billing (nos paga)      | Mercado Pago con la cuenta del club. Stripe no opera para empresas colombianas. El cobro a los clubes espera. |
| Planes y topes      | Plan gratis con topes, planes pagos por cuenta activa           | Fuera de la primera versión. Piloto gratis y sin topes.                                                       |
| Cuentas "en prueba" | Estado nuevo con cupo mensual                                   | Fuera de la primera versión: existe para no inflar la factura, y todavía no hay factura.                      |
| Países              | Lista de países donde opera Stripe                              | Solo Colombia. Moneda y zona horaria quedan por club para no cerrar la puerta a otros países.                 |
| Landing             | En la misma app, en el dominio raíz                             | En volleytip.com, en otro repositorio.                                                                        |
| Legal               | Empresa australiana, Privacy Act, GST                           | Colombia: Ley 1581 de 2012 (habeas data), menores de edad, y la figura con la que VolleyTip factura.          |

Se mantiene sin cambios: un solo Supabase con los datos separados por club, el
club se crea solo desde la landing, el catálogo de lo que el club cobra vive
en nuestra base (opción B de la sección 8 del brief de noviembre), el rol de
plataforma con su panel, y que al club nunca se le borra nada sin aviso.

## 3. El recorrido de un club

1. Llega a la landing en volleytip.com y pulsa "Crear mi club".
2. Crea su cuenta (o entra con la que ya tiene) y confirma su correo.
3. Crea el club: nombre, dirección (`/<slug>`), ciudad, logo y colores. Queda
   como Admin.
4. Invita a sus socios con un enlace.
5. Conecta su cuenta de Mercado Pago, si quiere cobrar en línea. Sin
   conectarla puede llevar los cobros y marcar a mano los pagos en efectivo o
   por transferencia.
6. Define sus cuotas. La app genera el cobro de cada socio en cada periodo,
   avisa, y muestra quién pagó y quién debe.

## 4. Cómo cobra el club

En Colombia la mayoría paga la mensualidad por PSE, Nequi o transferencia, no
con una tarjeta guardada. Por eso la primera versión no depende del débito
automático:

- El club define la cuota y a quién aplica. La app genera el cobro de cada
  socio en cada periodo.
- El socio lo paga en línea por Mercado Pago (tarjeta, PSE, efectivo en
  puntos), o el club lo marca como pagado si recibió efectivo o transferencia.
- El club ve en una sola pantalla quién está al día y quién debe, y la app
  manda los recordatorios.

El débito automático con tarjeta queda para después de la primera versión.

Comisiones de Mercado Pago en Colombia (por confirmar en su página antes de
publicarlas en la landing): 3,29% + 800 COP + IVA con el dinero disponible al
instante, 2,99% a 7 días y 2,79% a 14 días. Las paga el club.

## 5. Lo que sigue abierto

Revisado con el dueño el 8 de diciembre de 2026.

1. **Nombre del producto** en la landing y en los correos: "VolleyTip Clubes"
   es el provisional. Aplazado: se decide antes de V10.
2. **Con qué figura factura VolleyTip en Colombia** y quién firma los términos.
   Sin respuesta todavía. Bloquea V11, no lo anterior.
3. **Vercel y Supabase de pago.** Se sigue en los planes gratuitos durante el
   desarrollo. El plan Hobby de Vercel no permite uso comercial y el plan
   gratis de Supabase pausa los proyectos sin actividad, así que se suben
   antes de abrir la landing (V11).
4. **GitHub Actions.** Encendido en este repositorio el 8 de diciembre de
   2026; todavía no ha corrido ningún workflow aquí. La facturación no está
   bloqueada: en `sea-dragons-web` los workflows fallaron del 27 al 30 de
   noviembre con "recent account payments have failed or your spending limit
   needs to be increased" y volvieron a pasar el 2 de diciembre, lo que apunta
   a que se agotó el cupo mensual de minutos. Los dos repositorios gastan del
   mismo cupo, así que V0 tiene que mirar cuánto consume cada PR.
5. **Cuánto y cómo se le cobra al club** después del piloto. Por plantear. La
   duda es entre una mensualidad fija y un precio por socio; la cifra de
   partida para la segunda es de unos 1.000 COP por socio al mes. Sigue fuera
   de esta entrega.

Cerrado:

- **Qué se hace con el entrenamiento** (rutinas y ciclos, E35 a E38). La
  biblioteca general de ejercicios se queda: no es de ningún club, sirve para
  cualquier deporte y la ven todos. Cada club crea además sus propios
  ejercicios, del deporte que quiera, y esos son sólo suyos. El modelo ya es
  así (`training_exercises.club_id` vacío en la biblioteca, D12 del PRD de
  E35). A V5 le queda sacar de la semilla lo que sea de rugby subacuático.
