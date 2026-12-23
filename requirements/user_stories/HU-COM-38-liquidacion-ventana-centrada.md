# HU-COM-38 · El detalle de la liquidación se abre en una ventana centrada

| Campo      | Valor                      |
| ---------- | -------------------------- |
| **ID**     | HU-COM-38                  |
| **Módulo** | Comisiones (front)         |
| **Estado** | `In Progress`              |

## Definiciones transversales

Multi-tenant y convenciones: [PRD Femme MVP v1](../prds/femme_historias_usuario_mvp_v1.md#definiciones-transversales). Módulo base: [Módulo de comisiones v1](../prds/femme_modulo_comisiones_v1.md). Reemplaza la presentación de [HU-COM-35](HU-COM-35-liquidacion-en-panel-lateral.md) (panel lateral); todo lo demás de esa historia (se ve al instante, ‹ ›, acciones, dirección `?settlement=N`) se mantiene. Opción A (ventana centrada) del mockup aprobado.

---

## Historia de usuario

**Como** administradora del salón,  
**quiero** que el detalle de una liquidación se abra en una ventana en el centro, sobre la lista oscurecida,  
**para** revisarla con espacio, sin un panel pegado al costado, y volver a la lista tal como estaba.

---

## Criterios de aceptación

1. **Ventana centrada**: tocar una liquidación (en cualquier pestaña: Por aprobar, Por pagar o Pagadas) abre el detalle en una ventana en el medio de la pantalla; la lista queda detrás, oscurecida, y la fila abierta sigue resaltada.
2. **Anterior / Siguiente al pie**: el pie de la ventana trae «‹ Anterior» y «Siguiente ›» con la posición («1 de 2») y «Abrir en pantalla completa»; en los extremos el botón se deshabilita.
3. **Las acciones siguen el estado**: en una liquidación por aprobar se ve «Aprobar»; en una aprobada, «Registrar pago» (y ya no «Aprobar»); en una pagada no hay ni una ni otra, se ve quién y cómo se pagó y se puede descargar el PDF.
4. **Se cierra** con ✕, con un toque fuera de la ventana y con Esc; la lista queda como estaba.
5. **En el celular** la ventana cabe en el ancho de la pantalla, hace scroll por dentro y el pie con Anterior / Siguiente queda a la vista.
6. **El menú ⋮ de cada línea funciona dentro de la ventana**: en una liquidación por aprobar, tocar los tres puntos de una línea abre su menú por encima de la ventana (antes quedaba detrás y no se veía) y «Reasignar» abre su diálogo. En la pantalla completa ya funcionaba.

## Fuera de alcance

Cambios de contenido o de cálculo de la liquidación; la pantalla completa (`/app/commissions/settlements/N`) no cambia.
