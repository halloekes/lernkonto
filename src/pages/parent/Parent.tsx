// Elternbereich (SPEC 5.4) – Phase 1 ohne Schuldaten.
import { useEffect, useState } from "react";
import { Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { supabase, type Profile } from "../../lib/supabase";
import { Brand } from "../../components/Brand";
import Overview from "./Overview";
import Sessions from "./Sessions";
import Settings from "./Settings";
import Accounts from "./Accounts";
import ParentWishes from "./Wishes";
import Aura from "./Aura";

const TABS: [string, string][] = [
  ["", "Übersicht"],
  ["einheiten", "Einheiten"],
  ["wuensche", "Wünsche"],
  ["aura", "Aura"],
  ["einstellungen", "Einstellungen"],
  ["konten", "Konten"],
];

export interface Child {
  id: string;
  display_name: string;
  nickname: string | null;
  grade: number | null;
  login_email: string | null;
  /** Darf ich dieses Kind verwalten (Optionen, Klasse, Passwort, Auszahlen)? Sehen dürfen alle Eltern alles. */
  manages: boolean;
  options: { stars_enabled: boolean };
}

export default function Parent({ profile }: { profile: Profile }) {
  const navigate = useNavigate();
  const location = useLocation();
  const current = location.pathname.replace(/^\/eltern\/?/, "").split("/")[0];
  const [children, setChildren] = useState<Child[]>([]);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    (async () => {
      const [{ data: kids }, { data: managed }, { data: opts }] = await Promise.all([
        supabase.from("profiles").select("id, display_name, nickname, grade, login_email").eq("role", "child").order("created_at"),
        supabase.from("child_managers").select("child_id").eq("parent_id", profile.id).eq("active", true),
        supabase.from("child_settings").select("child_id, stars_enabled"),
      ]);
      const mine = new Set((managed ?? []).map((m) => m.child_id as string));
      setChildren((kids ?? []).map((k) => {
        const o = (opts ?? []).find((x) => x.child_id === k.id);
        return {
          ...k,
          manages: mine.has(k.id),
          options: { stars_enabled: o?.stars_enabled === true },
        } as Child;
      }));
    })();
  }, [reload, profile.id]);

  return (
    <main className="wrap">
      <Brand />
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
        <Route path="einheiten/*" element={<Sessions children={children} myId={profile.id} />} />
        <Route path="wuensche" element={<ParentWishes profile={profile} children={children} />} />
        <Route path="aura" element={<Aura children={children} />} />
        <Route path="einstellungen" element={<Settings profile={profile} children={children} onChanged={() => setReload((r) => r + 1)} />} />
        <Route path="konten" element={<Accounts profile={profile} children={children} onChanged={() => setReload((r) => r + 1)} />} />
      </Routes>
    </main>
  );
}
