/**
 * HU-FTE-01 criterio 8: «Avisar si falta el registro técnico antes de cobrar». "Cobrar" is started from
 * several screens (the ficha editor, Hoy, Resumen, the turno's detail) through `billServiceRecord`, so
 * the warning is a gate every one of them passes: a host mounted once in the shell (it knows the flag
 * and can draw a dialog) registers the handler; where there is no host the gate is open.
 */
type Handler = (serviceRecordId: number) => Promise<boolean>;

let handler: Handler | null = null;

export function registerTechnicalChargeGate(next: Handler | null): void {
  handler = next;
}

/** `true` to go on charging, `false` when the person chose to complete the technical record first. */
export async function passTechnicalChargeGate(serviceRecordId: number): Promise<boolean> {
  if (!handler) return true;
  try {
    return await handler(serviceRecordId);
  } catch {
    return true; // a warning is never a reason to stop a charge
  }
}
