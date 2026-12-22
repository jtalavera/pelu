# HU-125 · «Nuevo turno»: crear un cliente sin salir del formulario

**Como** administradora,
**quiero** crear un cliente nuevo mientras agendo un turno,
**para** no tener que salir a Clientes, crearlo y volver a empezar el turno.

## Qué pasaba

El campo «Cliente» del formulario de turno solo dejaba elegir un cliente existente o «Cliente ocasional (sin registro)». Para agendar a alguien nuevo había que salir, crearlo en Clientes y volver a cargar todo.

## Criterios de aceptación

1. **La lista de clientes termina siempre en «+ Nuevo cliente»** (fila fija al final, de 44 px). Si ya se escribió algo en la búsqueda, la fila dice «Crear cliente «texto»» y arranca el alta con ese nombre.
2. **Alta rápida** (ventana sobre el formulario; no pierde lo ya cargado): nombre completo (obligatorio), teléfono y correo (opcionales). Al guardar, el cliente se crea, queda elegido en el turno y se ve una nota «Nuevo» con su teléfono y «Podés completar RUC y más datos en Clientes».
3. **Validación** con los mismos controles de Clientes, cada error con la regla y un ejemplo: nombre obligatorio, teléfono completo `(0981) 123-456`, correo `ana@example.com`.
4. **Teléfono repetido:** si el teléfono ya es de un cliente activo, se avisa («Ya hay un cliente con ese teléfono: …») y se ofrece «Usar este cliente» (queda elegido sin crear nada) o «Es otra persona, crear igual».
5. **Cancelar y Escape** cierran solo el alta rápida: el formulario de turno y lo cargado siguen ahí, con el cliente que había.
6. **Celular (390 px):** el alta rápida entra sin desplazamiento horizontal, campos a todo el ancho y botones de 44 px.
7. **La profesional no ve la fila:** solo el salón crea clientes (HU-68).
8. Textos en español e inglés; tema claro y oscuro.

## Notas

- La fila se agrega al selector buscable (`SearchableSelect`, opción `createOption`); además, un campo ya enfocado abre la lista al hacer clic.
- No cambia el alta completa de Clientes ni el flujo de facturación (que sigue yendo a Clientes).

## Verificación

- Vitest `SearchableSelect.test.tsx`.
- Playwright `hu-125-turno-nuevo-cliente-rapido.spec.ts` (criterios 1–7).
