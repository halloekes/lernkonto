// Eine Edge Function mit Routen: /functions/v1/api/<route>
// Routen: session, upload_url, explain, generate_tasks, grade, complete, today, family_admin, backup_export,
// sync_school, school_admin, blitz_start, blitz_finish, set_look, ai_usage, help, other_learning, task.
// verify_jwt ist aus, weil Ersteinrichtung und Backup ohne Nutzer-JWT laufen;
// jede Route prüft ihre Berechtigung selbst (getCaller / Einmal-Code / Backup-Token).
import { serve, HttpError } from "../_shared/http.ts";
import session from "./routes/session.ts";
import uploadUrl from "./routes/upload_url.ts";
import explain from "./routes/explain.ts";
import generateTasks from "./routes/generate_tasks.ts";
import grade from "./routes/grade.ts";
import complete from "./routes/complete.ts";
import today from "./routes/today.ts";
import familyAdmin from "./routes/family_admin.ts";
import backupExport from "./routes/backup_export.ts";
import syncSchool from "./routes/sync_school.ts";
import schoolAdmin from "./routes/school_admin.ts";
import { blitzFinish, blitzStart } from "./routes/blitz.ts";
import setLook from "./routes/set_look.ts";
import aiUsage from "./routes/ai_usage.ts";
import help from "./routes/help.ts";
import task from "./routes/task.ts";
import otherLearning from "./routes/other_learning.ts";
import auraManual from "./routes/aura_manual.ts";

type Handler = (req: Request, body: Record<string, unknown>) => Promise<Response>;

const routes: Record<string, Handler> = {
  session,
  upload_url: uploadUrl,
  explain,
  generate_tasks: generateTasks,
  grade,
  complete,
  today,
  family_admin: familyAdmin,
  backup_export: backupExport,
  sync_school: syncSchool,
  school_admin: schoolAdmin,
  blitz_start: blitzStart,
  blitz_finish: blitzFinish,
  set_look: setLook,
  ai_usage: aiUsage,
  help,
  task,
  other_learning: otherLearning,
  aura_manual: auraManual,
};

serve((req, body) => {
  const path = new URL(req.url).pathname.split("/").filter(Boolean);
  const name = path[path.length - 1] ?? "";
  const handler = routes[name];
  if (!handler) throw new HttpError(404, "Unbekannte Funktion.");
  if (req.method !== "POST") throw new HttpError(405, "Nur POST.");
  return handler(req, body);
});
