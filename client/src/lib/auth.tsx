import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { queryClient } from "./queryClient";
import { Logo } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ThemeToggle } from "./theme";
import { Eye, EyeOff } from "lucide-react";

function PasswordInput({ id, value, onChange, autoComplete, testId, show, onToggle }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string; testId: string; show: boolean; onToggle: () => void }) {
  return (
    <div className="relative">
      <Input id={id} type={show ? "text" : "password"} autoComplete={autoComplete} required value={value} onChange={(e) => onChange(e.target.value)} className="pr-10" data-testid={testId} />
      <button type="button" onClick={onToggle} className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground" aria-label={show ? "Hide password" : "Show password"} data-testid={`toggle-${testId}`}>
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}
const MISMATCH = "The two passwords don't match.";
/** Captured at load, before the auth client and router rewrite the address bar. */
const LANDING = (() => { try { return `${window.location.hash} ${window.location.search}`; } catch { return ""; } })();

type Member = { companyId: string; companyName: string; role: "owner" | "admin" | "member"; email: string };
type Ctx = { session: Session; member: Member; signOut: () => Promise<void> };
const AuthCtx = createContext<Ctx | null>(null);
export const useAuth = () => useContext(AuthCtx)!;

export function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [member, setMember] = useState<Member | null | undefined>(undefined);
  const [recovery, setRecovery] = useState(false);
  const [urlMsg, setUrlMsg] = useState<string | null>(null);

  // A reset link lands with the token in the URL. Catch it even if the auth event fires early, and surface expired-link errors.
  useEffect(() => {
    const scan = () => {
      const raw = `${LANDING} ${window.location.hash} ${window.location.search}`;
      if (/type=recovery/.test(raw)) setRecovery(true);
      const m = raw.match(/error_description=([^&\s]+)/);
      if (m) setUrlMsg(decodeURIComponent(m[1].replace(/\+/g, " ")));
      else if (/error=access_denied/.test(raw)) setUrlMsg("That link has expired or was already used. Request a new one.");
    };
    scan();
    window.addEventListener("hashchange", scan);
    return () => window.removeEventListener("hashchange", scan);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) { setMember(session === null ? null : undefined); return; }
    setMember(undefined);
    supabase.from("company_members").select("company_id, role, email, companies(name)").eq("user_id", session.user.id).limit(1)
      .then(({ data }) => {
        const r: any = data?.[0];
        setMember(r ? { companyId: r.company_id, role: r.role, email: r.email, companyName: r.companies?.name ?? "" } : null);
      });
  }, [session?.user.id]);

  const signOut = async () => { await supabase.auth.signOut(); queryClient.clear(); };

  if (session === undefined || (session && member === undefined)) return <Center><div className="text-sm text-muted-foreground">Loading…</div></Center>;
  if (recovery && session) return <SetPassword onDone={() => { setRecovery(false); window.location.hash = ""; }} />;
  if (!session) return <Login initialMsg={urlMsg} />;
  if (!member) return (
    <Center>
      <h1 className="text-lg font-semibold">No access yet</h1>
      <p className="text-sm text-muted-foreground mt-2">You're signed in as {session.user.email}, but this account hasn't been added to a company. Ask your administrator to invite this email address, then sign up again or sign back in.</p>
      <Button className="mt-4 w-full" variant="outline" onClick={signOut} data-testid="button-signout">Sign out</Button>
    </Center>
  );
  return <AuthCtx.Provider value={{ session, member, signOut }}>{children}</AuthCtx.Provider>;
}

function Center({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh flex items-center justify-center p-4 bg-background">
      <div className="w-full max-w-sm rounded-lg border bg-card p-6">
        <div className="flex flex-col items-center gap-2 mb-5"><Logo className="h-14" /><div className="text-xs text-muted-foreground">FieldOps portal</div></div>
        {children}
        <div className="mt-5 pt-4 border-t"><ThemeToggle /></div>
      </div>
    </div>
  );
}

