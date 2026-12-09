import type { NavigateFunction } from "react-router-dom";
import { femmeJson } from "../api/femmeClient";
import type { ServiceRecordDetail } from "../api/serviceRecords";
import { passTechnicalChargeGate } from "./technicalChargeGate";

/**
 * "Cobrar" on a service record: opens Facturación on the new-invoice tab with the record's client,
 * lines and tips prefilled. The record only carries the client's name/RUC, so the profile is loaded
 * to prefill the invoice's recipient email (it is written back to the client if edited there).
 */
export async function billServiceRecord(
  navigate: NavigateFunction,
  record: ServiceRecordDetail,
): Promise<void> {
  // HU-FTE-01 criterio 8: a dismissible warning when a technical record is missing; it never blocks.
  if (!(await passTechnicalChargeGate(record.id))) return;
  let email: string | null = null;
  let fiscal: {
    identityDocumentNumber?: string | null;
    identityDocumentType?: string | null;
    taxpayerType?: string | null;
    businessName?: string | null;
  } = {};
  try {
    const client = await femmeJson<{
      email: string | null;
      identityDocumentNumber?: string | null;
      identityDocumentType?: string | null;
      taxpayerType?: string | null;
      businessName?: string | null;
    }>(`/api/clients/${record.clientId}`);
    email = client.email;
    fiscal = {
      identityDocumentNumber: client.identityDocumentNumber ?? null,
      identityDocumentType: client.identityDocumentType ?? null,
      taxpayerType: client.taxpayerType ?? null,
      businessName: client.businessName ?? null,
    };
  } catch {
    // Best effort: the invoice form still works with a blank email.
  }
  navigate("/app/billing", {
    state: {
      activeTab: "invoice",
      prefillServiceRecord: {
        serviceRecordId: record.id,
        client: {
          id: record.clientId,
          fullName: record.clientFullName,
          phone: null,
          email,
          ruc: record.clientRuc,
          ...fiscal,
        },
        lines: record.lines.map((l) => ({
          serviceId: l.serviceId,
          description: l.description,
          unitPrice: l.unitPrice,
          quantity: l.quantity,
          professionalId: l.professionalId,
        })),
        tipsAmount: record.tipsTotal,
        tips: record.tips.map((tp) => ({ professionalId: tp.professionalId, amount: tp.amount })),
      },
    },
  });
}
