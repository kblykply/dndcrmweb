import type { PaymentSourceCase } from "./types";

export function customerActionsAllowed(item: Pick<PaymentSourceCase, "unallocatedCredit">) {
  return item.unallocatedCredit?.status === "clear";
}
export function closureWarning(item: Pick<PaymentSourceCase, "unallocatedCredit">, tr: boolean) {
  if (item.unallocatedCredit?.status === "blocked")
    return tr
      ? "Caride kapatılmamış hareket var. Tanem Hanım ile görüşün. Kontrol tamamlanıp Logo verileri güncellenene kadar borç bildirimi, ekstre ve cari takip işlemleri kapalıdır."
      : "Please contact Ms. Tanem about the unallocated credit on this account. Debt notifications, statements and payment follow-up actions are blocked until the review is complete and Logo data is refreshed.";
  return tr
    ? "Kapatma kontrolü doğrulanamadı. Logo verileri güncellenene kadar borç bildirimi, ekstre ve cari takip işlemleri kapalıdır."
    : "Payment closure could not be verified. Debt notifications, statements and payment follow-up actions are blocked until Logo data is refreshed.";
}
export function requireCustomerActions(item: Pick<PaymentSourceCase, "unallocatedCredit">, tr: boolean) {
  if (!customerActionsAllowed(item)) throw new Error(closureWarning(item, tr));
}