function Login({ initialMsg }: { initialMsg?: string | null } = {}) {
  const [mode, setMode] = useState<"signin" | "signup" | "reset">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm2, setConfirm2] = useState("");
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(initialMsg ? { tone: "err", text: initialMsg } : null);
  const [busy, setBusy] = useState(false);
  const redirect = window.location.origin + window.location.pathname;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === "signup") {
        if (password.length < 10) throw new Error("Use a password with at least 10 characters.");
        if (password !== confirm2) throw new Error(MISMATCH);
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirect } });
        if (error) throw error;
        if (!data.session) setMsg({ tone: "ok", text: "Check your email to confirm your account, then sign in here." });
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirect });
        if (error) throw error;
        setMsg({ tone: "ok", text: "If that email has an account, a reset link is on its way." });
      }
    } catch (err: any) { setMsg({ tone: "err", text: err.message ?? "Something went wrong." }); }
    setBusy(false);
  };

  return (
    <Center>
      <h1 className="text-lg font-semibold">{mode === "signin" ? "Sign in" : mode === "signup" ? "Create your account" : "Reset password"}</h1>
      <form onSubmit={submit} className="space-y-3 mt-4">
        <div className="space-y-1"><Label htmlFor="email">Email</Label><Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} data-testid="input-email" /></div>
        {mode !== "reset" && <div className="space-y-1"><Label htmlFor="password">Password</Label><PasswordInput id="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={setPassword} testId="input-password" show={show} onToggle={() => setShow(!show)} />
          {mode === "signup" && <p className="text-xs text-muted-foreground">At least 10 characters.</p>}</div>}
        {mode === "signup" && <div className="space-y-1"><Label htmlFor="password2">Confirm password</Label><PasswordInput id="password2" autoComplete="new-password" value={confirm2} onChange={setConfirm2} testId="input-password-confirm" show={show} onToggle={() => setShow(!show)} />
          {confirm2 && confirm2 !== password && <p className="text-xs text-destructive">{MISMATCH}</p>}</div>}
        {msg && <p className={msg.tone === "err" ? "text-sm text-destructive" : "text-sm text-muted-foreground"} data-testid="text-auth-message">{msg.text}</p>}
        <Button type="submit" className="w-full" disabled={busy} data-testid="button-auth-submit">{busy ? "Please wait…" : mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"}</Button>
      </form>
      <div className="mt-4 flex justify-between text-sm">
        {mode !== "signin" ? <button className="text-primary hover:underline" onClick={() => { setMode("signin"); setMsg(null); setConfirm2(""); }}>Back to sign in</button>
          : <button className="text-primary hover:underline" onClick={() => { setMode("signup"); setMsg(null); }} data-testid="link-signup">Create account</button>}
        {mode === "signin" && <button className="text-muted-foreground hover:underline" onClick={() => { setMode("reset"); setMsg(null); }}>Forgot password?</button>}
      </div>
      <p className="text-xs text-muted-foreground mt-4">Access is by invitation. New accounts only see company data after an administrator adds their email.</p>
    </Center>
  );
}

function SetPassword({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  return (
    <Center>
      <h1 className="text-lg font-semibold">Choose a new password</h1>
      <form className="space-y-3 mt-4" onSubmit={async (e) => {
        e.preventDefault();
        if (pw.length < 10) return setErr("Use at least 10 characters.");
        if (pw !== pw2) return setErr(MISMATCH);
        const { error } = await supabase.auth.updateUser({ password: pw });
        if (error) setErr(error.message); else onDone();
      }}>
        <div className="space-y-1"><Label htmlFor="newpw">New password</Label><PasswordInput id="newpw" autoComplete="new-password" value={pw} onChange={setPw} testId="input-new-password" show={show} onToggle={() => setShow(!show)} /><p className="text-xs text-muted-foreground">At least 10 characters.</p></div>
        <div className="space-y-1"><Label htmlFor="newpw2">Confirm new password</Label><PasswordInput id="newpw2" autoComplete="new-password" value={pw2} onChange={setPw2} testId="input-new-password-confirm" show={show} onToggle={() => setShow(!show)} />
          {pw2 && pw2 !== pw && <p className="text-xs text-destructive">{MISMATCH}</p>}</div>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <Button type="submit" className="w-full">Save password</Button>
      </form>
    </Center>
  );
}
