import Foundation
import AppIntents
import WidgetKit

/// Warteschlange zwischen Siri bzw. Kurzbefehlen und Daywerk: Die Intents legen Einträge ab,
/// die Web-App holt sie über `AntonExtras.takeIntents` (src/components/extras.tsx) ab.
enum IntentQueue {
    static let key = "antonIntents.queue"
    static let changed = Notification.Name("antonIntentsChanged")

    static func push(kind: String, text: String) {
        let defaults = UserDefaults.standard
        var list = defaults.array(forKey: key) as? [[String: Any]] ?? []
        list.append(["kind": kind, "text": text, "at": Date().timeIntervalSince1970 * 1000])
        defaults.set(Array(list.suffix(50)), forKey: key)
        NotificationCenter.default.post(name: changed, object: nil)
    }

    /// Alle wartenden Einträge als JSON – danach ist die Warteschlange leer
    static func takeAll() -> String {
        let defaults = UserDefaults.standard
        let list = defaults.array(forKey: key) as? [[String: Any]] ?? []
        defaults.removeObject(forKey: key)
        guard let data = try? JSONSerialization.data(withJSONObject: list), let text = String(data: data, encoding: .utf8) else { return "[]" }
        return text
    }
}

/// „Hey Siri, Daywerk eintragen“ – ein Satz wie bei der Assistentin. Öffnet Daywerk mit dem Ergebnis zum Prüfen.
@available(iOS 17.0, *)
struct AddToAntonOSIntent: AppIntent {
    static let title: LocalizedStringResource = "In Daywerk eintragen"
    static let description = IntentDescription("Ein Satz wie bei der Assistentin: Aufgabe, Erinnerung, Termin, Ausgabe, Einkauf, Gewohnheit oder Notiz.")
    static let openAppWhenRun: Bool = true

    @Parameter(title: "Eintrag", requestValueDialog: IntentDialog("Was soll ich eintragen?"))
    var text: String

    init() {}

    func perform() async throws -> some IntentResult {
        IntentQueue.push(kind: "text", text: text)
        return .result()
    }
}

/// „Hey Siri, Daywerk Einkaufsliste“ – ohne die App zu öffnen.
@available(iOS 17.0, *)
struct AddShoppingIntent: AppIntent {
    static let title: LocalizedStringResource = "Auf die Einkaufsliste"
    static let description = IntentDescription("Setzt Sachen auf die Einkaufsliste von Daywerk, z. B. „Milch, 6 Eier“.")

    @Parameter(title: "Sachen", requestValueDialog: IntentDialog("Was brauchst du?"))
    var items: String

    init() {}

    func perform() async throws -> some IntentResult & ProvidesDialog {
        IntentQueue.push(kind: "einkauf", text: items)
        return .result(dialog: IntentDialog("Okay, steht auf der Einkaufsliste."))
    }
}

/// Fokus-Timer starten (auch für die Aktionstaste)
@available(iOS 17.0, *)
struct StartFocusIntent: AppIntent {
    static let title: LocalizedStringResource = "Fokus starten"
    static let description = IntentDescription("Öffnet Daywerk und startet den Fokus-Timer.")
    static let openAppWhenRun: Bool = true

    init() {}

    func perform() async throws -> some IntentResult {
        IntentQueue.push(kind: "fokus", text: "")
        return .result()
    }
}

/// Abends den Tag abschließen
@available(iOS 17.0, *)
struct CloseDayIntent: AppIntent {
    static let title: LocalizedStringResource = "Tag abschließen"
    static let description = IntentDescription("Öffnet den Tagesabschluss: Stimmung, Offenes auf morgen, Wecker prüfen.")
    static let openAppWhenRun: Bool = true

    init() {}

    func perform() async throws -> some IntentResult {
        IntentQueue.push(kind: "seite", text: "#/abend")
        return .result()
    }
}

/// Gedanken-Dump: frei drauflos erzählen, Daywerk sortiert es in Aufgaben, Termine, Ausgaben …
@available(iOS 17.0, *)
struct BrainDumpIntent: AppIntent {
    static let title: LocalizedStringResource = "Gedanken-Dump"
    static let description = IntentDescription("Alles auf einmal erzählen – Daywerk sortiert es in Aufgaben, Termine, Ausgaben und Notizen. Du prüfst vor dem Übernehmen.")
    static let openAppWhenRun: Bool = true

