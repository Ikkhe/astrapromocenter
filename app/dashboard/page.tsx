"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import astraLogo from "../Image/Logo Astra Motor.png";
import { categoryOf, h1Deadline, Sale } from "../../lib/monitoring";
import { createClient } from "../../utils/supabase/client";

type Profile = { full_name: string; role: string; dealer_code: string | null };
type ClaimReminder = { id: string; sale_id: string; dealer_code: string; alert_type: "Belum Klaim" | "Rejected" | "Overdue"; reminder_date: string; created_at: string };
type GuideTopic = "purpose" | "period" | "eligible_units" | "deadline" | "required_documents" | "star_procedure";
type GuideDetails = {
  purpose?: string;
  period?: string;
  eligible_units?: string;
  deadline?: string;
  required_documents?: { scp?: string; direct_gift_ahm?: string; direct_gift_non_ahm?: string };
  star_procedure?: string;
};
type PromoGuide = { id: string; promo_code: string; title: string; is_published: boolean; terms: string | null; supporting_documents: string | null; claim_guidelines: GuideDetails | null };
type ExcelRow = Record<string, unknown>;
type Section = "alert" | "monitoring" | "terms";
type AlertView = "overview" | "history";
const categories = ["Claim H+1", "Belum Klaim", "Rejected", "Overdue", "Claim H+5", "Claim di luar H+5"] as const;
const guideTopics: { id: GuideTopic; title: string }[] = [
  { id: "purpose", title: "Tujuan Program" },
  { id: "period", title: "Periode Program" },
  { id: "eligible_units", title: "Unit yang Memenuhi Syarat Program" },
  { id: "deadline", title: "Batas Pengajuan Klaim" },
  { id: "required_documents", title: "Dokumen untuk Claim SCP & Direct Gift" },
  { id: "star_procedure", title: "Cara Pengajuan Claim via STAR" },
];
const COMMON_CLAIM_DOCUMENTS = [
  "1. Faktur unit yang tertera nominal diskon sesuai juklak",
  "2. BAST unit",
  "3. BAST program sesuai tipe motor dan periode program",
  "4. KTP/KK",
  "5. PO jika penjualan kredit",
  "6. Syarat khusus sesuai ketentuan pada juklak",
].join("\n");
const DEFAULT_CLAIM_GUIDELINES: GuideDetails = {
  purpose: "Meningkatkan Utilisasi dan Efektivitas Program di Area Papua",
  period: "Ditentukan setiap bulannya.",
  eligible_units: "• Tipe dan unit yang mengikuti program sesuai dengan instruksi juklak.\n• Pastikan area program.\n• Pastikan periode masa berlaku program.",
  deadline: "Klaim harus diajukan paling lambat H+1 setelah tanggal BAST.\n\nH+1 dihitung sebagai hari kalender, termasuk Sabtu, Minggu, dan hari libur.",
  required_documents: { scp: COMMON_CLAIM_DOCUMENTS, direct_gift_ahm: COMMON_CLAIM_DOCUMENTS, direct_gift_non_ahm: COMMON_CLAIM_DOCUMENTS },
  star_procedure: "1. Masuk/login sebagai Sales Admin.\n2. Upload semua dokumen yang dibutuhkan pada STAR.\n3. Klik Submit.\n4. Kontrol status klaim.",
};

function numberDocuments(value: string | undefined) {
  if (!value?.trim()) return value ?? "";
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line, index) => {
    const item = line.replace(/^[-•]\s*/, "");
    return /^\d+[.)]\s/.test(item) ? item : `${index + 1}. ${item}`;
  }).join("\n");
}

function withDefaultGuidelines(value: GuideDetails | null): GuideDetails {
  const documents = { ...DEFAULT_CLAIM_GUIDELINES.required_documents, ...(value?.required_documents ?? {}) };
  return {
    ...DEFAULT_CLAIM_GUIDELINES,
    ...(value ?? {}),
    required_documents: {
      scp: numberDocuments(documents.scp),
      direct_gift_ahm: numberDocuments(documents.direct_gift_ahm),
      direct_gift_non_ahm: numberDocuments(documents.direct_gift_non_ahm),
    },
  };
}

