"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "../../utils/supabase/client";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function go(e: React.FormEvent) {
    e.preventDefault(); setMsg(""); setBusy(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setMsg(error.message);
      else { router.replace("/dashboard"); router.refresh(); }
    } catch (error) {
      setMsg(error instanceof Error ? error.message : "Login gagal.");
    } finally { setBusy(false); }
  }

  return <main className="min-h-screen grid place-items-center p-5"><form onSubmit={go} className="panel p-8 w-full max-w-md">
    <b><span className="text-red-600">ASTRA</span> PROMO CENTER</b><h1 className="text-2xl font-bold mt-8">Login</h1>
    <label className="block mt-5 mb-2">Email</label><input className="field" type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required />
    <label className="block mt-4 mb-2">Password</label><input className="field" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required />
    <button className="btn red w-full mt-6" disabled={busy}>{busy ? "Memproses..." : "Masuk"}</button>
    {msg && <p role="alert" className="text-red-600 text-sm mt-3">{msg}</p>}
    <p className="text-xs text-gray-500 mt-4">Akun dibuat oleh pengelola sistem. Pendaftaran mandiri tidak tersedia.</p>
  </form></main>;
}
