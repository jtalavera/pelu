# HU-80 — Resolver a mano una inutilización de numeración rechazada

**Como** administrador del salón, **quiero** poder dar por resuelta, dentro de la aplicación, una
inutilización de numeración que SIFEN rechazó **para** que deje de figurar como trabajo pendiente
cuando ya la resolví por otro medio (portal e-Kuatia) o no corresponde reportarla (datos de prueba),
y entender por qué SIFEN la rechazó.

Pantalla: Configuración → SIFEN → «Numeración inutilizada». Mockups: opción A («Marcar como resuelta»
por fila + diálogo con motivo) con las explicaciones de la opción C (causa del rechazo y reintento).

## Contexto

Cuando SIFEN rechaza una factura, la app registra una inutilización pendiente para ese número. Si
SIFEN rechaza también la inutilización (por ejemplo «Número de timbrado no corresponde al
contribuyente»), no había forma de sacarla de la lista: reenviar devuelve el mismo rechazo mientras
el dato no se corrija.

## Criterios de aceptación

1. **Acción solo donde corresponde.** Una inutilización **Rechazada** muestra el botón «Marcar como
   resuelta» junto a «Enviar a SIFEN». Una **Pendiente de envío** no lo muestra.
2. **Diálogo con motivo obligatorio.** El diálogo avisa que solo actualiza el registro de Femme y
   **no envía nada a SIFEN** ni anula la factura. Pide un motivo (la reporté por otro medio / no
   corresponde reportarla / otro) y un detalle de **al menos 10 caracteres**; si es más corto se
   muestra el error en rojo con un ejemplo y no se guarda nada. «Cancelar» cierra sin cambios.
3. **Queda registrada como «Resuelta manualmente».** Al confirmar, la fila muestra la insignia
   «Resuelta manualmente», quién la marcó, la fecha y el detalle; ya no se puede enviar a SIFEN y la
   factura original no cambia.
4. **Reabrir.** «Reabrir» devuelve la inutilización a «Rechazada» y vuelve a ser accionable.
5. **Causa del rechazo explicada.** Si SIFEN rechazó por «el número de timbrado no corresponde al
   contribuyente», la fila explica que reenviar con el mismo timbrado devuelve el mismo rechazo, los
   pasos para revisarlo y un enlace «Revisar timbrado» a Configuración → Timbrado. Otras causas no
   muestran esa explicación.
6. **Reintento cuando SIFEN no responde.** Si SIFEN no responde al enviar, la fila avisa «Es
   temporal» (sin error en rojo) y el botón pasa a «Reintentar envío».
7. **Reglas del servidor.** Solo un administrador puede resolver o reabrir. Resolver exige un motivo
   válido, un detalle de 10 a 500 caracteres y que la inutilización esté rechazada; reabrir exige
   que esté resuelta manualmente; una resuelta manualmente no se envía a SIFEN hasta reabrirla.
8. **Bilingüe.** Todo el texto nuevo existe en español e inglés, y los códigos de error del servidor
   se traducen (`femme.apiErrors.*`).

## Notas

- Marcar como resuelta cambia solo el registro de la inutilización (estado `RESOLVED_MANUALLY`, con
  quién, cuándo y por qué); no toca la factura ni su estado ante SIFEN.
- Una inutilización resuelta manualmente deja de contar en «inutilizaciones pendientes de reportar».
- La auditoría general registra el `POST .../resolve` y `.../reopen` con el usuario que los hizo.
