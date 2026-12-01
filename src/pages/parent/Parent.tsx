// Elternbereich (SPEC 5.4) – Phase 1 ohne Schuldaten.
import { useEffect, useState } from "react";
import { Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { supabase, type Profile } from "../../lib/supabase";
import Overview from "./Overview";
import Sessions from "./Sessions";
import Settings from "./Settings";
import Accounts from "./Accounts";

const TABS: [string, string][] = [
  ["", "Übersicht"],
  ["einheiten", "Einheiten"],
  ["einstellungen", "Einstellungen"],
  ["konten", "Konten"],
];

export interface Child {
  id: string;
  display_name: string;
  nickname: string | null;
  grade: number | null;
  login_email: string | null;
}

export default function Parent({ profile }: { profile: Profile }) {
  const navigate = useNavigate();
  const location = useLocation();
  const current = location.pathname.replace(/^\/eltern\/?/, "").split("/")[0];
  const [children, setChildren] = useState<Child[]>([]);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    supabase
      .from("profiles")
      .select("id, display_name, nickname, grade, login_email")
      .eq("role", "child")
      .order("created_at")
      .then(({ data }) => setChildren((data ?? []) as Child[]));
  }, [reload]);

  return (
    <main className="wrap">
      <div className="topbar">
        <h1>Elternbereich</h1>
        <button className="link" onClick={() => supabase.auth.signOut()}>Abmelden</button>
      </div>
      <div className="tabs" role="tablist">
        {TABS.map(([path, label]) => (
          <button key={path} role="tab" aria-selected={current === path} onClick={() => navigate(`/eltern/${path}`)}>
            {label}
          </button>
        ))}
      </div>
      <Routes>
        <Route index element={<Overview children={children} />} />
        <Route path="einheiten/*" element={<Sessions children={children} />} />
        <Route path="einstellungen" element={<Settings />} />
        <Route path="konten" element={<Accounts profile={profile} children={children} onChanged={() => setReload((r) => r + 1)} />} />
      </Routes>
    </main>
  );
}
