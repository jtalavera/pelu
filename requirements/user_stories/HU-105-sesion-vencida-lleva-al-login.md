# HU-105 · Una sesión vencida lleva al login (no al error genérico)

| Campo | Valor |
|--------|--------|
| **ID** | HU-105 |
| **Módulo** | Autenticación |
| **Estado** | `Done` |

## Historia de usuario

**Como** administradora que dejó la pestaña abierta (por ejemplo, la computadora estuvo en reposo toda la noche),
**quiero** que al volver y tocar cualquier cosa el sistema me lleve al login con el aviso «Tu sesión expiró»,
**para** no ver un «Ocurrió un error inesperado» que no me dice qué hacer.

## Contexto

La sesión dura 8 horas y se renueva sola mientras la pestaña está activa. Si la computadora duerme, la renovación
no corre y el token vence. Hasta ahora la primera pantalla que pedía datos (p. ej. pasar de semana en la Agenda)
mostraba el error genérico y la sesión recién se cerraba en la siguiente renovación automática.

## Criterios de aceptación

1. **Sesión vencida → login.** Si una llamada de la pantalla responde 401 y `/api/me` también responde 401, la sesión se
   cierra y se va al login con el aviso «Tu sesión expiró. Iniciá sesión nuevamente.».
2. **Un 401 solo de esa llamada no cierra la sesión.** Si `/api/me` sigue respondiendo bien, la pantalla queda como está
   y muestra el error de siempre.
3. **Otros errores no sacan de la pantalla.** Un error del servidor (500) se muestra como error de la pantalla y la
   sesión sigue.
4. **Al volver a la pestaña** (visible de nuevo) se intenta renovar la sesión, sin esperar al próximo temporizador.

## Implementación

- `api/femmeClient.ts`: ante un 401 de una sesión normal consulta `/api/me`; si también es 401 avisa con
  `auth/sessionExpired.ts`. `AppShell` y `PlatformShell` escuchan el aviso y hacen `logout("expired")`.
- `auth/useSessionRefresh.ts`: además de `focus`, renueva en `visibilitychange`.
- **Pruebas:** Vitest `femmeClient.test.ts`; Playwright `hu-105-sesion-vencida-lleva-al-login.spec.ts` (AC1–AC3). El AC4 depende
  de la visibilidad real de la pestaña y se cubre con la misma ruta de código que `focus` (renovación), no con un test propio.
