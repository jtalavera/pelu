# HU-139 · La ventana del cliente mantiene su tamaño y su ayuda se entiende

**Como** administradora, **quiero** que la ventana del cliente no cambie de tamaño al pasar de una pestaña a otra, y que el botón de ayuda diga qué es, **para** no perder de vista lo que estoy tocando ni preguntarme qué significa un «?» suelto.

## Qué pasaba

- La ventana (HU-137) crecía o se achicaba según el contenido de cada pestaña.
- Arriba a la izquierda aparecía un «?» sin forma de botón. Es el acceso al recorrido guiado de la ficha; el botón flotante de siempre queda tapado por el fondo de la ventana, así que la ventana trae el suyo, pero no se entendía.

## Criterios de aceptación

- **AC1** — La ventana mide lo mismo en las cinco pestañas (Datos, Turnos, Facturas, Ficha técnica, Historial); lo que no entra se desplaza dentro de ella. Los botones Cancelar / Guardar siguen fijos abajo en «Datos».
- **AC2** — En el celular la ventana sigue entrando en la pantalla (alto máximo = pantalla menos el margen), sin scroll de lado.
- **AC3** — ~~El botón del recorrido es un botón reconocible, con borde, el «?» y el texto «Tour»~~. Reemplazado por HU-142: la ventana ya no tiene ese botón.

## Pruebas

- Playwright: `e2e/tests/hu-139-cliente-ventana-fija-y-ayuda-clara.spec.ts`.
