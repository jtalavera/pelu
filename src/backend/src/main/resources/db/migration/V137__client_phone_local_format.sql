-- ── V137: teléfonos de clientes creados desde la reserva online en formato del formulario ──────────
-- La reserva online guardaba el celular en formato internacional (+595982402579) y el formulario de Clientes solo
-- acepta «(0982) 402-579», así que esas fichas no se podían editar. Se reescriben a la forma local, solo las que
-- tienen exactamente la forma +5959XXXXXXXX (celular paraguayo); cualquier otro valor queda como está.
-- El teléfono sigue siendo el mismo número: las búsquedas por los últimos dígitos y el consentimiento de WhatsApp
-- comparan el número normalizado, no el texto.

UPDATE clients
SET phone = '(0' + SUBSTRING(phone, 5, 3) + ') ' + SUBSTRING(phone, 8, 3) + '-' + SUBSTRING(phone, 11, 3)
WHERE phone LIKE '+5959[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]';
