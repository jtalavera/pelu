# HU-COM-35 · La liquidación se abre en un panel lateral

| Campo      | Valor                      |
| ---------- | -------------------------- |
| **ID**     | HU-COM-35                  |
| **Módulo** | Comisiones (front + API)   |
| **Estado** | `In Progress`              |

## Definiciones transversales

Multi-tenant y convenciones: [PRD Femme MVP v1](../prds/femme_historias_usuario_mvp_v1.md#definiciones-transversales). Módulo base: [Módulo de comisiones v1](../prds/femme_modulo_comisiones_v1.md). Parte de [HU-COM-06](HU-COM-06-liquidaciones.md) (detalle de la liquidación), [HU-COM-15](HU-COM-15-experiencia-rediseno.md) y [HU-COM-28](HU-COM-28-liquidar-pestanas.md) (Liquidar por pestañas). Opción B (panel lateral) del mockup aprobado. **Desde [HU-COM-38](HU-COM-38-liquidacion-ventana-centrada.md) el detalle se abre en una ventana centrada en lugar del panel lateral; el resto de los criterios sigue igual.**

---

## Historia de usuario

**Como** administradora del salón,  
**quiero** ver el detalle de una liquidación en un panel al costado sin salir de la lista,  
**para** revisar y aprobar varias seguidas sin esperar una pantalla nueva cada vez.

---

## Contexto

Tocar una liquidación llevaba a otra pantalla que tardaba en cargar y obligaba a volver a la lista. El backend además consultaba en cada apertura todas las reversiones del salón y las líneas de la liquidación varias veces.

---

## Criterios de aceptación

1. **Se abre en un panel a la derecha**: tocar la liquidación de una fila (el texto «Liquidación #N» o «Ver») abre el detalle en un panel; la lista queda detrás y la fila abierta se resalta. La dirección pasa a `/app/commissions/liquidar?settlement=N`.
2. **Se ve al instante**: el encabezado (monto y estado) sale con lo que ya sabe la lista y solo las líneas esperan (con marcadores de carga). Al pasar el puntero o enfocar el enlace, el detalle se pide por adelantado.
3. **‹ ›**: pasan a la liquidación anterior o siguiente de la pestaña abierta, con su posición («1 de 2»); en los extremos la flecha se deshabilita. Nunca se ven las líneas de la profesional anterior mientras llega la nueva.
4. **Se cierra** con ✕, con Esc y con «atrás» del navegador; la lista queda como estaba.
5. **Las acciones siguen igual** (aprobar, marcar pagada, + ajuste, descargar PDF, anular) y la lista las acompaña: la fila pasa a la pestaña que corresponde y los contadores se actualizan; al anular, el panel se cierra.
6. **Se puede abrir directo**: la dirección con `?settlement=N` abre el panel al cargar, y «Abrir en pantalla completa» lleva a la página de siempre (`/app/commissions/settlements/N`), que sigue funcionando (también desde Equipo y Liquidaciones).
7. **Más rápido en el servidor**: el detalle carga las líneas una sola vez y pregunta solo por las reversiones de sus propias líneas (no las de todo el salón). Los importes y el contenido son los mismos.

## Fuera de alcance

Cambios de cálculo o de qué contiene una liquidación.
