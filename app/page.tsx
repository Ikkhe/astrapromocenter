import Link from "next/link";
import Image from "next/image";
import astraLogo from "./Image/Logo Astra Motor.png";
import { createClient } from "../utils/supabase/server";

type Promo = {
  id: string;
  promo_code: string;
  title: string;
  description: string | null;
  discount_nominal: number | string | null;
  area: string | null;
  start_date: string | null;
  end_date: string | null;
  claim_deadline: string | null;
  terms: string | null;
  supporting_documents: string | null;
  banner_url: string | null;
};

function formatNominal(value: number | string | null) {
  if (value == null || value === "") return null;
  const amount = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(amount)) return null;
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(amount);
}

function formatDate(value: string | null) {
  if (!value) return null;
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(`${value}T00:00:00+07:00`));
}

function period(promo: Promo) {
  const start = formatDate(promo.start_date);
  const end = formatDate(promo.end_date);
  if (start && end) return `${start} – ${end}`;
  return start ?? end;
}

export default async function Home() {
  let promos: Promo[] = [];
  let errorMessage = "";
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("promos")
      .select("id,promo_code,title,description,discount_nominal,area,start_date,end_date,claim_deadline,terms,supporting_documents,banner_url")
      .eq("is_published", true)
      .order("start_date", { ascending: false });
    if (error) errorMessage = error.message;
    else promos = data ?? [];
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : "Gagal memuat promo.";
  }

  return (
    <main>
      <header className="bg-white border-b">
        <div className="max-w-6xl mx-auto px-5 py-3 flex items-center justify-between gap-4">
          <div className="flex min-h-14 items-center gap-4">
            <Image src={astraLogo} alt="Logo Astra Motor" className="h-14 w-auto max-w-[190px] object-contain" priority />
            <b className="border-l border-gray-200 pl-4 text-sm sm:text-base"><span className="text-red-600">ASTRA</span> PROMO CENTER</b>
          </div>
          <Link className="btn red" href="/login">Login</Link>
        </div>
      </header>
      <section className="relative isolate overflow-hidden bg-[#20242a] text-white">
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.18]" viewBox="0 0 960 260" preserveAspectRatio="xMidYMid slice">
          <defs>
            <pattern id="papua-weave" width="96" height="72" patternUnits="userSpaceOnUse">
              <path d="M0 36 24 12 48 36 72 12 96 36M0 60 24 36 48 60 72 36 96 60M24 12v24m48-24v24M24 36v24m48-24v24" fill="none" stroke="#d7a45c" strokeWidth="2" />
              <path d="M12 48h24m24 0h24" stroke="#d7a45c" strokeWidth="2" />
              <circle cx="24" cy="12" r="3" fill="#d7a45c" /><circle cx="72" cy="12" r="3" fill="#d7a45c" />
            </pattern>
          </defs>
          <rect width="960" height="260" fill="url(#papua-weave)" />
        </svg>
        <div className="relative max-w-6xl mx-auto px-6 py-16">
          <p className="text-red-400 font-bold">DEALER INFORMATION PORTAL</p>
          <h1 className="text-4xl font-black mt-3">Astra Promo Center</h1>
          <p className="text-gray-200 mt-4 text-lg font-semibold">Mau Tau Program Honda Cari Disini</p>
        </div>
      </section>
      <section className="max-w-6xl mx-auto p-6">
        <h2 className="text-2xl font-bold">Informasi Promo</h2>
        {errorMessage ? (
          <div className="panel p-6 mt-5">
            <p role="alert" className="text-red-600">{errorMessage}</p>
          </div>
        ) : promos.length === 0 ? (
          <div className="panel p-6 mt-5">
            <div className="bg-red-700 text-white rounded-xl p-8 font-black text-2xl">HONDA PROMO</div>
            <p className="mt-4 text-gray-600">Promo yang dipublikasikan admin akan ditampilkan di sini.</p>
          </div>
        ) : (
          <div className="grid gap-4 mt-5">
            {promos.map((promo) => {
              const nominal = formatNominal(promo.discount_nominal);
              const range = period(promo);
              const deadline = formatDate(promo.claim_deadline);
              return (
                <article className="panel overflow-hidden" key={promo.id}>
                  {promo.banner_url && (
                    <img src={promo.banner_url} alt="" className="w-full max-h-56 object-cover" />
                  )}
                  <div className="p-6">
                    <p className="text-xs font-bold text-red-600">{promo.promo_code}{promo.area ? ` · ${promo.area}` : ""}</p>
                    <h3 className="text-xl font-black mt-1">{promo.title}</h3>
                    {promo.description && <p className="text-gray-600 mt-2">{promo.description}</p>}
                    <dl className="grid sm:grid-cols-3 gap-3 mt-4 text-sm">
                      {nominal && <div><dt className="text-gray-500">Nominal</dt><dd className="font-bold">{nominal}</dd></div>}
                      {range && <div><dt className="text-gray-500">Periode</dt><dd className="font-bold">{range}</dd></div>}
                      {deadline && <div><dt className="text-gray-500">Batas klaim</dt><dd className="font-bold">{deadline}</dd></div>}
                    </dl>
                    {promo.terms && <p className="text-sm text-gray-600 mt-4 whitespace-pre-wrap">{promo.terms}</p>}
                    {promo.supporting_documents && (
                      <p className="text-sm mt-4 whitespace-pre-wrap">
                        {/^https?:\/\//i.test(promo.supporting_documents) ? (
                          <a className="text-red-700 font-bold" href={promo.supporting_documents}>Dokumen pendukung</a>
                        ) : promo.supporting_documents}
                      </p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
