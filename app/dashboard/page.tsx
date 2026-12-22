"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import { categoryOf, Sale } from "../../lib/monitoring";
import { createClient } from "../../utils/supabase/client";

type Profile = { id: string; full_name: string; role: string; dealer_code: string | null };
type Promo = { id: string; promo_code: string; title: string; category: string | null; start_date: string | null; end_date: string | null; claim_deadline: string | null; is_published: boolean };
type Claim = Sale & { id: string; status: "Pending" | "Approved" | "Rejected"; submitted_by: string | null };
type ExcelRow = Record<string, unknown>;
const statuses = ["Pending", "Approved", "Rejected"] as const;

function cell(row: ExcelRow, ...keys: string[]) {
  for (const key of keys) { const value = row[key]; if (value != null && String(value).trim() !== "") return String(value).trim(); }
  return "";
}

export default function Dashboard() {
  const router = useRouter();
  const [claims, setClaims] = useState<Claim[]>([]);
  const [promos, setPromos] = useState<Promo[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [filter, setFilter] = useState("Semua");
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("Memuat data...");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const canManage = profile?.role === "Admin" || profile?.role === "Super Admin";

  async function load() {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { router.replace("/login"); return; }
    const [profileRes, claimsRes, promosRes] = await Promise.all([
      supabase.from("profiles").select("id,full_name,role,dealer_code").eq("id", auth.user.id).maybeSingle(),
      supabase.from("sales").select("id,chassis,dealer_code,promo_code,bast_date,claim_date,claim_result,promo_deadline,status,submitted_by").order("bast_date", { ascending: false }),
      supabase.from("promos").select("id,promo_code,title,category,start_date,end_date,claim_deadline,is_published").order("start_date", { ascending: false }),
    ]);
    if (profileRes.error) throw new Error(profileRes.error.message);
    if (claimsRes.error) throw new Error(claimsRes.error.message);
    if (promosRes.error) throw new Error(promosRes.error.message);
    setProfile(profileRes.data);
    setClaims((claimsRes.data ?? []) as Claim[]);
    setPromos((promosRes.data ?? []) as Promo[]);
    setNote(`${claimsRes.data?.length ?? 0} pengajuan klaim dimuat.`);
  }

  useEffect(() => {
    let active = true;
    load().catch((error: unknown) => { if (active) setNote(error instanceof Error ? error.message : "Gagal memuat data."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [router]);

  const rows = useMemo(() => claims.map((claim) => ({ ...claim, category: categoryOf(claim) })), [claims]);
  const filtered = rows.filter((row) => (filter === "Semua" || row.status === filter || row.category === filter) && [row.chassis, row.dealer_code, row.promo_code].join(" ").toLowerCase().includes(query.toLowerCase()));
  const approved = claims.filter((claim) => claim.status === "Approved").length;
  const rejected = claims.filter((claim) => claim.status === "Rejected").length;
  const pending = claims.filter((claim) => claim.status === "Pending").length;
  const overdue = rows.filter((claim) => claim.category === "Overdue").length;

  async function submitClaim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    if (!profile?.dealer_code) { setNote("Kode dealer belum diatur pada profil Anda. Hubungi pengelola."); return; }
    const form = new FormData(formElement);
    const promo = promos.find((item) => item.promo_code === String(form.get("promo_code")));
    if (!promo?.claim_deadline) { setNote("Promo belum memiliki batas klaim."); return; }
    setBusy(true);
    const supabase = createClient();
    const { error } = await supabase.from("sales").insert({ chassis: String(form.get("chassis")).trim(), dealer_code: profile.dealer_code, promo_code: promo.promo_code, bast_date: String(form.get("bast_date")), claim_date: String(form.get("claim_date")), promo_deadline: promo.claim_deadline, status: "Pending", claim_result: "Pending", submitted_by: profile.id });
    setBusy(false);
    if (error) { setNote(`Klaim gagal dikirim: ${error.message}`); return; }
    formElement.reset();
    await load();
    setNote("Pengajuan klaim berhasil dikirim untuk diperiksa.");
  }

  async function savePromo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const formElement = event.currentTarget; setBusy(true);
    const form = new FormData(formElement);
    const { error } = await createClient().from("promos").insert({ promo_code: String(form.get("promo_code")).trim(), title: String(form.get("title")).trim(), category: String(form.get("category")).trim() || null, description: String(form.get("description")).trim() || null, start_date: String(form.get("start_date")) || null, end_date: String(form.get("end_date")) || null, claim_deadline: String(form.get("claim_deadline")) || null, is_published: form.get("is_published") === "on" });
    setBusy(false);
    if (error) { setNote(`Promo gagal disimpan: ${error.message}`); return; }
    formElement.reset(); await load(); setNote("Program promo berhasil dibuat.");
  }

  async function review(claim: Claim, status: "Approved" | "Rejected") {
    if (!profile) return;
    setBusy(true);
    const { error } = await createClient().from("sales").update({ status, claim_result: status, reviewed_by: profile.id, reviewed_at: new Date().toISOString() }).eq("id", claim.id);
    setBusy(false);
    if (error) { setNote(`Keputusan gagal disimpan: ${error.message}`); return; }
    await load(); setNote(`Klaim ${claim.chassis} telah ${status === "Approved" ? "disetujui" : "ditolak"}.`);
  }

  async function togglePromo(promo: Promo) {
    const { error } = await createClient().from("promos").update({ is_published: !promo.is_published }).eq("id", promo.id);
    if (error) { setNote(`Status promo gagal diubah: ${error.message}`); return; }
    await load();
  }

  async function importFile(file: File) {
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      const parsed = (XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]) as ExcelRow[]).map((row) => ({ chassis: cell(row, "chassis", "nomor_rangka"), dealer_code: cell(row, "dealer_code", "kode_dealer"), promo_code: cell(row, "promo_code", "kode_promo"), bast_date: cell(row, "bast_date", "tanggal_bast").slice(0, 10), claim_date: cell(row, "claim_date", "tanggal_klaim").slice(0, 10) || null, claim_result: cell(row, "claim_result", "hasil_klaim") || "Pending", status: cell(row, "status") || "Pending", promo_deadline: cell(row, "promo_deadline", "batas_klaim").slice(0, 10) }));
      if (!parsed.length || parsed.some((row) => !row.chassis || !row.dealer_code || !row.promo_code || !row.bast_date || !row.promo_deadline)) throw new Error("Data kosong atau kolom wajib belum lengkap.");
      setNote("Menyimpan impor...");
      const { error } = await createClient().from("sales").upsert(parsed, { onConflict: "chassis,promo_code" });
      if (error) throw new Error(error.message);
      await load(); setNote(`${parsed.length} baris berhasil diimpor.`);
    } catch (error) { setNote(`Impor gagal: ${error instanceof Error ? error.message : "berkas tidak terbaca."}`); }
  }

  function exportFile() {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(filtered.map(({ category, ...claim }) => ({ ...claim, kategori_monitoring: category }))), "Pengajuan Klaim");
    const dealerRows = Object.values(claims.reduce<Record<string, { dealer: string; total: number; approved: number; pending: number; rejected: number }>>((acc, claim) => { const row = acc[claim.dealer_code] ??= { dealer: claim.dealer_code, total: 0, approved: 0, pending: 0, rejected: 0 }; row.total++; row[claim.status.toLowerCase() as "approved" | "pending" | "rejected"]++; return acc; }, {}));
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(dealerRows), "Rekap Dealer");
    const promoRows = Object.values(claims.reduce<Record<string, { promo: string; total: number; approved: number; pending: number; rejected: number }>>((acc, claim) => { const row = acc[claim.promo_code] ??= { promo: claim.promo_code, total: 0, approved: 0, pending: 0, rejected: 0 }; row.total++; row[claim.status.toLowerCase() as "approved" | "pending" | "rejected"]++; return acc; }, {}));
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(promoRows), "Rekap Promo");
    XLSX.writeFile(workbook, "astra-promo-laporan.xlsx");
  }

  async function logout() { await createClient().auth.signOut(); router.replace("/login"); router.refresh(); }
  const who = profile ? `${profile.full_name || "Pengguna"} · ${profile.role}${profile.dealer_code ? ` · ${profile.dealer_code}` : ""}` : "Memuat profil...";

  return <main className="max-w-7xl mx-auto p-4 sm:p-6">
    <header className="flex flex-wrap justify-between items-center gap-3"><a href="/" className="font-black"><span className="text-red-600">ASTRA</span> PROMO CENTER</a><div className="flex items-center gap-3"><span className="text-sm text-gray-500">{who}</span><button className="btn border" type="button" onClick={logout}>Keluar</button></div></header>
    <h1 className="text-2xl font-black mt-8">Dashboard Program & Klaim</h1><p className="text-sm text-gray-500 mt-1" role="status">{note}</p>
    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mt-5">{[["Total pengajuan", claims.length], ["Disetujui", approved], ["Ditolak", rejected], ["Tertunda", pending], ["Lewat batas", overdue]].map(([label, value]) => <div className="panel p-4" key={label}><p className="text-xs text-gray-500">{label}</p><p className="text-3xl font-black mt-2">{value}</p></div>)}</div>

    {profile?.role === "Dealer" && <form onSubmit={submitClaim} className="panel p-5 mt-6"><h2 className="text-lg font-bold">Ajukan klaim promosi</h2><p className="text-sm text-gray-500 mt-1">Kode dealer: {profile.dealer_code || "belum diatur"}</p><div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-4"><label className="text-sm">Program promo<select required name="promo_code" className="field mt-1">{promos.filter((promo) => promo.is_published).map((promo) => <option key={promo.id} value={promo.promo_code}>{promo.promo_code} — {promo.title}</option>)}</select></label><label className="text-sm">Nomor rangka<input required name="chassis" className="field mt-1" /></label><label className="text-sm">Tanggal BAST<input required name="bast_date" type="date" className="field mt-1" /></label><label className="text-sm">Tanggal pengajuan klaim<input required name="claim_date" type="date" defaultValue={new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" })} className="field mt-1" /></label></div><button disabled={busy || promos.every((promo) => !promo.is_published)} className="btn red mt-4">Kirim pengajuan</button></form>}

    {canManage && <section className="panel p-5 mt-6"><h2 className="text-lg font-bold">Buat program promosi</h2><form onSubmit={savePromo} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-4"><label className="text-sm">Kode promo<input required name="promo_code" className="field mt-1" /></label><label className="text-sm">Nama program<input required name="title" className="field mt-1" /></label><label className="text-sm">Kategori<input name="category" className="field mt-1" /></label><label className="text-sm">Mulai<input name="start_date" type="date" className="field mt-1" /></label><label className="text-sm">Berakhir<input name="end_date" type="date" className="field mt-1" /></label><label className="text-sm">Batas klaim<input name="claim_deadline" type="date" className="field mt-1" /></label><label className="text-sm sm:col-span-2">Deskripsi<input name="description" className="field mt-1" /></label><label className="flex gap-2 items-center text-sm"><input name="is_published" type="checkbox" /> Langsung publikasikan</label><button disabled={busy} className="btn red">Simpan program</button></form></section>}

    <section className="panel mt-6 overflow-hidden"><div className="p-4 flex flex-wrap gap-3 justify-between items-center"><div><h2 className="font-bold">Program promosi</h2><p className="text-xs text-gray-500">{promos.length} program · {promos.filter((promo) => promo.is_published).length} dipublikasikan</p></div>{canManage && <label className="btn border cursor-pointer">Impor Excel/CSV<input className="hidden" type="file" accept=".xlsx,.xls,.csv" onChange={(event) => event.target.files?.[0] && importFile(event.target.files[0])} /></label>}</div><div className="overflow-x-auto"><table><thead><tr>{["Kode", "Program", "Kategori", "Periode", "Batas klaim", "Status"].map((heading) => <th key={heading}>{heading}</th>)}{canManage && <th>Aksi</th>}</tr></thead><tbody>{promos.map((promo) => <tr key={promo.id}><td>{promo.promo_code}</td><td>{promo.title}</td><td>{promo.category || "—"}</td><td>{promo.start_date || "—"} – {promo.end_date || "—"}</td><td>{promo.claim_deadline || "—"}</td><td>{promo.is_published ? "Aktif" : "Draft"}</td>{canManage && <td><button className="text-red-700 font-bold" onClick={() => togglePromo(promo)}>{promo.is_published ? "Jadikan draft" : "Publikasikan"}</button></td>}</tr>)}{promos.length === 0 && <tr><td colSpan={canManage ? 7 : 6}>Belum ada program promosi.</td></tr>}</tbody></table></div></section>

    <div className="flex flex-wrap gap-2 mt-6"><button className="btn red" type="button" onClick={exportFile}>Ekspor laporan Excel</button><div className="ml-auto flex gap-2"><input className="field max-w-52" placeholder="Cari rangka, dealer, promo" value={query} onChange={(event) => setQuery(event.target.value)} /><select className="field max-w-48" value={filter} onChange={(event) => setFilter(event.target.value)}>{["Semua", ...statuses, "Claim H+1", "Belum Klaim", "Overdue", "Claim di luar H+1"].map((option) => <option key={option}>{option}</option>)}</select></div></div>
    <section className="panel mt-3 overflow-hidden"><div className="p-4"><h2 className="font-bold">Pengajuan klaim</h2><p className="text-xs text-gray-500">Rekap realisasi: {approved} disetujui dari {claims.length} pengajuan ({claims.length ? Math.round(approved / claims.length * 100) : 0}%)</p></div><div className="overflow-x-auto"><table><thead><tr>{["Nomor rangka", "Dealer", "Promo", "BAST", "Tanggal klaim", "Batas klaim", "Monitoring", "Status", ...(canManage ? ["Approval"] : [])].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>{!loading && filtered.length === 0 ? <tr><td colSpan={canManage ? 9 : 8}>Belum ada pengajuan klaim.</td></tr> : filtered.map((claim) => <tr key={claim.id}><td>{claim.chassis}</td><td>{claim.dealer_code}</td><td>{claim.promo_code}</td><td>{claim.bast_date}</td><td>{claim.claim_date || "—"}</td><td>{claim.promo_deadline}</td><td>{claim.category}</td><td>{claim.status}</td>{canManage && <td>{claim.status === "Pending" ? <div className="flex gap-2"><button disabled={busy} className="text-green-700 font-bold" onClick={() => review(claim, "Approved")}>Setujui</button><button disabled={busy} className="text-red-700 font-bold" onClick={() => review(claim, "Rejected")}>Tolak</button></div> : "Selesai"}</td>}</tr>)}</tbody></table></div></section>
  </main>;
}
