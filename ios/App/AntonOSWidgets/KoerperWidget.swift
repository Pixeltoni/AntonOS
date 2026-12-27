import AppIntents
import SwiftUI
import WidgetKit

/* ---------- Körpertraining schnell eintragen ----------
   Zeigt die Übungen des Körpertrainings aus dem Stand der App (`WidgetSnapshot.bodyweight`,
   src/lib/bodyweight.ts) mit dem heutigen Stand. „+20“ trägt einen Satz mit 20 Wiederholungen ein,
   „−“ nimmt so viele wieder weg. Jeder Tipp landet als Aktion `reps` in der Warteschlange; die App
   hängt die Sätze an das Körpertraining von heute an (`resolveRepsEntries`). Bis dahin zählt
   `WidgetStore.load` die Tipps schon mit. Im kleinen Widget wählt man die Übung selbst aus. */

struct LogRepsIntent: AppIntent {
    static let title: LocalizedStringResource = "Wiederholungen eintragen"
    static let isDiscoverable: Bool = false

    @Parameter(title: "Übung") var exerciseID: String
    @Parameter(title: "Wiederholungen") var reps: Int

    init() {}

    init(id: String, reps: Int) {
        self.exerciseID = id
        self.reps = reps
    }

    func perform() async throws -> some IntentResult {
        WidgetStore.enqueue(kind: "reps", id: exerciseID, done: true, amount: Double(reps))
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}

/// Übung zur Auswahl beim Bearbeiten des Widgets
struct BodyExerciseEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Übung"
    static let defaultQuery = BodyExerciseQuery()

    let id: String
    let name: String

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

struct BodyExerciseQuery: EntityQuery {
    private func all() -> [BodyExerciseEntity] {
        (WidgetStore.load()?.bodyweight?.exercises ?? []).map { BodyExerciseEntity(id: $0.id, name: $0.name) }
    }

    func entities(for identifiers: [String]) async throws -> [BodyExerciseEntity] {
        all().filter { identifiers.contains($0.id) }
    }

    func suggestedEntities() async throws -> [BodyExerciseEntity] { all() }

    func defaultResult() async -> BodyExerciseEntity? { all().first }
}

struct KoerperConfigIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Körpertraining"
    static let description = IntentDescription("Welche Übung oben steht (im kleinen Widget die einzige).")

    @Parameter(title: "Übung") var exercise: BodyExerciseEntity?

    init() {}
}

struct KoerperEntry: TimelineEntry {
    let date: Date
    let body: WBody?
    var empty = false
    var exerciseID: String? = nil

    /// Gewählte Übung zuerst, dann die übrigen in Plan-Reihenfolge
    var ordered: [WBodyExercise] {
        let list = body?.exercises ?? []
        guard let exerciseID, let i = list.firstIndex(where: { $0.id == exerciseID }) else { return list }
        var rest = list
        let chosen = rest.remove(at: i)
        return [chosen] + rest
    }
}

struct KoerperProvider: AppIntentTimelineProvider {
    private func entry(preview: Bool, id: String?) -> KoerperEntry {
        if preview { return KoerperEntry(date: Date(), body: Snapshot.preview.bodyweight, exerciseID: id) }
        guard let snap = WidgetStore.load() else { return KoerperEntry(date: Date(), body: Snapshot.preview.bodyweight, empty: true) }
        return KoerperEntry(date: Date(), body: snap.bodyweight, exerciseID: id)
    }

    func placeholder(in context: Context) -> KoerperEntry { KoerperEntry(date: Date(), body: Snapshot.preview.bodyweight) }

    func snapshot(for configuration: KoerperConfigIntent, in context: Context) async -> KoerperEntry {
        entry(preview: context.isPreview, id: configuration.exercise?.id)
    }

    func timeline(for configuration: KoerperConfigIntent, in context: Context) async -> Timeline<KoerperEntry> {
        let now = Date()
        let current = entry(preview: false, id: configuration.exercise?.id)
        // Um Mitternacht neu lesen, dann fängt „heute“ wieder bei null an
        let midnight = Calendar.current.date(byAdding: .day, value: 1, to: Calendar.current.startOfDay(for: now)) ?? now.addingTimeInterval(3600)
        return Timeline(entries: [current], policy: .after(midnight.addingTimeInterval(5)))
    }
}

