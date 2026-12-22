"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import { categoryOf, Sale } from "../../lib/monitoring";
import { createClient } from "../../utils/supabase/client";

type Profile = { full_name: string; role: string; dealer_code: string | null };
type ExcelRow = Record<string, unknown>;

const cats = ["Claim H+1", "Belum Klaim", "Rejected", "Overdue", "Claim di luar H+1"] as const;

function cell(row: ExcelRow, ...keys: string[]) {
  for (const key of keys) {
    const value = row[key];
    if (value != null && String(value).trim() !== "") return String(value).trim();
  }
  return "";
}

function optionalCell(row: ExcelRow, ...keys: string[]) {
  const value = cell(row, ...keys);
  return value || null;
}

export default function Dashboard() {
  const router = useRouter();
  const [rows, setRows] = useState<Sale[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [filter, setFilter] = useState("Semua");
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("Memuat data...");
  const [loading, setLoading] = useState(true);

  const canWrite = profile?.role === "Admin" || profile?.role === "Super Admin";

  async function load() {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      router.replace("/login");
      return;
    }
    const [profileRes, salesRes] = await Promise.all([
      supabase.from("profiles").select("full_name,role,dealer_code").eq("id", auth.user.id).maybeSingle(),
      supabase.from("sales").select("chassis,dealer_code,promo_code,bast_date,claim_date,claim_result,promo_deadline").order("bast_date", { ascending: false }),
    ]);
    if (profileRes.error) throw new Error(profileRes.error.message);
    if (salesRes.error) throw new Error(salesRes.error.message);
    setProfile(profileRes.data);
    setRows(salesRes.data ?? []);
    setNote(salesRes.data?.length ? `${salesRes.data.length} transaksi dimuat dari database.` : "Belum ada transaksi di database.");
  }

  useEffect(() => {
    let active = true;
    load()
      .catch((error: unknown) => {
        if (!active) return;
        setNote(error instanceof Error ? error.message : "Gagal memuat data.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [router]);

  const data = useMemo(() => rows.map((row) => ({ ...row, category: categoryOf(row) })), [rows]);
  const filtered = data.filter((row) =>
    (filter === "Semua" || row.category === filter) &&
    [row.chassis, row.dealer_code, row.promo_code].join(" ").toLowerCase().includes(query.toLowerCase())
  );

  function importFile(file: File) {
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const workbook = XLSX.read(event.target?.result, { type: "array" });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const parsed = (XLSX.utils.sheet_to_json(sheet) as ExcelRow[]).map((row) => ({
          chassis: cell(row, "chassis", "nomor_rangka"),
          dealer_code: cell(row, "dealer_code", "kode_dealer"),
          promo_code: cell(row, "promo_code", "kode_promo"),
          bast_date: cell(row, "bast_date", "tanggal_bast").slice(0, 10),
          claim_date: optionalCell(row, "claim_date", "tanggal_klaim")?.slice(0, 10) ?? null,
          claim_result: optionalCell(row, "claim_result", "hasil_klaim"),
          promo_deadline: cell(row, "promo_deadline", "batas_klaim").slice(0, 10),
        }));
        if (parsed.length === 0) throw new Error("Berkas tidak berisi baris.");
        if (parsed.some((row) => !row.chassis || !row.dealer_code || !row.promo_code || !row.bast_date || !row.promo_deadline)) {
          throw new Error("Kolom wajib belum lengkap.");
        }
        setNote("Menyimpan impor...");
        const supabase = createClient();
        const { error } = await supabase.from("sales").upsert(parsed, { onConflict: "chassis,promo_code" });
        if (error) throw new Error(error.message);
        await load();
        setNote(`${parsed.length} baris berhasil disimpan.`);
      } catch (error: unknown) {
        setNote(`Impor gagal: ${error instanceof Error ? error.message : "berkas tidak dapat dibaca."}`);
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function exportFile() {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(filtered), "Monitoring");
    XLSX.writeFile(workbook, "astra-promo-monitoring.xlsx");
  }

  async function logout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  const who = profile ? `${profile.full_name || "Pengguna"} · ${profile.role}${profile.dealer_code ? ` · ${profile.dealer_code}` : ""}` : "Memuat profil...";

  return (
    <main className="max-w-7xl mx-auto p-6">
      <header className="flex justify-between items-center gap-3">
        <b><span className="text-red-600">ASTRA</span> PROMO CENTER</b>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-500">{who}</span>
          <button className="btn border" type="button" onClick={logout}>Keluar</button>
        </div>
      </header>
      <h1 className="text-2xl font-black mt-8">Dashboard Monitoring</h1>
      <p className="text-sm text-gray-500 mt-1" role="status">{note}</p>
      <div className="flex flex-wrap gap-2 mt-5">
        {canWrite && (
          <label className="btn border cursor-pointer">
            Impor Excel/CSV
            <input className="hidden" type="file" accept=".xlsx,.xls,.csv" onChange={(event) => event.target.files?.[0] && importFile(event.target.files[0])} />
          </label>
        )}
        <button className="btn red" type="button" onClick={exportFile}>Ekspor Excel</button>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 mt-5">
        {cats.map((category) => (
          <div className="panel p-4" key={category}>
            <p className="text-xs text-gray-500">{category}</p>
            <p className="text-3xl font-black mt-2">{data.filter((row) => row.category === category).length}</p>
          </div>
        ))}
      </div>
      <div className="panel mt-6 overflow-hidden">
        <div className="p-4 flex flex-wrap gap-2 justify-between">
          <b>Daftar transaksi</b>
          <div className="flex gap-2">
            <input className="field max-w-52" placeholder="Cari transaksi" value={query} onChange={(event) => setQuery(event.target.value)} />
            <select className="field max-w-48" value={filter} onChange={(event) => setFilter(event.target.value)}>
              {["Semua", ...cats, "Perlu Verifikasi"].map((option) => <option key={option}>{option}</option>)}
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table>
            <thead>
              <tr>{["Nomor Rangka", "Dealer", "Promo", "BAST", "Klaim", "Batas Klaim", "Kategori"].map((heading) => <th key={heading}>{heading}</th>)}</tr>
            </thead>
            <tbody>
              {!loading && filtered.length === 0 ? (
                <tr><td colSpan={7}>Belum ada transaksi.</td></tr>
              ) : filtered.map((row) => (
                <tr key={row.chassis + row.promo_code}>
                  <td>{row.chassis}</td>
                  <td>{row.dealer_code}</td>
                  <td>{row.promo_code}</td>
                  <td>{row.bast_date}</td>
                  <td>{row.claim_date ?? "—"}</td>
                  <td>{row.promo_deadline}</td>
                  <td>{row.category}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
