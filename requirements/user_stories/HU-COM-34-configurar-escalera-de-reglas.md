# HU-COM-34 · Configurar: «Cuánto paga cada cosa» con las tres capas y un probador

| Campo      | Valor                      |
| ---------- | -------------------------- |
| **ID**     | HU-COM-34                  |
| **Módulo** | Comisiones (front)         |
| **Estado** | `In Progress`              |

## Definiciones transversales

Multi-tenant y convenciones: [PRD Femme MVP v1](../prds/femme_historias_usuario_mvp_v1.md#definiciones-transversales). Módulo base: [Módulo de comisiones v1](../prds/femme_modulo_comisiones_v1.md). Parte de [HU-COM-20](HU-COM-20-comisiones-reglas-simples.md) (las cuatro capas de reglas) y rediseña el paso 2 de [HU-COM-18](HU-COM-18-configurar-pasos-plegados.md) (opción B del mockup aprobado).

---

## Historia de usuario

**Como** administradora del salón,  
**quiero** ver en un solo lugar de Configurar dónde se pone el % de un grupo, de un servicio que cobra distinto y de una profesional que cobra distinto, y probar un caso,  
**para** no buscar en tres pantallas distintas ni adivinar qué regla decide lo que cobra cada una.

---

## Contexto

Hasta ahora los grupos se veían en el paso 2, las excepciones por servicio eran un recuadro punteado al final que llevaba a otra pantalla, y las profesionales que cobran distinto se cargaban en Equipo › ficha › Reglas. Nada decía que son capas de una misma escalera. **Solo cambia cómo se presenta**: las reglas, los % y los cálculos son los de HU-COM-20 (no hay cambios de backend).

---

## Criterios de aceptación

1. **El paso 2 se llama «Cuánto paga cada cosa»** y, abierto, muestra tres tarjetas en el orden en que se aplican: ① por grupo, ② un servicio que cobra distinto, ③ una profesional que cobra distinto. Cada una dice cuántas reglas tiene y lista las primeras (con «y N más»). Debajo del título, la frase «gana la última regla que aplica».
2. **«Probá un caso»**: se elige un servicio o producto y una profesional (o «cualquiera, sin regla propia») y se ve la cadena General → Grupo → Servicio → Profesional con la regla que gana resaltada, cuánto cobra y por qué. Arranca en un servicio donde alguien cobra distinto. Un grupo sin % y un servicio sin grupo pagan el % general (de servicios o de productos).
3. **Atajos**: «Poner los %» y «Ordenar grupos y servicios» (tarjeta 1), «Ver y agregar» del servicio (lleva a las excepciones por servicio) y «Ver y agregar» de la profesional (lleva a Equipo). Cada grupo de la tarjeta 1 abre sus % como antes.
4. **Se va el recuadro punteado de excepciones.** Al final de Configurar quedan solo los cambios programados (con cuántos hay) y «Cambios programados e historial».
5. **El costo de producto se señala**: una línea del paso 2 dice que se pone en «Más opciones» al cambiar un %.
6. **Se actualiza**: lo que se cambia en los grupos o reglas aparece al volver a Configurar (grupos, contadores y probador). Si las reglas no llegan, los grupos siguen funcionando y el probador no se muestra.

## Fuera de alcance

Cambios de cálculo, de la API o de dónde se editan las reglas (siguen en «Poner los %», «Excepciones por servicio» y la ficha de la profesional).
