import { useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { supabase, type Profile } from "./lib/supabase";
import Login from "./pages/Login";
import Setup from "./pages/Setup";
import Today from "./pages/child/Today";
import Unit from "./pages/child/Unit";
import Parent from "./pages/parent/Parent";
import Heft from "./pages/child/Heft";
import Wishes from "./pages/child/Wishes";
import Blitz from "./pages/child/Blitz";
import Look from "./pages/child/Look";
import { applyTheme } from "./lib/themes";

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session === undefined) return;
    if (!session) {
      setProfile(null);
      return;
    }
    supabase
      .from("profiles")
      .select("id, family_id, role, display_name, grade, login_email, is_owner, theme, avatar")
      .eq("id", session.user.id)
      .maybeSingle()
      .then(({ data }) => setProfile((data as Profile) ?? null));
  }, [session?.user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Farbschema nur in der Kinderansicht; Elternbereich und Anmeldung bleiben im Standard
  useEffect(() => {
    const theme = profile?.role === "child" ? profile.theme ?? "karo" : null;
    document.documentElement.dataset.savedTheme = theme ?? "karo";
    applyTheme(theme);
  }, [profile?.role, profile?.theme]);

  if (session === undefined || (session && profile === undefined)) {
    return <div className="wrap center muted" aria-live="polite">Lädt …</div>;
  }

  if (!session) {
    return (
      <Routes>
        <Route path="/einrichten" element={<Setup />} />
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }

  if (!profile) {
    return (
      <div className="wrap">
        <div className="page">
          <h2>Kein Profil gefunden</h2>
          <p>Für dieses Konto ist noch nichts eingerichtet. Bitte frag deine Eltern.</p>
          <button className="secondary" onClick={() => supabase.auth.signOut()}>Abmelden</button>
        </div>
      </div>
    );
  }

  if (profile.role === "parent") {
    return (
      <Routes>
        <Route path="/eltern/*" element={<Parent profile={profile} />} />
        <Route path="*" element={<Navigate to="/eltern" replace />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/" element={<Today profile={profile} />} />
      <Route path="/einheit/neu" element={<Unit profile={profile} />} />
      <Route path="/einheit/:id" element={<Unit profile={profile} />} />
      <Route path="/heft/*" element={<Heft />} />
      <Route path="/wuensche" element={<Wishes />} />
      <Route path="/blitz" element={<Blitz />} />
      <Route path="/look" element={<Look />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