/// „+ 20“ bzw. „−“
private struct RepsButton: View {
    let exercise: WBodyExercise
    let minus: Bool
    var main = false
    var height: CGFloat = 34

    var body: some View {
        Button(intent: LogRepsIntent(id: exercise.id, reps: minus ? -exercise.stepInt : exercise.stepInt)) {
            PurPille(main: main, height: height, width: minus ? height + 6 : nil) {
                if minus { Image(systemName: "minus") } else { Text(exercise.timed ? "+ \(exercise.stepInt) s" : "+ \(exercise.stepInt)") }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(minus ? "\(exercise.stepInt) \(exercise.unit) weniger" : "\(exercise.stepInt) \(exercise.unit) eintragen")
    }
}

/// Die letzten 7 Tage als kleine Balken, heute zuletzt und dunkel
struct PurBalken: View {
    let week: [Double]
    var height: CGFloat = 18

    var body: some View {
        let top = max(week.max() ?? 0, 1)
        HStack(alignment: .bottom, spacing: 4) {
            ForEach(Array(week.enumerated()), id: \.offset) { i, v in
                RoundedRectangle(cornerRadius: 2)
                    .fill(i == week.count - 1 && v > 0 ? Color.primary : Pur.line)
                    .frame(height: v > 0 ? max(3, height * CGFloat(v / top)) : 2)
            }
        }
        .frame(height: height, alignment: .bottom)
        .accessibilityHidden(true)
    }
}

/// Eine Zeile im mittleren und großen Widget
private struct KoerperRow: View {
    let exercise: WBodyExercise
    var showWeek = false

    var body: some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 0) {
                Text(exercise.name).font(.system(size: 15, weight: .medium)).lineLimit(1)
                Leise(exercise.today > 0 ? "\(Fmt.number(exercise.today)) heute" : "heute noch nichts", size: 12.5)
            }
            Spacer(minLength: 4)
            if showWeek { PurBalken(week: exercise.week, height: 18).frame(width: 60) }
            if exercise.today > 0 { RepsButton(exercise: exercise, minus: true, height: 30) }
            RepsButton(exercise: exercise, minus: false, height: 30).frame(width: 68)
        }
    }
}

struct KoerperView: View {
    @Environment(\.widgetFamily) private var family
    let entry: KoerperEntry

    var body: some View {
        let list = entry.ordered
        if entry.empty {
            EmptyHint()
        } else if let ex = list.first {
            if family == .systemSmall {
                small(ex).purFrame()
            } else {
                PurListe(items: list.prefix(family == .systemLarge ? 6 : 3), maxRow: family == .systemLarge ? 56 : 44) {
                    KoerperRow(exercise: $0, showWeek: family == .systemLarge)
                }
                .purFrame()
            }
        } else {
            PurSatz("Noch kein Körpertraining.", "In Daywerk unter Training anlegen.", size: 19, lines: 5).purFrame()
        }
    }

    private func small(_ ex: WBodyExercise) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(ex.name).font(.system(size: 15, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
            PurZahl(value: Fmt.number(ex.today), unit: ex.timed ? "Sek." : "heute", size: 34).contentTransition(.numericText())
            Spacer(minLength: 0)
            PurBalken(week: ex.week, height: 18)
            Spacer(minLength: 0)
            HStack(spacing: 7) {
                if ex.today > 0 { RepsButton(exercise: ex, minus: true) }
                RepsButton(exercise: ex, minus: false, main: true)
            }
        }
    }
}

struct KoerperWidget: Widget {
    static let kind = "AntonOSKoerper"

    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: Self.kind, intent: KoerperConfigIntent.self, provider: KoerperProvider()) { entry in
            KoerperView(entry: entry).widgetBackground().widgetURL(AppLink.page("training"))
        }
        .configurationDisplayName("Körpertraining")
        .description("Liegestütze & Co. mit einem Tipp eintragen und die letzten 7 Tage sehen.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}
