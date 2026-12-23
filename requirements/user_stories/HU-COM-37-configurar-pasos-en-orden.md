# HU-COM-37 · Configurar: los pasos se leen en orden y lo configurado se ve y se edita en el lugar

| Campo      | Valor                    |
| ---------- | ------------------------ |
| **ID**     | HU-COM-37                |
| **Módulo** | Comisiones (front)       |
| **Estado** | `In Progress`            |

## Definiciones transversales

Multi-tenant y convenciones: [PRD Femme MVP v1](../prds/femme_historias_usuario_mvp_v1.md#definiciones-transversales). Módulo base: [Módulo de comisiones v1](../prds/femme_modulo_comisiones_v1.md). Evoluciona [HU-COM-18](HU-COM-18-configurar-pasos-plegados.md) (pasos plegados) y [HU-COM-34](HU-COM-34-configurar-escalera-de-reglas.md).

---

## Historia de usuario

**Como** administradora del salón,  
**quiero** que Comisiones › Configurar se lea como una secuencia de pasos en orden, y ver y editar lo ya configurado sin adivinar,  
**para** saber qué hice, qué falta y cuándo ya puedo liquidar.

---

## Contexto

Las tres tarjetas de Configurar eran iguales entre sí (un ✓ verde o un número gris) y nada decía que se recorren en orden, que el 1 y el 2 son obligatorios y el 3 opcional, ni cuál toca ahora. Con todo al día, cada paso quedaba como una frase y había que abrirlo para ver qué valor tenía, y al abrirlo no se notaba que se editaba algo ya existente.

Se eligieron la opción A de «pasos en orden» (línea de tiempo vertical) y la opción A de «edición» (resumen con valores a la vista y edición en el lugar) de los mockups.

---

## Criterios de aceptación

1. **Línea de tiempo.** Los pasos van unidos por una línea (verde después de un paso hecho) y cada uno trae «Paso n de 3»; el tercero dice «· opcional» y tiene el círculo punteado.
2. **Valores a la vista.** Con el paso plegado se ven sus valores: base de cálculo y periodicidad (paso 1), un chip con el % de cada grupo —o «Sin %» en ámbar— (paso 2) y la retención y el destino del costo de producto (paso 3).
3. **Editar en el lugar.** Un paso hecho tiene «Editar»; al abrirlo queda marcado «Editando», con el borde resaltado, los otros pasos se atenúan y no hay otro cambio de pantalla. Un paso pendiente se completa y no tiene esa marca.
4. **Cerrar / seguir.** Un paso hecho abierto tiene «Cerrar» y, salvo el último, «Seguir al paso n+1», que lo pliega y abre el siguiente.
5. **Todo listo.** Con los pasos obligatorios completos aparece «Todo listo: ya podés liquidar» con el acceso a Liquidar; con alguno pendiente no aparece.
6. **Los cambios siguen igual.** Cambiar un valor sigue pidiendo cómo aplicarlo (desde ahora, próximo período o desde el inicio del período) y los valores a la vista se actualizan al guardar.
7. **Bilingüe y tema.** Textos en es/en; claro y oscuro; en celular la línea de tiempo cabe sin scroll horizontal.

---

## Fuera de alcance

Guardar varios cambios juntos con un solo «Aplicar desde»: hoy cada cambio pregunta cómo aplicarse (HU-COM-09, tres opciones con vista previa) y el % de cada grupo se edita en «Poner los %», otra pantalla. Unificarlo es una decisión de producto aparte.
