export type Sale = {
  id?: string;
  chassis: string;
  dealer_code: string;
  promo_code: string;
  bast_date: string;
  claim_date?: string | null;
  claim_result?: string | null;
};

export type Category = "Claim H+1" | "Belum Klaim" | "Rejected" | "Overdue" | "Claim di luar H+1" | "Perlu Verifikasi";

const date = (value: string) => new Date(`${value.slice(0, 10)}T00:00:00Z`);

export function h1Deadline(bastDate: string) {
  const deadline = date(bastDate);
  deadline.setUTCDate(deadline.getUTCDate() + 1);
  return deadline;
}

export function categoryOf(sale: Sale, today = new Date()): Category {
  if (!sale.chassis || !sale.bast_date) return "Perlu Verifikasi";
  if (/(reject|ditolak|tolak)/i.test((sale.claim_result ?? "").trim())) return "Rejected";
  if (sale.claim_date) return date(sale.claim_date) <= h1Deadline(sale.bast_date) ? "Claim H+1" : "Claim di luar H+1";
  const todayDate = date(today.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }));
  return todayDate > h1Deadline(sale.bast_date) ? "Overdue" : "Belum Klaim";
}