    @Parameter(title: "Gedanken", requestValueDialog: IntentDialog("Was geht dir durch den Kopf?"))
    var text: String

    init() {}

    func perform() async throws -> some IntentResult {
        IntentQueue.push(kind: "gedanken", text: text)
        return .result()
    }
}

/* ---------- Siri liest vor: Stand der Widgets aus der App Group (src/lib/widgets.ts) ---------- */

/// Liest den zuletzt abgelegten Widget-Stand (JSON) – gleiche Schlüssel wie `AntonWidgetsPlugin`
enum SiriSnapshot {
    static let group = "group.io.github.pixeltoni.antonos"

    static func load() -> [String: Any]? {
        guard let raw = UserDefaults(suiteName: group)?.string(forKey: "widgets.snapshot"),
              let data = raw.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        return json
    }

    static func today() -> String { WidgetDay.string(Date()) }

    /// Offene Aufgaben (die ersten aus dem Widget-Stand), ohne bereits per Siri/Widget abgehakte
    static func openTasks() -> [(id: String, title: String, due: String)] {
        guard let snap = load(), let tasks = snap["tasks"] as? [[String: Any]] else { return [] }
        let done = Set(pendingDone())
        return tasks.compactMap { t in
            guard let id = t["id"] as? String, let title = t["title"] as? String,
                  (t["done"] as? Bool) != true, !done.contains(id) else { return nil }
            return (id, title, t["dueLabel"] as? String ?? "")
        }
    }

    /// Termine von heute, die noch nicht vorbei sind
    static func agendaToday() -> [(title: String, time: String)] {
        guard let snap = load(), let items = snap["agenda"] as? [[String: Any]] else { return [] }
        let day = today()
        let now = Date().timeIntervalSince1970 * 1000
        return items.compactMap { a in
            guard (a["day"] as? String) == day, let title = a["title"] as? String else { return nil }
            if let ends = a["endsAt"] as? Double, ends > 0, ends < now { return nil }
            return (title, a["time"] as? String ?? "")
        }
    }

    private static func pendingDone() -> [String] {
        guard let raw = UserDefaults(suiteName: group)?.string(forKey: "widgets.actions"), let data = raw.data(using: .utf8),
              let list = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }
        return list.compactMap { ($0["kind"] as? String) == "task" && ($0["done"] as? Bool) == true ? $0["id"] as? String : nil }
    }

    /// Wie `WidgetStore.enqueue` in der Widget-Erweiterung: die App übernimmt es beim nächsten Öffnen
    static func completeTask(id: String) {
        let defaults = UserDefaults(suiteName: group)
        var list: [[String: Any]] = []
        if let raw = defaults?.string(forKey: "widgets.actions"), let data = raw.data(using: .utf8) {
            list = (try? JSONSerialization.jsonObject(with: data) as? [[String: Any]]) ?? []
        }
        list.append(["kind": "task", "id": id, "done": true, "day": today(), "at": Date().timeIntervalSince1970 * 1000])
        if let data = try? JSONSerialization.data(withJSONObject: Array(list.suffix(200))), let raw = String(data: data, encoding: .utf8) {
            defaults?.set(raw, forKey: "widgets.actions")
        }
        WidgetCenter.shared.reloadAllTimelines()
    }
}

enum WidgetDay {
    static func string(_ date: Date) -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }
}

/// „Hey Siri, was steht heute an in Daywerk?“ – liest Termine und Aufgaben vor, ohne die App zu öffnen
@available(iOS 17.0, *)
struct TodayIntent: AppIntent {
    static let title: LocalizedStringResource = "Was steht heute an?"
    static let description = IntentDescription("Liest die restlichen Termine und offenen Aufgaben von heute vor.")

    init() {}

    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard SiriSnapshot.load() != nil else {
            return .result(dialog: IntentDialog("Öffne Daywerk einmal, dann kann ich dir sagen, was ansteht."))
        }
        let events = SiriSnapshot.agendaToday()
        let tasks = SiriSnapshot.openTasks()
        var parts: [String] = []
        if events.isEmpty {
            parts.append("Heute stehen keine Termine mehr an.")
        } else {
            let list = events.prefix(4).map { $0.time.isEmpty ? $0.title : "\($0.title) um \($0.time)" }
            parts.append(events.count == 1 ? "Heute noch: \(list[0])." : "Heute noch \(events.count) Termine: \(list.joined(separator: ", ")).")
        }
        if tasks.isEmpty {
            parts.append("Keine offenen Aufgaben.")
        } else {
            let list = tasks.prefix(3).map { $0.title }
            parts.append(tasks.count == 1 ? "Eine Aufgabe ist offen: \(list[0])." : "Offene Aufgaben: \(list.joined(separator: ", "))\(tasks.count > 3 ? " und mehr" : "").")
        }
        return .result(dialog: "\(parts.joined(separator: " "))")
    }
}

