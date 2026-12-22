"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import astraLogo from "../Image/Logo Astra Motor.png";
import { categoryOf, h1Deadline, Sale } from "../../lib/monitoring";
import { createClient } from "../../utils/supabase/client";

type Profile = { full_name: string; role: string; dealer_code: string | null };
type PromoGuide = { id: string; promo_code: string; title: string; is_published: boolean; terms: string | null; supporting_documents: string | null };
type ExcelRow = Record<string, unknown>;
type Section = "alert" | "monitoring" | "terms";
const categories = ["Claim H+1", "Belum Klaim", "Rejected", "Overdue", "Claim di luar H+1"] as const;

function cell(row: ExcelRow, ...keys: string[]) {
  for (const key of keys) {
    const value = row[key];
    if (value == null || String(value).trim() === "") continue;
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if (typeof value === "number" && key.toLowerCase().includes("date")) {
      const parsed = XLSX.SSF.parse_date_code(value);
      if (parsed) return `${parsed.y}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
    }
    return String(value).trim();
  }
  return "";
}

export default function Dashboard() {
  const router = useRouter();
  const [rows, setRows] = useState<Sale[]>([]);
  const [guides, setGuides] = useState<PromoGuide[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [filter, setFilter] = useState("Semua");
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("Memuat data...");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [savingGuide, setSavingGuide] = useState<string | null>(null);
  const [section, setSection] = useState<Section>("alert");
  const canImport = profile?.role === "Admin" || profile?.role === "Super Admin";

  async function load() {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { router.replace("/login"); return; }
    const [profileRes, salesRes, promosRes] = await Promise.all([
      supabase.from("profiles").select("full_name,role,dealer_code").eq("id", auth.user.id).maybeSingle(),
      supabase.from("sales").select("id,chassis,dealer_code,promo_code,bast_date,claim_date,claim_result").order("bast_date", { ascending: false }),
      supabase.from("promos").select("id,promo_code,title,is_published,terms,supporting_documents").order("promo_code"),
    ]);
    if (profileRes.error) throw new Error(profileRes.error.message);
    if (salesRes.error) throw new Error(salesRes.error.message);
    if (promosRes.error) throw new Error(promosRes.error.message);
    setProfile(profileRes.data);
    setRows((salesRes.data ?? []) as Sale[]);
    setGuides((promosRes.data ?? []) as PromoGuide[]);
    setNote(`${salesRes.data?.length ?? 0} unit penjualan dimuat.`);
  }

  useEffect(() => {
    let active = true;
    load().catch((error: unknown) => { if (active) setNote(error instanceof Error ? error.message : "Gagal memuat data."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [router]);

  const data = useMemo(() => rows.map((row) => ({ ...row, category: categoryOf(row) })), [rows]);
  const filtered = data.filter((row) => (filter === "Semua" || row.category === filter) && [row.chassis, row.dealer_code, row.promo_code].join(" ").toLowerCase().includes(query.toLowerCase()));
  const count = (category: string) => data.filter((row) => row.category === category).length;
  const reminders = data.filter((row) => row.category === "Belum Klaim" || row.category === "Overdue");

  function changeGuide(id: string, field: "terms" | "supporting_documents", value: string) {
    setGuides((current) => current.map((guide) => guide.id === id ? { ...guide, [field]: value } : guide));
  }

  async function saveGuide(guide: PromoGuide) {
    setSavingGuide(guide.id);
    const { error } = await createClient().from("promos").update({ terms: guide.terms?.trim() || null, supporting_documents: guide.supporting_documents?.trim() || null }).eq("id", guide.id);
    setSavingGuide(null);
    if (error) { setNote(`Syarat promo ${guide.promo_code} gagal disimpan: ${error.message}`); return; }
    setNote(`Syarat dan ketentuan ${guide.promo_code} tersimpan untuk seluruh pengguna.`);
  }

  async function importFile(file: File) {
    setBusy(true);
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      const parsed = (XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]) as ExcelRow[]).map((row) => ({
        chassis: cell(row, "chassis", "nomor_rangka"), dealer_code: cell(row, "dealer_code", "kode_dealer"), promo_code: cell(row, "promo_code", "kode_promo"),
        bast_date: cell(row, "bast_date", "tanggal_bast"), claim_date: cell(row, "claim_date", "tanggal_klaim") || null,
        claim_result: cell(row, "claim_result", "hasil_klaim") || null,
      }));
      if (!parsed.length || parsed.some((row) => !row.chassis || !row.dealer_code || !row.promo_code || !row.bast_date)) throw new Error("Data kosong atau kolom wajib belum lengkap.");
      setNote("Mengimpor data penjualan...");
      const { error } = await createClient().from("sales").upsert(parsed, { onConflict: "chassis,promo_code" });
      if (error) throw new Error(error.message);
      await load(); setNote(`${parsed.length} unit berhasil diimpor.`);
    } catch (error) { setNote(`Impor gagal: ${error instanceof Error ? error.message : "berkas tidak terbaca."}`); }
    finally { setBusy(false); }
  }

  function exportFile() {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(filtered.map(({ category, ...row }) => ({ ...row, kategori_monitoring: category }))), "Alert Claim");
    const dealerTotals = Object.values(data.reduce<Record<string, { dealer_code: string; total_unit: number; claim_h1: number; belum_klaim: number; rejected: number; overdue: number }>>((acc, row) => {
      const total = acc[row.dealer_code] ??= { dealer_code: row.dealer_code, total_unit: 0, claim_h1: 0, belum_klaim: 0, rejected: 0, overdue: 0 };
      total.total_unit++;
      if (row.category === "Claim H+1") total.claim_h1++;
      if (row.category === "Belum Klaim") total.belum_klaim++;
      if (row.category === "Rejected") total.rejected++;
      if (row.category === "Overdue") total.overdue++;
      return acc;
    }, {}));
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(dealerTotals), "Rekap Dealer");
    XLSX.writeFile(workbook, "astra-promo-alert-claim.xlsx");
  }

  async function logout() { await createClient().auth.signOut(); router.replace("/login"); router.refresh(); }
  const who = profile ? `${profile.full_name || "Pengguna"}${profile.dealer_code ? ` · ${profile.dealer_code}` : ""}` : "Memuat profil...";

  const menu = [
    { id: "terms" as const, title: "Syarat Ketentuan Klaim" },
    { id: "monitoring" as const, title: "Monitoring Claim" },
    { id: "alert" as const, title: "Alert Claim" },
  ];

  return <div className="min-h-screen md:flex">
    <aside className="bg-gradient-to-br from-[#a90f19] via-[#c81722] to-[#650b16] text-white md:min-h-screen md:w-72 md:shrink-0 shadow-xl">
      <a href="/" className="group block border-b border-white/15 p-5 md:p-6">
        <div className="flex h-16 w-full items-center justify-center rounded-2xl bg-white px-4 shadow-lg ring-1 ring-white/40">
          <Image src={astraLogo} alt="Logo Astra Motor" className="h-12 w-auto object-contain" priority />
        </div>
        <div className="mt-4"><p className="text-[11px] font-bold uppercase tracking-[0.24em] text-red-100">Astra</p><h1 className="mt-0.5 text-xl font-black tracking-tight">Promo Center</h1><p className="mt-2 text-xs font-medium tracking-wide text-red-100/90">Monitoring Claim Program</p></div>
      </a>
      <nav aria-label="Menu dashboard" className="flex gap-2 overflow-x-auto p-3 md:block md:space-y-2 md:p-4">{menu.map((item, index) => <button key={item.id} type="button" onClick={() => setSection(item.id)} aria-current={section === item.id ? "page" : undefined} className={`flex min-w-56 items-center gap-3 rounded-xl px-4 py-3.5 text-left transition md:w-full ${section === item.id ? "bg-white text-red-800 shadow-lg" : "text-white hover:bg-white/10"}`}><span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-xs font-bold ${section === item.id ? "bg-red-100 text-red-800" : "bg-white/10 text-red-100"}`}>0{index + 1}</span><span className="font-semibold tracking-wide">{item.title}</span></button>)}</nav>
    </aside>

    <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap justify-between items-center gap-3 border-b border-gray-200 pb-4"><div><p className="text-sm text-gray-500">Astra Promo Center</p><p className="font-semibold">{who}</p></div><button className="btn border bg-white" type="button" onClick={logout}>Keluar</button></header>
      <p className="text-sm text-gray-500 mt-4" role="status">{note}</p>

      {section === "alert" && <>
        <div className="mt-5"><h1 className="text-2xl font-black">Alert Claim</h1><p className="text-sm text-gray-500 mt-1">Ringkasan status unit dan tindak lanjut yang perlu diperhatikan.</p></div>
        <div className="grid grid-cols-2 xl:grid-cols-5 gap-3 mt-5">{[["Total unit penjualan", data.length], ["Claim H+1", count("Claim H+1")], ["Belum klaim", count("Belum Klaim")], ["Rejected", count("Rejected")], ["Melewati deadline", count("Overdue")]].map(([label, value]) => <div className="panel p-4" key={label}><p className="text-xs text-gray-500">{label}</p><p className="text-3xl font-black mt-2">{value}</p></div>)}</div>
        {profile?.role === "Dealer" && <section className={`panel p-5 mt-6 ${reminders.some((row) => row.category === "Overdue") ? "border-red-300 bg-red-50" : "border-amber-300 bg-amber-50"}`}><h2 className="font-bold">Pengingat klaim dealer</h2>{reminders.length ? <><p className="text-sm mt-1">Ada {reminders.length} unit yang belum memiliki tanggal klaim. Segera tindak lanjuti melalui proses klaim yang berlaku.</p><div className="flex flex-wrap gap-2 mt-3">{reminders.slice(0, 8).map((row) => <span key={`${row.chassis}-${row.promo_code}`} className="rounded-full bg-white border px-3 py-1 text-xs">{row.chassis} · {row.promo_code} · {row.category}{row.category === "Overdue" ? ` (batas H+1 ${h1Deadline(row.bast_date).toISOString().slice(0, 10)})` : ""}</span>)}{reminders.length > 8 && <span className="text-xs self-center">+{reminders.length - 8} unit lainnya</span>}</div></> : <p className="text-sm mt-1">Tidak ada unit yang perlu diingatkan saat ini.</p>}</section>}
      </>}

      {section === "terms" && <section className="mt-5"><div className="mb-4"><h1 className="text-2xl font-black">Syarat Ketentuan Claim</h1><p className="text-sm text-gray-500 mt-1">Panduan tersimpan di Supabase dan tetap tersedia saat PIC dealer berganti atau masuk dari perangkat lain.</p></div><div className="grid gap-3">{guides.map((guide) => <article key={guide.id} className="panel p-5"><div><p className="text-xs font-bold text-red-700">{guide.promo_code}{!guide.is_published && canImport ? " · Draft" : ""}</p><h2 className="font-bold mt-1">{guide.title}</h2></div>{canImport ? <div className="grid md:grid-cols-2 gap-3 mt-4"><label className="text-sm font-semibold">Syarat dan ketentuan<textarea className="field mt-1 min-h-36" placeholder="Tuliskan dokumen wajib, alur, batas waktu, dan ketentuan klaim..." value={guide.terms ?? ""} onChange={(event) => changeGuide(guide.id, "terms", event.target.value)} /></label><label className="text-sm font-semibold">Tautan atau catatan dokumen pendukung<textarea className="field mt-1 min-h-36" placeholder="Masukkan tautan dokumen atau catatan pendukung" value={guide.supporting_documents ?? ""} onChange={(event) => changeGuide(guide.id, "supporting_documents", event.target.value)} /></label><button type="button" className="btn red justify-self-start" disabled={savingGuide === guide.id} onClick={() => saveGuide(guide)}>{savingGuide === guide.id ? "Menyimpan..." : "Simpan panduan"}</button></div> : <div className="mt-3 grid md:grid-cols-2 gap-4 text-sm"><div><h3 className="font-semibold">Syarat dan ketentuan</h3><p className="mt-1 text-gray-700 whitespace-pre-wrap">{guide.terms || "Panduan belum diisi Admin."}</p></div><div><h3 className="font-semibold">Dokumen pendukung</h3>{guide.supporting_documents && /^https?:\/\//i.test(guide.supporting_documents.trim()) ? <a className="mt-1 inline-block text-red-700 underline break-all" href={guide.supporting_documents.trim()} target="_blank" rel="noreferrer">Buka dokumen pendukung</a> : <p className="mt-1 text-gray-700 whitespace-pre-wrap">{guide.supporting_documents || "Tidak ada dokumen pendukung."}</p>}</div></div>}</article>)}{guides.length === 0 && <div className="panel p-5 text-sm text-gray-500">Belum ada program promo. Admin perlu menambahkan promo beserta ketentuannya di Supabase.</div>}</div></section>}

      {section === "monitoring" && <section className="panel mt-5 overflow-hidden"><div className="p-4 flex flex-wrap gap-3 justify-between items-center"><div><h1 className="text-xl font-black">Monitoring Claim</h1><p className="text-xs text-gray-500 mt-1">H+1 dihitung satu hari kalender setelah BAST, termasuk Sabtu, Minggu, dan hari libur.</p></div><div className="flex gap-2">{canImport && <label className={`btn border cursor-pointer ${busy ? "opacity-50" : ""}`}>Impor Excel/CSV<input disabled={busy} className="hidden" type="file" accept=".xlsx,.xls,.csv" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFile(file); event.currentTarget.value = ""; }} /></label>}<button className="btn red" type="button" onClick={exportFile}>Ekspor Excel</button></div></div><div className="px-4 pb-3 flex flex-wrap gap-2"><input className="field max-w-64" placeholder="Cari rangka, dealer, promo" value={query} onChange={(event) => setQuery(event.target.value)} /><select className="field max-w-48" value={filter} onChange={(event) => setFilter(event.target.value)}>{["Semua", ...categories].map((option) => <option key={option}>{option}</option>)}</select></div><div className="overflow-x-auto"><table><thead><tr>{["Nomor rangka", "Dealer", "Promo", "Tanggal BAST", "Tanggal klaim", "Alert claim", "Batas H+1"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>{!loading && filtered.length === 0 ? <tr><td colSpan={7}>Tidak ada unit sesuai filter.</td></tr> : filtered.map((row) => <tr key={`${row.chassis}-${row.promo_code}`}><td>{row.chassis}</td><td>{row.dealer_code}</td><td>{row.promo_code}</td><td>{row.bast_date}</td><td>{row.claim_date || "—"}</td><td><span className={row.category === "Overdue" || row.category === "Rejected" ? "font-bold text-red-700" : "font-semibold"}>{row.category}</span></td><td>{h1Deadline(row.bast_date).toISOString().slice(0, 10)}</td></tr>)}</tbody></table></div></section>}
    </main>
  </div>;
}
