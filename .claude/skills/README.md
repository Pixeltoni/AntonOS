# Skills für Claude

Fremde Skills, die Claude in diesem Repo automatisch nutzt (Claude Code lädt `.claude/skills/*/SKILL.md`).
Alle stehen unter MIT-Lizenz; Herkunft und Stand (24.12.2026) siehe unten. Nur übernommen, nicht verändert
(entfernt: Codex-Einstellungen `agents/`, Bilder, Changelogs).

| Ordner | Wofür | Quelle |
|---|---|---|
| `supabase` | Supabase allgemein: Auth, RLS, Edge Functions, Realtime, CLI, Migrationen | [supabase/agent-skills](https://github.com/supabase/agent-skills) @ c9be0e9 |
| `supabase-postgres-best-practices` | Postgres-Regeln: Schema, Indizes, RLS, Trigger, `pg_cron` | [supabase/agent-skills](https://github.com/supabase/agent-skills) @ c9be0e9 |
| `swiftui-pro` | SwiftUI-Prüfung auf moderne APIs, Leistung, Barrierefreiheit (Paul Hudson) | [twostraws/SwiftUI-Agent-Skill](https://github.com/twostraws/SwiftUI-Agent-Skill) @ f2920b6 |
| `widgets` | WidgetKit, Kontrollzentrum, Live-Aktivitäten | [n0an/Widgets-Agent-Skill](https://github.com/n0an/Widgets-Agent-Skill) @ 06567e1 |
| `app-intents` | Siri, Kurzbefehle, Spotlight, App Intents | [n0an/App-Intents-Agent-Skill](https://github.com/n0an/App-Intents-Agent-Skill) @ 28542b9 |
| `swiftui-liquid-glass` | Liquid Glass ab iOS 26 | [FloWritesCode/fwc-swiftui-skills](https://github.com/FloWritesCode/fwc-swiftui-skills) @ 37a2923 |
| `vercel-react-best-practices` | React-Leistungsregeln, nach Wirkung sortiert (Teile zu Next.js/Server Components gelten hier nicht) | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) @ 18e8440 |

Projektregeln in `CLAUDE.md` gehen immer vor. Aktualisieren: Ordner aus der Quelle neu kopieren und Stand oben anpassen.