function cell(row: ExcelRow, ...keys: string[]) {
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const requested = new Set(keys.map(normalize));
  for (const key of keys) {
    const actualKey = Object.keys(row).find((candidate) => requested.has(normalize(candidate)) && normalize(candidate) === normalize(key));
    const value = actualKey ? row[actualKey] : undefined;
    if (value == null || String(value).trim() === "") continue;
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if (typeof value === "number" && /(date|tanggal|billing)/i.test(key)) {
      const parsed = XLSX.SSF.parse_date_code(value);
      if (parsed) return `${parsed.y}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
    }
    const text = String(value).trim();
    if (/(date|tanggal|billing)/i.test(key)) {
      const dmy = text.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
      if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    }
    return text;
  }
  return "";
}

export default function Dashboard() {
  const router = useRouter();
  const [rows, setRows] = useState<Sale[]>([]);
  const [guides, setGuides] = useState<PromoGuide[]>([]);
  const [claimReminders, setClaimReminders] = useState<ClaimReminder[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [filter, setFilter] = useState("Semua");
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("Memuat data...");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [savingGuide, setSavingGuide] = useState<string | null>(null);
  const [section, setSection] = useState<Section>("alert");
  const [guideTopic, setGuideTopic] = useState<GuideTopic>("purpose");
  const [alertView, setAlertView] = useState<AlertView>("overview");
  const [selectedDealer, setSelectedDealer] = useState("all");
  const [selectedMonth, setSelectedMonth] = useState("all");
  const [selectedYear, setSelectedYear] = useState("all");
  const canImport = profile?.role === "Admin" || profile?.role === "Super Admin";

  async function load() {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { router.replace("/login"); return; }
    const [profileRes, salesRes, promosRes, remindersRes] = await Promise.all([
      supabase.from("profiles").select("full_name,role,dealer_code").eq("id", auth.user.id).maybeSingle(),
      supabase.from("sales").select("id,chassis,dealer_code,dealer_name,billing_date,customer_name,motorcycle_type,engine_no,promo_code,program_info,bast_date,claim_date,claim_result").order("bast_date", { ascending: false }),
      supabase.from("promos").select("id,promo_code,title,is_published,terms,supporting_documents,claim_guidelines").order("promo_code"),
      supabase.from("claim_reminders").select("id,sale_id,dealer_code,alert_type,reminder_date,created_at").order("created_at", { ascending: false }),
    ]);
    if (profileRes.error) throw new Error(profileRes.error.message);
    if (salesRes.error) throw new Error(salesRes.error.message);
    if (promosRes.error) throw new Error(promosRes.error.message);
    if (remindersRes.error) throw new Error(remindersRes.error.message);
    setProfile(profileRes.data);
    setRows((salesRes.data ?? []) as Sale[]);
    setGuides(((promosRes.data ?? []) as PromoGuide[]).map((guide) => ({ ...guide, claim_guidelines: withDefaultGuidelines(guide.claim_guidelines) })));
    setClaimReminders((remindersRes.data ?? []) as ClaimReminder[]);
    setNote(`${salesRes.data?.length ?? 0} unit penjualan dimuat.`);
  }

  useEffect(() => {
    let active = true;
    load().catch((error: unknown) => { if (active) setNote(error instanceof Error ? error.message : "Gagal memuat data."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [router]);

  const data = useMemo(() => rows.map((row) => ({ ...row, category: categoryOf(row) })), [rows]);
  const filtered = data.filter((row) => (filter === "Semua" || row.category === filter) && [row.chassis, row.engine_no, row.dealer_name, row.dealer_code, row.customer_name, row.motorcycle_type, row.program_info, row.promo_code].join(" ").toLowerCase().includes(query.toLowerCase()));
  const count = (category: string) => data.filter((row) => row.category === category).length;
  const history = Object.values(data.reduce<Record<string, { dealer_name: string; total_sales: number; claim_h1: number; no_claim: number; rejected: number; overdue: number; claim_h5: number }>>((acc, row) => {
    const key = row.dealer_code;
    const item = acc[key] ??= { dealer_name: row.dealer_name || row.dealer_code, total_sales: 0, claim_h1: 0, no_claim: 0, rejected: 0, overdue: 0, claim_h5: 0 };
    item.total_sales++;
    if (row.category === "Claim H+1") item.claim_h1++;
    if (row.category === "Belum Klaim") item.no_claim++;
    if (row.category === "Rejected") item.rejected++;
    if (row.category === "Overdue") item.overdue++;
    if (row.category === "Claim H+5") item.claim_h5++;
    return acc;
  }, {})).sort((a, b) => a.dealer_name.localeCompare(b.dealer_name));
  const rejectedTop = data.filter((row) => row.category === "Rejected").sort((a, b) => (b.claim_date || b.bast_date).localeCompare(a.claim_date || a.bast_date)).slice(0, 5);
  const programLabel = (row: Sale) => row.program_info || guides.find((guide) => guide.promo_code === row.promo_code)?.title || row.promo_code;
  const dealerOptions = Array.from(new Map(data.map((row) => [row.dealer_code, row.dealer_name || row.dealer_code])).entries()).sort((a, b) => a[1].localeCompare(b[1]));
  const yearOptions = Array.from(new Set(data.map((row) => row.bast_date.slice(0, 4)).filter(Boolean))).sort((a, b) => b.localeCompare(a));
  const alertRows = data.filter((row) => (selectedDealer === "all" || row.dealer_code === selectedDealer) && (selectedMonth === "all" || row.bast_date.slice(5, 7) === selectedMonth) && (selectedYear === "all" || row.bast_date.slice(0, 4) === selectedYear));
  const alertReminders = alertRows.filter((row) => row.category === "Belum Klaim" || row.category === "Rejected" || row.category === "Overdue");
  const publishedReminders = claimReminders.filter((reminder) => data.some((row) => row.id === reminder.sale_id && row.category === reminder.alert_type));

  function changeGuide(id: string, field: Exclude<GuideTopic, "required_documents">, value: string) {
    setGuides((current) => current.map((guide) => guide.id === id ? { ...guide, claim_guidelines: { ...(guide.claim_guidelines ?? {}), [field]: value } } : guide));
  }

  function changeGuideDocument(id: string, field: "scp" | "direct_gift_ahm" | "direct_gift_non_ahm", value: string) {
    setGuides((current) => current.map((guide) => guide.id === id ? { ...guide, claim_guidelines: { ...(guide.claim_guidelines ?? {}), required_documents: { ...(guide.claim_guidelines?.required_documents ?? {}), [field]: value } } } : guide));
  }

  async function saveGuide(guide: PromoGuide) {
    setSavingGuide(guide.id);
    const { error } = await createClient().from("promos").update({ claim_guidelines: guide.claim_guidelines ?? {} }).eq("id", guide.id);
    setSavingGuide(null);
    if (error) { setNote(`Syarat promo ${guide.promo_code} gagal disimpan: ${error.message}`); return; }
    setNote(`Syarat dan ketentuan ${guide.promo_code} tersimpan untuk seluruh pengguna.`);
  }

  async function sendAutoAlert() {
    const targets = alertReminders.filter((row) => row.id);
    if (!targets.length) { setNote("Tidak ada unit Belum Klaim, Rejected, atau Overdue pada filter ini."); return; }
    setBusy(true);
    const reminderDate = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
    const payload = targets.map((row) => ({ sale_id: row.id!, dealer_code: row.dealer_code, alert_type: row.category as ClaimReminder["alert_type"], reminder_date: reminderDate }));
    const { error } = await createClient().from("claim_reminders").upsert(payload, { onConflict: "sale_id,alert_type,reminder_date" });
    setBusy(false);
    if (error) { setNote(`Alert gagal dibuat: ${error.message}`); return; }
    await load();
    setNote(`${payload.length} pengingat ditampilkan pada dashboard dealer yang terkait. Pengingat ini adalah notifikasi dalam aplikasi.`);
  }

  async function importFile(file: File) {
    setBusy(true);
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      const parsed = (XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]) as ExcelRow[]).map((row) => {
        const engineNo = cell(row, "engine_no", "no_mesin", "nomor_mesin");
        const chassis = cell(row, "chassis", "nomor_rangka", "no_rangka") || engineNo;
        const programInfo = cell(row, "program_info", "info_program", "nama_program");
        const promoCode = cell(row, "promo_code", "kode_promo") || (programInfo && programInfo !== "-" ? programInfo : "");
        return {
          chassis,
          engine_no: engineNo || null,
          dealer_code: cell(row, "dealer_code", "kode_dealer"),
          dealer_name: cell(row, "dealer_name", "nama_dealer") || null,
          billing_date: cell(row, "billing_date", "tanggal_billing") || null,
          customer_name: cell(row, "customer_name", "nama_customer", "nama_konsumen") || null,
          motorcycle_type: cell(row, "motorcycle_type", "tipe_motor", "tipe_mobil") || null,
          promo_code: promoCode,
          program_info: programInfo && programInfo !== "-" ? programInfo : null,
          bast_date: cell(row, "bast_date", "tanggal_bast", "tgl_bstk"),
          claim_date: cell(row, "claim_date", "tanggal_klaim") || null,
          claim_result: cell(row, "claim_result", "hasil_klaim") || null,
        };
      });
      const validRows = parsed.filter((row) => row.chassis && row.engine_no && row.dealer_code && row.dealer_name && row.billing_date && row.customer_name && row.motorcycle_type && row.promo_code && row.bast_date);
      if (!validRows.length) throw new Error("Tidak ada baris lengkap. Pastikan SSU memiliki Nama Dealer, Kode Dealer, Tanggal Billing, Nama Customer, Tipe Motor, No Mesin, Info Program/Kode Promo, dan Tgl BSTK.");
      const validPromoCodes = new Set(guides.map((guide) => guide.promo_code));
      const missingPromoCodes = [...new Set(validRows.map((row) => row.promo_code).filter((code) => !validPromoCodes.has(code)))];
      const supabase = createClient();
      if (missingPromoCodes.length) {
        setNote(`Menyiapkan ${missingPromoCodes.length} promo draft dari Info Program...`);
        const { error } = await supabase.from("promos").upsert(missingPromoCodes.map((code) => ({ promo_code: code, title: code, is_published: false })), { onConflict: "promo_code", ignoreDuplicates: true });
        if (error) throw new Error(`Promo draft gagal dibuat: ${error.message}`);
      }
      setNote(`Mengimpor ${validRows.length} unit penjualan SSU...`);
      for (let start = 0; start < validRows.length; start += 500) {
        const batch = validRows.slice(start, start + 500);
        const { error } = await supabase.from("sales").upsert(batch, { onConflict: "chassis,promo_code" });
        if (error) throw new Error(`Impor berhenti setelah ${start} baris: ${error.message}`);
      }
      const skipped = parsed.length - validRows.length;
      await load(); setNote(`${validRows.length} unit berhasil diimpor${missingPromoCodes.length ? `; ${missingPromoCodes.length} promo baru dibuat sebagai draft` : ""}${skipped ? `; ${skipped} baris kosong/tidak lengkap dilewati` : ""}. Tanggal dan hasil klaim tetap kosong sampai data klaim diperbarui.`);
    } catch (error) { setNote(`Impor gagal: ${error instanceof Error ? error.message : "berkas tidak terbaca."}`); }
    finally { setBusy(false); }
  }

  function exportFile() {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(filtered.map(({ category, ...row }) => ({ ...row, kategori_monitoring: category }))), "Alert Claim");
    const dealerTotals = Object.values(data.reduce<Record<string, { dealer: string; dealer_code: string; total_penjualan: number; claim_h1: number; belum_claim: number; rejected: number; overdue: number; claim_h5: number }>>((acc, row) => {
      const total = acc[row.dealer_code] ??= { dealer: row.dealer_name || row.dealer_code, dealer_code: row.dealer_code, total_penjualan: 0, claim_h1: 0, belum_claim: 0, rejected: 0, overdue: 0, claim_h5: 0 };
      total.total_penjualan++;
      if (row.category === "Claim H+1") total.claim_h1++;
      if (row.category === "Belum Klaim") total.belum_claim++;
      if (row.category === "Rejected") total.rejected++;
      if (row.category === "Overdue") total.overdue++;
      if (row.category === "Claim H+5") total.claim_h5++;
      return acc;
    }, {}));
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(dealerTotals), "Rekap Dealer");
    XLSX.writeFile(workbook, "astra-promo-alert-claim.xlsx");
  }

  async function logout() { await createClient().auth.signOut(); router.replace("/login"); router.refresh(); }
  const who = profile ? `${profile.full_name || "Pengguna"}${profile.dealer_code ? ` · ${profile.dealer_code}` : ""}` : "Memuat profil...";

  const menu = [
    { id: "terms" as const, title: "Syarat Ketentuan Klaim" },
    { id: "monitoring" as const, title: "Monitoring Rate Claim" },
    { id: "alert" as const, title: "Alert Claim" },
  ];

  return <div className="min-h-screen md:flex">
    <aside className="bg-gradient-to-br from-[#a90f19] via-[#c81722] to-[#650b16] text-white md:min-h-screen md:w-72 md:shrink-0 shadow-xl">
      <a href="/" className="group block border-b border-white/15 p-5 md:p-6">
        <div className="flex h-24 w-full items-center justify-center rounded-2xl bg-white px-5 shadow-lg ring-1 ring-white/40">
          <Image src={astraLogo} alt="Logo Astra Motor" className="h-20 w-auto max-w-[230px] object-contain" priority />
        </div>
        <div className="mt-4"><p className="text-[10px] font-bold uppercase tracking-[0.3em] text-red-100">Astra</p><h1 className="mt-0.5 text-2xl font-black leading-tight tracking-tight">Promo Claim</h1><p className="mt-2 text-xs font-medium tracking-wide text-red-100/90">Monitoring Claim Program</p></div>
      </a>
      <nav aria-label="Menu dashboard" className="flex gap-2 overflow-x-auto p-3 md:block md:space-y-2 md:p-4">{menu.map((item) => <button key={item.id} type="button" onClick={() => setSection(item.id)} aria-current={section === item.id ? "page" : undefined} className={`flex min-w-52 items-center justify-between gap-3 rounded-xl px-4 py-3 text-left transition md:w-full ${section === item.id ? "bg-white text-red-800 shadow-lg" : "text-white hover:bg-white/10"}`}><span className="text-sm font-semibold tracking-wide">{item.title}</span><span aria-hidden="true" className={`text-lg leading-none ${section === item.id ? "text-red-700" : "text-red-100/75"}`}>›</span></button>)}</nav>
    </aside>

    <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap justify-between items-center gap-3 border-b border-gray-200 pb-4"><div><p className="text-sm text-gray-500">Astra Promo Center</p><p className="font-semibold">{who}</p></div><button className="btn border bg-white" type="button" onClick={logout}>Keluar</button></header>
      <p className="text-sm text-gray-500 mt-4" role="status">{note}</p>

      {section === "alert" && <>
        <div className="mt-5"><h1 className="text-2xl font-black">Alert Claim</h1><p className="text-sm text-gray-500 mt-1">Ringkasan status unit dan riwayat klaim dealer.</p></div>
        <div className="mt-4 flex gap-2 border-b"><button type="button" onClick={() => setAlertView("overview")} className={`border-b-2 px-3 py-2 text-sm font-semibold ${alertView === "overview" ? "border-red-700 text-red-700" : "border-transparent text-gray-500"}`}>Ringkasan Alert</button><button type="button" onClick={() => setAlertView("history")} className={`border-b-2 px-3 py-2 text-sm font-semibold ${alertView === "history" ? "border-red-700 text-red-700" : "border-transparent text-gray-500"}`}>Claim History</button></div>
        {alertView === "overview" ? <>
          <div className="panel mt-5 p-4"><div className="flex flex-wrap items-end gap-3"><label className="text-xs font-semibold text-gray-600">Nama Dealer<select className="field mt-1 min-w-48" value={selectedDealer} onChange={(event) => setSelectedDealer(event.target.value)}><option value="all">Semua dealer</option>{dealerOptions.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label><label className="text-xs font-semibold text-gray-600">Bulan<select className="field mt-1 min-w-36" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)}><option value="all">Semua bulan</option>{["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"].map((month, index) => <option key={month} value={String(index + 1).padStart(2, "0")}>{month}</option>)}</select></label><label className="text-xs font-semibold text-gray-600">Tahun<select className="field mt-1 min-w-28" value={selectedYear} onChange={(event) => setSelectedYear(event.target.value)}><option value="all">Semua tahun</option>{yearOptions.map((year) => <option key={year}>{year}</option>)}</select></label>{canImport && <button type="button" disabled={busy || alertReminders.length === 0} onClick={sendAutoAlert} className="btn red disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Memproses..." : "Alert Claim Auto"}</button>}</div><p className="mt-3 text-xs text-gray-500">Filter berdasarkan tanggal BAST. Tombol Alert Claim Auto membuat pengingat dalam aplikasi untuk unit Belum Klaim, Rejected, dan Overdue pada hasil filter.</p></div>
          <div className="grid grid-cols-2 xl:grid-cols-5 gap-3 mt-5">{[["Total unit penjualan", alertRows.length], ["Claim H+1", alertRows.filter((row) => row.category === "Claim H+1").length], ["Belum klaim", alertRows.filter((row) => row.category === "Belum Klaim").length], ["Rejected", alertRows.filter((row) => row.category === "Rejected").length], ["Melewati deadline", alertRows.filter((row) => row.category === "Overdue").length]].map(([label, value]) => <div className="panel p-4" key={label}><p className="text-xs text-gray-500">{label}</p><p className="text-3xl font-black mt-2">{value}</p></div>)}</div>
          {profile?.role === "Dealer" && <section className={`panel p-5 mt-6 ${alertReminders.some((row) => row.category === "Overdue") ? "border-red-300 bg-red-50" : "border-amber-300 bg-amber-50"}`}><h2 className="font-bold">Pengingat klaim dealer</h2>{alertReminders.length ? <><p className="text-sm mt-1">Ada {alertReminders.length} unit Belum Klaim, Rejected, atau Overdue yang perlu ditindaklanjuti.</p><div className="mt-3 grid gap-2">{alertReminders.slice(0, 12).map((row) => <div key={`${row.chassis}-${row.promo_code}`} className="rounded-lg border bg-white p-3 text-sm"><b>{row.engine_no || row.chassis}</b> · {row.promo_code} · <span className="font-semibold">{row.category}</span>{row.category === "Overdue" && <span className="text-gray-500"> · batas H+1 {h1Deadline(row.bast_date).toISOString().slice(0, 10)}</span>}</div>)}</div></> : <p className="text-sm mt-1">Tidak ada unit yang perlu diingatkan saat ini.</p>}{publishedReminders.length > 0 && <p className="mt-3 text-xs text-gray-500">Terdapat {publishedReminders.length} alert yang telah diterbitkan Admin/Super Admin pada dashboard.</p>}</section>}
        </> : <div className="mt-5 grid gap-5">
          <section className="panel overflow-hidden"><div className="p-4"><h2 className="font-bold">Rekap Claim History per Dealer</h2></div><div className="overflow-x-auto"><table><thead><tr>{["Nama Dealer", "Total Penjualan", "Claim H+1", "Belum Claim", "Rejected", "Overdue", "Claim H+5"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>{history.map((item) => <tr key={item.dealer_name}><td>{item.dealer_name}</td><td>{item.total_sales}</td><td>{item.claim_h1}</td><td>{item.no_claim}</td><td>{item.rejected}</td><td>{item.overdue}</td><td>{item.claim_h5}</td></tr>)}{history.length === 0 && <tr><td colSpan={7}>Belum ada riwayat penjualan.</td></tr>}</tbody></table></div></section>
          <section className="panel p-5"><h2 className="font-bold">Grafik distribusi klaim</h2><p className="text-xs text-gray-500 mt-1">Jumlah unit per kategori monitoring.</p><div className="mt-4 grid gap-3">{(["Claim H+1", "Belum Klaim", "Rejected", "Overdue", "Claim H+5"] as const).map((category) => { const value = count(category); const max = Math.max(1, ...(["Claim H+1", "Belum Klaim", "Rejected", "Overdue", "Claim H+5"] as const).map(count)); return <div key={category} className="grid grid-cols-[110px_1fr_36px] items-center gap-3 text-xs sm:grid-cols-[140px_1fr_40px]"><span>{category}</span><div className="h-3 overflow-hidden rounded-full bg-gray-100"><div className={`h-full rounded-full ${category === "Rejected" || category === "Overdue" ? "bg-red-700" : "bg-rose-400"}`} style={{ width: `${(value / max) * 100}%` }} /></div><b className="text-right">{value}</b></div>; })}</div></section>
          <section className="panel overflow-hidden"><div className="p-4"><h2 className="font-bold">Top 5 Klaim Rejected Terbaru</h2></div><div className="overflow-x-auto"><table><thead><tr>{["Nama Dealer", "Nama Customer", "No Mesin", "Info Program", "Tanggal Klaim", "Hasil Klaim"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>{rejectedTop.map((row) => <tr key={`${row.dealer_code}-${row.engine_no || row.chassis}-${row.promo_code}`}><td>{row.dealer_name || row.dealer_code}</td><td>{row.customer_name || "—"}</td><td>{row.engine_no || row.chassis}</td><td>{programLabel(row)}</td><td>{row.claim_date || "—"}</td><td>{row.claim_result || "Rejected"}</td></tr>)}{rejectedTop.length === 0 && <tr><td colSpan={6}>Belum ada klaim rejected.</td></tr>}</tbody></table></div></section>
        </div>}
      </>}

      {section === "terms" && <section className="mt-5">
        <div className="mb-4"><h1 className="text-2xl font-black">Syarat Ketentuan Klaim</h1><p className="text-sm text-gray-500 mt-1">Pilih topik untuk melihat ketentuan setiap program. Isi awal bersumber dari materi SK yang diberikan dan dapat disesuaikan Admin/Super Admin per promo. Daftar dokumen SCP dan Direct Gift mengikuti daftar umum yang disampaikan.</p></div>
        <div className="mb-5 flex gap-2 overflow-x-auto pb-2">{guideTopics.map((topic) => <button key={topic.id} type="button" onClick={() => setGuideTopic(topic.id)} className={`shrink-0 rounded-lg border px-3 py-2 text-xs font-semibold transition ${guideTopic === topic.id ? "border-red-700 bg-red-700 text-white" : "border-gray-200 bg-white text-gray-700 hover:border-red-300"}`}>{topic.title}</button>)}</div>
        <div className="grid gap-3">{guides.map((guide) => {
          const topicValue = guideTopic === "required_documents" ? "" : ((guide.claim_guidelines?.[guideTopic] as string | undefined) ?? "");
          const documents = guide.claim_guidelines?.required_documents ?? {};
          const docFields = [{ id: "scp" as const, title: "Dokumen Claim SCP" }, { id: "direct_gift_ahm" as const, title: "Dokumen Direct Gift — Program AHM" }, { id: "direct_gift_non_ahm" as const, title: "Dokumen Direct Gift — Program Non AHM" }];
          return <article key={guide.id} className="panel p-5">
            <p className="text-xs font-bold text-red-700">{guide.promo_code}{!guide.is_published && canImport ? " · Draft" : ""}</p><h2 className="font-bold mt-1">{guide.title}</h2><h3 className="mt-4 text-sm font-bold">{guideTopics.find((topic) => topic.id === guideTopic)?.title}</h3>
            {guideTopic === "required_documents" ? <div className="mt-3 grid gap-3 md:grid-cols-3">{docFields.map((field) => <label key={field.id} className="text-sm font-semibold">{field.title}{canImport ? <textarea className="field mt-1 min-h-32 text-sm" placeholder="Isi daftar dokumen sesuai SK Program" value={documents[field.id] ?? ""} onChange={(event) => changeGuideDocument(guide.id, field.id, event.target.value)} /> : <p className="mt-1 min-h-20 whitespace-pre-wrap rounded-lg bg-gray-50 p-3 text-xs font-normal leading-relaxed text-gray-700">{documents[field.id] || "Ketentuan belum diisi Admin."}</p>}</label>)}</div> : canImport ? <textarea className="field mt-2 min-h-32 text-sm" placeholder={`Isi ${guideTopics.find((topic) => topic.id === guideTopic)?.title.toLowerCase()} sesuai SK Program`} value={topicValue} onChange={(event) => changeGuide(guide.id, guideTopic, event.target.value)} /> : <p className="mt-2 min-h-16 whitespace-pre-wrap rounded-lg bg-gray-50 p-3 text-sm text-gray-700">{topicValue || "Ketentuan belum diisi Admin berdasarkan SK Program."}</p>}
            {canImport && <button type="button" className="btn red mt-3" disabled={savingGuide === guide.id} onClick={() => saveGuide(guide)}>{savingGuide === guide.id ? "Menyimpan..." : "Simpan ketentuan"}</button>}
            {(guide.terms || guide.supporting_documents) && <details className="mt-4 border-t pt-3"><summary className="cursor-pointer text-xs font-semibold text-gray-500">Catatan panduan sebelumnya</summary>{guide.terms && <p className="mt-2 whitespace-pre-wrap text-sm text-gray-600">{guide.terms}</p>}{guide.supporting_documents && <p className="mt-2 break-all text-sm text-red-700">{guide.supporting_documents}</p>}</details>}
          </article>;
        })}{guides.length === 0 && <article className="panel p-5"><p className="text-xs font-bold text-red-700">PANDUAN UMUM AREA PAPUA</p><h2 className="mt-1 font-bold">Ketentuan Program Promosi</h2><h3 className="mt-4 text-sm font-bold">{guideTopics.find((topic) => topic.id === guideTopic)?.title}</h3>{guideTopic === "required_documents" ? <div className="mt-3 grid gap-3 md:grid-cols-3">{[{ title: "Dokumen Claim SCP", value: COMMON_CLAIM_DOCUMENTS }, { title: "Dokumen Direct Gift — Program AHM", value: COMMON_CLAIM_DOCUMENTS }, { title: "Dokumen Direct Gift — Program Non AHM", value: COMMON_CLAIM_DOCUMENTS }].map((item) => <div key={item.title} className="rounded-lg bg-gray-50 p-3"><h4 className="text-sm font-semibold">{item.title}</h4><p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-gray-700">{item.value}</p></div>)}</div> : <p className="mt-2 whitespace-pre-wrap rounded-lg bg-gray-50 p-3 text-sm text-gray-700">{DEFAULT_CLAIM_GUIDELINES[guideTopic] as string}</p>}<p className="mt-4 text-xs text-gray-500">Untuk mengelola panduan khusus per program, tambahkan promo terlebih dahulu pada tabel promos di Supabase.</p></article>}</div>
      </section>}

      {section === "monitoring" && <section className="panel mt-5 overflow-hidden"><div className="p-4 flex flex-wrap gap-3 justify-between items-center"><div><h1 className="text-xl font-black">Monitoring Rate Claim</h1><p className="text-xs text-gray-500 mt-1">H+1/H+5 dihitung berdasarkan hari kalender dari Tanggal BAST/Tgl BSTK. Jika Kode Promo kosong, Info Program digunakan sebagai kode dan promo draft dibuat otomatis.</p></div><div className="flex gap-2">{canImport && <label className={`btn border cursor-pointer ${busy ? "opacity-50" : ""}`}>Impor Excel/CSV<input disabled={busy} className="hidden" type="file" accept=".xlsx,.xls,.csv" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFile(file); event.currentTarget.value = ""; }} /></label>}<button className="btn red" type="button" onClick={exportFile}>Ekspor Excel</button></div></div><div className="px-4 pb-3 flex flex-wrap gap-2"><input className="field max-w-64" placeholder="Cari dealer, customer, mesin, program" value={query} onChange={(event) => setQuery(event.target.value)} /><select className="field max-w-48" value={filter} onChange={(event) => setFilter(event.target.value)}>{["Semua", ...categories].map((option) => <option key={option}>{option}</option>)}</select></div><div className="overflow-x-auto"><table><thead><tr>{["Nama Dealer", "Tanggal Billing", "Nama Customer", "Tipe Motor", "No Mesin", "Info Program", "Tanggal BAST", "Tanggal Klaim"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>{!loading && filtered.length === 0 ? <tr><td colSpan={8}>Tidak ada unit sesuai filter.</td></tr> : filtered.map((row) => <tr key={`${row.chassis}-${row.promo_code}`}><td>{row.dealer_name || row.dealer_code}</td><td>{row.billing_date || "—"}</td><td>{row.customer_name || "—"}</td><td>{row.motorcycle_type || "—"}</td><td>{row.engine_no || row.chassis}</td><td>{programLabel(row)}</td><td>{row.bast_date}</td><td>{row.claim_date || "—"}</td></tr>)}</tbody></table></div></section>}
    </main>
  </div>;
}