/// Eine offene Aufgabe aus Daywerk – für „Aufgabe abhaken“
@available(iOS 17.0, *)
struct DaywerkTaskEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Aufgabe"
    static let defaultQuery = DaywerkTaskQuery()

    var id: String
    var title: String
    var due: String

    var displayRepresentation: DisplayRepresentation {
        due.isEmpty ? DisplayRepresentation(title: "\(title)") : DisplayRepresentation(title: "\(title)", subtitle: "\(due)")
    }
}

@available(iOS 17.0, *)
struct DaywerkTaskQuery: EntityStringQuery {
    init() {}

    private func all() -> [DaywerkTaskEntity] {
        SiriSnapshot.openTasks().map { DaywerkTaskEntity(id: $0.id, title: $0.title, due: $0.due) }
    }

    func entities(for identifiers: [String]) async throws -> [DaywerkTaskEntity] {
        all().filter { identifiers.contains($0.id) }
    }

    func entities(matching string: String) async throws -> [DaywerkTaskEntity] {
        let needle = string.lowercased()
        return all().filter { $0.title.lowercased().contains(needle) }
    }

    func suggestedEntities() async throws -> [DaywerkTaskEntity] { all() }
}

/// „Hey Siri, Aufgabe abhaken in Daywerk“ – ohne die App zu öffnen
@available(iOS 17.0, *)
struct CompleteTaskIntent: AppIntent {
    static let title: LocalizedStringResource = "Aufgabe abhaken"
    static let description = IntentDescription("Hakt eine offene Aufgabe aus Daywerk ab.")

    @Parameter(title: "Aufgabe", requestValueDialog: IntentDialog("Welche Aufgabe?"))
    var task: DaywerkTaskEntity

    init() {}

    func perform() async throws -> some IntentResult & ProvidesDialog {
        SiriSnapshot.completeTask(id: task.id)
        return .result(dialog: "Erledigt: \(task.title).")
    }
}

/// Sätze für Siri und Einträge in der Kurzbefehle-App
@available(iOS 17.0, *)
struct AntonOSShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: AddToAntonOSIntent(),
            phrases: ["\(.applicationName) eintragen", "In \(.applicationName) eintragen", "Trag etwas in \(.applicationName) ein"],
            shortTitle: "Eintragen",
            systemImageName: "plus.circle"
        )
        AppShortcut(
            intent: AddShoppingIntent(),
            phrases: ["\(.applicationName) Einkaufsliste", "Einkaufsliste in \(.applicationName)", "Auf die Einkaufsliste in \(.applicationName)"],
            shortTitle: "Einkaufsliste",
            systemImageName: "cart"
        )
        AppShortcut(
            intent: StartFocusIntent(),
            phrases: ["\(.applicationName) Fokus starten", "Fokus starten mit \(.applicationName)"],
            shortTitle: "Fokus starten",
            systemImageName: "timer"
        )
        AppShortcut(
            intent: CloseDayIntent(),
            phrases: ["Tag abschließen mit \(.applicationName)", "\(.applicationName) Tag abschließen"],
            shortTitle: "Tag abschließen",
            systemImageName: "moon.stars"
        )
        AppShortcut(
            intent: BrainDumpIntent(),
            phrases: ["\(.applicationName) Gedanken-Dump", "Gedanken-Dump in \(.applicationName)", "Gedanken sortieren mit \(.applicationName)"],
            shortTitle: "Gedanken-Dump",
            systemImageName: "brain.head.profile"
        )
        AppShortcut(
            intent: TodayIntent(),
            phrases: ["Was steht heute an in \(.applicationName)", "\(.applicationName) heute", "Mein Tag in \(.applicationName)"],
            shortTitle: "Heute",
            systemImageName: "sun.max"
        )
        AppShortcut(
            intent: CompleteTaskIntent(),
            phrases: ["Aufgabe abhaken in \(.applicationName)", "\(.applicationName) Aufgabe erledigt"],
            shortTitle: "Aufgabe abhaken",
            systemImageName: "checkmark.circle"
        )
    }
}
