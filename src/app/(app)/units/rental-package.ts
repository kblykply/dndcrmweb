export const RENTAL_PACKAGES = [
  "FULL_FURNISHED",
  "CUSTOM",
  "WHITE_GOODS_ONLY",
  "NOT_INTERESTED",
] as const;

export type RentalPackage = (typeof RENTAL_PACKAGES)[number];

export function rentalPackageLabel(status: string | undefined, locale: string) {
  if (status === "FULL_FURNISHED") return "Full furnished";
  if (status === "CUSTOM") return locale === "tr" ? "Özel mobilya" : "Custom furniture";
  if (status === "WHITE_GOODS_ONLY") return locale === "tr" ? "Sadece beyaz eşya" : "White goods only";
  return locale === "tr" ? "İlgilenmiyor" : "Not interested";
}
