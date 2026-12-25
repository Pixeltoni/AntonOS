import AppIntents
import SwiftUI
import WidgetKit

/* ---------- Neue Widget-Arten: Cockpit, Tagesband, Jahr in Punkten, Ein Satz, Wasser, Tagebuch, Countdown-Kette ----------
   Alle lesen den Stand der App (`WidgetStore.load`); gerechnet wird er in src/lib/widgetday.ts und
   src/lib/widgets.ts. Look „Verlauf“ wie die übrigen Widgets. */

/// Wie `SnapshotProvider`, aber mit einem Bild je Viertelstunde: Jetzt-Marke, „Frei bis …“ und der
/// wechselnde Satz laufen so ohne die App weiter.
struct TaktProvider: TimelineProvider {
    func placeholder(in context: Context) -> SnapshotEntry { SnapshotEntry(date: Date(), snapshot: .preview) }

    func getSnapshot(in context: Context, completion: @escaping (SnapshotEntry) -> Void) {
        completion(Timelines.current(preview: context.isPreview))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<SnapshotEntry>) -> Void) {
        let now = Date()
        guard let snap = WidgetStore.load() else {
            completion(Timeline(entries: [SnapshotEntry(date: now, snapshot: .preview, empty: true)], policy: .after(now.addingTimeInterval(3600))))
            return
        }
        let end = now.addingTimeInterval(8 * 3600)
        let quarter: Double = 15 * 60
        var dates: [Date] = [now]
        var next = Date(timeIntervalSince1970: (now.timeIntervalSince1970 / quarter).rounded(.down) * quarter + quarter)
        while next < end {
            dates.append(next)
            next = next.addingTimeInterval(quarter)
        }
        // Dazu genau dann, wenn etwas beginnt oder endet
        for band in snap.bands ?? [] {
            for block in band.blocks { dates += [band.date(block.start), band.date(block.end)] }
        }
        let wanted = Array(Set(dates.filter { $0 >= now && $0 < end })).sorted()
        // Spätestens um Mitternacht neu laden: erst dann setzt `WidgetStore.load` die Tageswerte zurück
        let midnight = Calendar.current.date(byAdding: .day, value: 1, to: Calendar.current.startOfDay(for: now)) ?? end
        let reload = min(now.addingTimeInterval(6 * 3600), midnight.addingTimeInterval(1))
        completion(Timeline(entries: wanted.filter { $0 < reload }.map { SnapshotEntry(date: $0, snapshot: snap) }, policy: .after(reload)))
    }
}

/* ---------- Tagesband (dazu Tagesuhr und Freie Zeit am Sperrbildschirm) ---------- */

/// Was gerade läuft und was kommt – dieselbe Regel wie `planStatus` in src/lib/dayplan.ts
struct BandStatus {
    var band: WBand
    var minute: Int
    var current: WBandBlock?
    var next: WBandBlock?
    var tomorrow: WBandBlock?

    init(snapshot: Snapshot, now: Date) {
        let day = WidgetStore.dayString(now)
        let parts = Calendar.current.dateComponents([.hour, .minute], from: now)
        let minute = (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
        let bands = snapshot.bands ?? []
        let band = bands.first { $0.day == day } ?? WBand(day: day, blocks: [], focus: nil)
        self.band = band
        self.minute = minute
        self.current = band.blocks.filter { $0.start <= minute && $0.end > minute }.max { $0.end < $1.end }
        self.next = band.blocks.filter { $0.start > minute }.min { $0.start < $1.start }
        self.tomorrow = bands.first { $0.day > day }?.blocks.min { $0.start < $1.start }
    }

    var headline: String {
        if let current { return current.title }
        if let next { return "Frei bis \(Fmt.clock(next.start))" }
        return band.blocks.isEmpty ? "Heute ist frei" : "Frei für heute"
    }

    /// Kurz genug für den Sperrbildschirm
    var short: String {
        if let current { return "bis \(Fmt.clock(current.end))" }
        if let next { return "dann \(next.title)" }
        if let tomorrow { return "Morgen \(Fmt.clock(tomorrow.start)) \(tomorrow.title)" }
        return "Nichts mehr geplant"
    }

    var detail: String {
        var later = band.blocks.filter { $0.start > minute }.sorted { $0.start < $1.start }
        if let current {
            let end = "Bis \(Fmt.clock(current.end))"
            guard let first = later.first else { return end }
            return "\(end) · \(Fmt.clock(first.start)) \(first.title)"
        }
        guard !later.isEmpty else {
            return tomorrow.map { "Morgen \(Fmt.clock($0.start)) \($0.title)" } ?? "Nichts mehr geplant"
        }
        let first = later.removeFirst()
        guard let second = later.first else { return "Danach \(first.title)" }
        return "Danach \(first.title) · \(Fmt.clock(second.start)) \(second.title)"
    }

    /// Spanne für den Balken: laufender Block bzw. freie Zeit bis zum nächsten
    var span: ClosedRange<Date>? {
        if let current { return band.date(current.start)...band.date(current.end) }
        guard let next else { return nil }
        let before = band.blocks.filter { $0.end <= minute }.map(\.end).max()
        let from = before ?? (minute >= 6 * 60 ? 6 * 60 : 0)
        guard from < next.start else { return nil }
        return band.date(from)...band.date(next.start)
    }

    /// Ausschnitt des Bands: 8 bis 20 Uhr, bei früheren oder späteren Blöcken länger
    var range: (from: Int, to: Int) {
        let first = band.blocks.map(\.start).min() ?? 8 * 60
        let last = band.blocks.map(\.end).max() ?? 20 * 60
        return (min(8 * 60, first / 60 * 60), max(20 * 60, (last + 59) / 60 * 60))
    }
}

struct TagesbandView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SnapshotEntry

    var body: some View {
        let status = BandStatus(snapshot: entry.snapshot, now: entry.date)
        switch family {
        case .accessoryInline:
            Label(status.current == nil ? status.headline : "\(status.headline) \(status.short)", systemImage: "calendar.day.timeline.left")
        case .accessoryCircular:
            Tagesuhr(status: status)
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 2) {
                Text(status.headline).font(.headline).lineLimit(1).widgetAccentable()
                Text(status.short).font(.caption).lineLimit(1)
                if let span = status.span {
                    ProgressView(timerInterval: span, countsDown: true) { EmptyView() } currentValueLabel: { EmptyView() }
                        .progressViewStyle(.linear)
                        .tint(Color.primary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        default:
            if entry.empty {
                EmptyHint()
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(status.headline).bigNumber(20)
                        Spacer(minLength: 8)
                        Text(Fmt.dayMonth(entry.date)).font(.caption).foregroundStyle(.primary.opacity(0.85))
                    }
                    Spacer(minLength: 6)
                    BandBar(status: status).frame(height: 28)
                    BandHours(range: status.range).padding(.top, 5)
                    Spacer(minLength: 4)
                    Text(status.detail).font(.caption.weight(.medium)).lineLimit(1).minimumScaleFactor(0.8)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }
    }
}

/// Der Tag als Balken: Blöcke weiß, Vorschlag gestrichelt, jetzt gelb
private struct BandBar: View {
    let status: BandStatus

    var body: some View {
        let range = status.range
        let length = CGFloat(max(1, range.to - range.from))
        GeometryReader { geo in
            let unit = geo.size.width / length
            ZStack(alignment: .leading) {
                RoundedRectangle(cornerRadius: 8).fill(Color.white.opacity(0.18))
                if let focus = status.band.focus, focus.start >= status.minute, focus.end <= range.to {
                    RoundedRectangle(cornerRadius: 6)
                        .strokeBorder(Color.white, style: StrokeStyle(lineWidth: 1.5, dash: [4, 3]))
                        .frame(width: max(6, CGFloat(focus.end - focus.start) * unit))
                        .offset(x: CGFloat(focus.start - range.from) * unit)
                }
                ForEach(Array(status.band.blocks.enumerated()), id: \.offset) { _, block in
                    RoundedRectangle(cornerRadius: 6)
                        .fill(Color.white.opacity(block.end <= status.minute ? 0.45 : 0.92))
                        .frame(width: max(4, CGFloat(block.end - block.start) * unit - 1))
                        .offset(x: CGFloat(block.start - range.from) * unit)
                }
                if status.minute >= range.from && status.minute <= range.to {
                    Capsule()
                        .fill(Color(hex: "#FFE65A"))
                        .frame(width: 3, height: geo.size.height + 10)
                        .offset(x: min(CGFloat(status.minute - range.from) * unit, geo.size.width - 3))
                        .widgetAccentable()
                }
            }
        }
    }
}

private struct BandHours: View {
    let range: (from: Int, to: Int)

    var body: some View {
        HStack(spacing: 0) {
            ForEach(0..<5, id: \.self) { i in
                let minute = range.from + (range.to - range.from) * i / 4
                Text(minute % 60 == 0 ? "\(minute / 60)" : Fmt.clock(minute))
                    .font(.system(size: 10, weight: .medium, design: .rounded))
                    .foregroundStyle(.primary.opacity(0.8))
                if i < 4 { Spacer(minLength: 0) }
            }
        }
    }
}

/// Sperrbildschirm: 24-Stunden-Kreis, Mitternacht oben, Termine als Bögen, der Punkt ist jetzt
private struct Tagesuhr: View {
    let status: BandStatus

    var body: some View {
        let left = status.band.blocks.filter { $0.end > status.minute }.count
        ZStack {
            AccessoryWidgetBackground()
            GeometryReader { geo in
                let size = min(geo.size.width, geo.size.height)
                let radius = size / 2 - 7
                let angle = Double(status.minute) / 1440 * 2 * Double.pi - Double.pi / 2
                ZStack {
                    Circle().stroke(Color.primary.opacity(0.25), lineWidth: 5).padding(7)
                    ForEach(Array(status.band.blocks.enumerated()), id: \.offset) { _, block in
                        Circle()
                            .trim(from: CGFloat(block.start) / 1440, to: CGFloat(min(block.end, 1440)) / 1440)
                            .stroke(Color.primary, lineWidth: 5)
                            .rotationEffect(.degrees(-90))
                            .padding(7)
                    }
                    Circle()
                        .fill(Color.primary)
                        .frame(width: 10, height: 10)
                        .offset(x: radius * CGFloat(cos(angle)), y: radius * CGFloat(sin(angle)))
                        .widgetAccentable()
                    VStack(spacing: -2) {
                        Text("\(left)").font(.system(size: 18, weight: .bold, design: .rounded))
                        Text("offen").font(.system(size: 8, weight: .semibold))
                    }
                }
                .frame(width: geo.size.width, height: geo.size.height)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Noch \(left) Einträge heute")
    }
}

struct TagesbandWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSTagesband", provider: TaktProvider()) { entry in
            TagesbandView(entry: entry).widgetBackground(.kalender).widgetURL(AppLink.page("heute"))
        }
        .configurationDisplayName("Tagesband")
        .description("Dein Tag als Band mit Jetzt-Marke. Am Sperrbildschirm als 24-Stunden-Uhr oder „Frei bis …“.")
        .supportedFamilies([.systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

/* ---------- Cockpit ---------- */

private struct CockpitTile<Content: View>: View {
    let page: String
    @ViewBuilder var content: Content

    var body: some View {
        Link(destination: AppLink.page(page)) {
            content
                .padding(.horizontal, 12)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
                .background(Color.white.opacity(0.16), in: RoundedRectangle(cornerRadius: 16))
        }
    }
}

private struct CockpitNumber: View {
    let label: String
    let value: String
    let detail: String

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(label).font(.system(size: 11, weight: .medium)).foregroundStyle(.primary.opacity(0.85))
            Text(value).bigNumber(25)
            Text(detail).font(.system(size: 11, weight: .medium)).foregroundStyle(.primary.opacity(0.85))
        }
        .lineLimit(1)
    }
}

struct CockpitView: View {
    let entry: SnapshotEntry

    private var ringShare: Double {
        let rings = entry.snapshot.rings
        guard !rings.isEmpty else { return 0 }
        return rings.map { min(max($0.share, 0), 1) }.reduce(0, +) / Double(rings.count)
    }

    var body: some View {
        let snap = entry.snapshot
        if entry.empty {
            EmptyHint()
        } else {
            VStack(alignment: .leading, spacing: 12) {
                VStack(spacing: 8) {
                    HStack(spacing: 8) {
                        CockpitTile(page: "gewohnheiten") {
                            HStack(spacing: 10) {
                                ZStack {
                                    Circle().stroke(Color.white.opacity(0.28), lineWidth: 7)
                                    Circle()
                                        .trim(from: 0, to: CGFloat(ringShare))
                                        .stroke(Color.white, style: StrokeStyle(lineWidth: 7, lineCap: .round))
                                        .rotationEffect(.degrees(-90))
                                }
                                .frame(width: 42, height: 42)
                                VStack(alignment: .leading, spacing: 0) {
                                    Text("\(Int((ringShare * 100).rounded())) %").bigNumber(20)
                                    Text("Ringe").font(.system(size: 11, weight: .medium)).foregroundStyle(.primary.opacity(0.85))
                                }
                            }
                        }
                        CockpitTile(page: "wecker") { alarm(snap) }
                    }
                    HStack(spacing: 8) {
                        CockpitTile(page: "kalender") { event(snap) }
                        if let budget = snap.budget, snap.moneyLocked != true {
                            CockpitTile(page: "finanzen") {
                                CockpitNumber(label: budget.budget > 0 ? "Noch frei" : "Saldo", value: Fmt.money(budget.available), detail: budget.budget > 0 ? "\(Fmt.money(budget.perDay)) pro Tag" : budget.month)
                            }
                        } else {
                            CockpitTile(page: "gewohnheiten") {
                                CockpitNumber(label: "Gewohnheiten", value: "\(snap.habitsDone)/\(snap.habits.count)", detail: "heute erledigt")
                            }
                        }
                    }
                }
                .frame(height: 176)
                VStack(alignment: .leading, spacing: 11) {
                    ForEach(snap.tasks.prefix(4), id: \.id) { TaskRow(task: $0) }
                    if snap.tasks.isEmpty {
                        Text("Keine Aufgaben für heute").font(.caption).foregroundStyle(.primary.opacity(0.85))
                    }
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }

    private func alarm(_ snap: Snapshot) -> CockpitNumber {
        guard let ring = snap.alarm?.next(after: entry.date) else {
            return CockpitNumber(label: "Wecker", value: "Aus", detail: "Tippen zum Stellen")
        }
        let hours = Int((ring.date.timeIntervalSince(entry.date) / 3600).rounded())
        return CockpitNumber(label: "Wecker", value: Fmt.time(ring.date), detail: hours < 1 ? "gleich" : hours < 24 ? "in \(hours) Std." : Fmt.dayLabel(ring.date, now: entry.date))
    }

    private func event(_ snap: Snapshot) -> CockpitNumber {
        let status = BandStatus(snapshot: snap, now: entry.date)
        if let current = status.current { return CockpitNumber(label: "Gerade", value: "bis \(Fmt.clock(current.end))", detail: current.title) }
        if let next = status.next { return CockpitNumber(label: "Als Nächstes", value: Fmt.clock(next.start), detail: next.title) }
        if let tomorrow = status.tomorrow { return CockpitNumber(label: "Morgen", value: Fmt.clock(tomorrow.start), detail: tomorrow.title) }
        return CockpitNumber(label: "Als Nächstes", value: "Frei", detail: "Nichts geplant")
    }
}

struct CockpitWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSCockpit", provider: TaktProvider()) { entry in
            CockpitView(entry: entry).widgetBackground(.gruen).widgetURL(AppLink.page("heute"))
        }
        .configurationDisplayName("Cockpit")
        .description("Ringe, Wecker, nächster Termin, Budget und Aufgaben zum Abhaken in einem Widget.")
        .supportedFamilies([.systemLarge])
    }
}

/* ---------- Jahr in Punkten ---------- */

struct HabitEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Gewohnheit"
    static let defaultQuery = HabitQuery()

    let id: String
    let name: String

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

struct HabitQuery: EntityQuery {
    private func all() -> [HabitEntity] {
        (WidgetStore.load()?.habits ?? []).map { HabitEntity(id: $0.id, name: $0.name) }
    }

    func entities(for identifiers: [String]) async throws -> [HabitEntity] {
        all().filter { identifiers.contains($0.id) }
    }

    func suggestedEntities() async throws -> [HabitEntity] { all() }
}

struct JahrConfigIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Jahr in Punkten"
    static let description = IntentDescription("Welche Gewohnheit gezeigt wird. Ohne Auswahl die mit der längsten Serie.")

    @Parameter(title: "Gewohnheit") var habit: HabitEntity?

    init() {}
}

struct JahrEntry: TimelineEntry {
    let date: Date
    let snapshot: Snapshot
    var empty = false
    var habitID: String? = nil

    var habit: WHabit? {
        if let habitID, let chosen = snapshot.habits.first(where: { $0.id == habitID }) { return chosen }
        return snapshot.bestHabit ?? snapshot.habits.first
    }
}

struct JahrProvider: AppIntentTimelineProvider {
    private func entry(preview: Bool, id: String?) -> JahrEntry {
        if preview { return JahrEntry(date: Date(), snapshot: .preview) }
        guard let snap = WidgetStore.load() else { return JahrEntry(date: Date(), snapshot: .preview, empty: true) }
        return JahrEntry(date: Date(), snapshot: snap, habitID: id)
    }

    func placeholder(in context: Context) -> JahrEntry { JahrEntry(date: Date(), snapshot: .preview) }

    func snapshot(for configuration: JahrConfigIntent, in context: Context) async -> JahrEntry {
        entry(preview: context.isPreview, id: configuration.habit?.id)
    }

    func timeline(for configuration: JahrConfigIntent, in context: Context) async -> Timeline<JahrEntry> {
        let now = Date()
        let midnight = Calendar.current.date(byAdding: .day, value: 1, to: Calendar.current.startOfDay(for: now)) ?? now.addingTimeInterval(3600)
        return Timeline(entries: [entry(preview: false, id: configuration.habit?.id)], policy: .after(midnight.addingTimeInterval(5)))
    }
}

private enum YearDot {
    /// „1“ erledigt, „0“ ausgelassen, alles andere (vor dem Start, Zukunft) kaum sichtbar
    static func opacity(_ state: Character) -> Double {
        switch state {
        case "1": return 1
        case "0": return 0.32
        default: return 0.14
        }
    }
}

/// Letzte 20 Wochen, jede Spalte eine Woche (Montag oben)
private struct WeeksGrid: View {
    let days: [Character]
    let now: Date

    var body: some View {
        // Montag = 0
        let weekday = (Calendar.current.component(.weekday, from: now) + 5) % 7
        Canvas { context, size in
            let pitch = min(size.width / 20, size.height / 7)
            let left = (size.width - pitch * 20) / 2
            let top = (size.height - pitch * 7) / 2
            for column in 0..<20 {
                for row in 0..<7 {
                    let back = (19 - column) * 7 + weekday - row
                    let index = days.count - 1 - back
                    let state: Character = back >= 0 && index >= 0 ? days[index] : " "
                    let rect = CGRect(x: left + CGFloat(column) * pitch, y: top + CGFloat(row) * pitch, width: pitch * 0.72, height: pitch * 0.72)
                    context.fill(Path(ellipseIn: rect), with: .color(Color.white.opacity(YearDot.opacity(state))))
                }
            }
        }
    }
}

/// Die letzten 12 Monate, jede Zeile ein Monat
private struct MonthsGrid: View {
    let days: [Character]
    let now: Date

    private struct Row: Identifiable {
        let id: Int
        let name: String
        let states: [Character]
    }

    private var rows: [Row] {
        let cal = Calendar.current
        let today = cal.startOfDay(for: now)
        guard let month = cal.date(from: cal.dateComponents([.year, .month], from: today)) else { return [] }
        let format = DateFormatter()
        format.locale = Fmt.de
        format.dateFormat = "LLL"
        return (0..<12).compactMap { i in
            guard let start = cal.date(byAdding: .month, value: i - 11, to: month), let length = cal.range(of: .day, in: .month, for: start)?.count else { return nil }
            let offset = cal.dateComponents([.day], from: start, to: today).day ?? 0
            let states: [Character] = (0..<length).map { day in
                let back = offset - day
                let index = days.count - 1 - back
                return back >= 0 && index >= 0 ? days[index] : " "
            }
            return Row(id: i, name: String(format.string(from: start).prefix(3)), states: states)
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            ForEach(rows) { row in
                HStack(spacing: 6) {
                    Text(row.name)
                        .font(.system(size: 10, weight: .semibold, design: .rounded))
                        .foregroundStyle(.primary.opacity(0.85))
                        .frame(width: 26, alignment: .leading)
                    Canvas { context, size in
                        let pitch = size.width / 31
                        let dot = min(pitch * 0.78, size.height)
                        for (i, state) in row.states.enumerated() {
                            let rect = CGRect(x: CGFloat(i) * pitch, y: (size.height - dot) / 2, width: dot, height: dot)
                            context.fill(Path(ellipseIn: rect), with: .color(Color.white.opacity(YearDot.opacity(state))))
                        }
                    }
                }
                .frame(maxHeight: .infinity)
            }
        }
    }
}

struct JahrView: View {
    @Environment(\.widgetFamily) private var family
    let entry: JahrEntry

    var body: some View {
        if entry.empty {
            EmptyHint()
        } else if let habit = entry.habit {
            let days = Array(entry.snapshot.habitYears?.first { $0.id == habit.id }?.days ?? "")
            if family == .systemLarge {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text("\(habit.streak)").bigNumber(40)
                        Text(habit.streak == 1 ? "Tag am Stück" : "Tage am Stück").font(.subheadline.weight(.semibold))
                        Spacer(minLength: 0)
                        Text(habit.name).font(.system(.subheadline, design: .rounded, weight: .bold)).lineLimit(1)
                    }
                    MonthsGrid(days: days, now: entry.date)
                    Text("\(days.filter { $0 == "1" }.count) Tage geschafft in den letzten 12 Monaten")
                        .font(.caption).foregroundStyle(.primary.opacity(0.85))
                }
            } else {
                HStack(spacing: 14) {
                    VStack(alignment: .leading, spacing: 0) {
                        Text(habit.name).font(.system(size: 13, weight: .bold, design: .rounded)).lineLimit(2)
                        Text("\(habit.streak)").bigNumber(40)
                        Text(habit.streak == 1 ? "Tag am Stück" : "Tage am Stück").font(.system(size: 12, weight: .medium)).foregroundStyle(.primary.opacity(0.9))
                    }
                    .frame(width: 84, alignment: .leading)
                    WeeksGrid(days: days, now: entry.date)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        } else {
            VStack(alignment: .leading, spacing: 3) {
                Text("Noch keine Gewohnheiten").font(.caption.weight(.semibold))
                Text("In Daywerk anlegen, dann füllt sich hier das Jahr.").font(.caption2).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }
}

struct JahrWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "AntonOSJahr", intent: JahrConfigIntent.self, provider: JahrProvider()) { entry in
            JahrView(entry: entry).widgetBackground(.gewohnheit).widgetURL(AppLink.page("gewohnheiten"))
        }
        .configurationDisplayName("Jahr in Punkten")
        .description("Eine Gewohnheit, jeder Tag ein Punkt: mittel 20 Wochen, groß das ganze Jahr. Lange drücken zum Auswählen.")
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}

/* ---------- Ein Satz ---------- */

/// Sätze, die gerade passen; jede halbe Stunde kommt der nächste dran
struct Satz {
    var text: String
    var icon: String
    var page: String
    /// Statt des Symbols die Punkte der Gewohnheiten
    var habits = false

    static func all(_ snap: Snapshot, now: Date) -> [Satz] {
        var out: [Satz] = []
        let open = snap.habits.count - snap.habitsDone
        if !snap.habits.isEmpty {
            if open == 0 {
                out.append(Satz(text: "Alle Gewohnheiten geschafft. Stark.", icon: "checkmark", page: "gewohnheiten", habits: true))
            } else {
                out.append(Satz(text: "Noch \(open) \(open == 1 ? "Gewohnheit" : "Gewohnheiten"), dann ist heute voll.", icon: "checkmark", page: "gewohnheiten", habits: true))
            }
        }
        let status = BandStatus(snapshot: snap, now: now)
        if let current = status.current {
            out.append(Satz(text: "\(current.title) läuft noch bis \(Fmt.clock(current.end)).", icon: "calendar", page: "heute"))
        } else if let next = status.next {
            out.append(Satz(text: "Frei bis \(Fmt.clock(next.start)), dann \(next.title).", icon: "calendar", page: "heute"))
        } else if let tomorrow = status.tomorrow {
            out.append(Satz(text: "Morgen geht es um \(Fmt.clock(tomorrow.start)) los: \(tomorrow.title).", icon: "calendar", page: "kalender"))
        }
        if snap.tasksOpen > 0 {
            out.append(Satz(text: snap.tasksOpen == 1 ? "Eine Aufgabe steht heute noch offen." : "\(snap.tasksOpen) Aufgaben stehen heute noch offen.", icon: "checklist", page: "aufgaben"))
        }
        if let budget = snap.budget, budget.budget > 0, snap.moneyLocked != true {
            out.append(Satz(text: budget.available > 0 ? "Bis Monatsende bleiben \(Fmt.money(budget.perDay)) am Tag." : "Das Budget für \(budget.month) ist aufgebraucht.", icon: "eurosign", page: "finanzen"))
        }
        if let exam = snap.exam, let days = WidgetStore.daysUntil(exam.date, from: now), days >= 0, days <= 60 {
            out.append(Satz(text: days == 0 ? "Heute ist \(exam.title). Viel Erfolg!" : "Noch \(days) \(days == 1 ? "Tag" : "Tage") bis \(exam.title).", icon: "graduationcap.fill", page: "pruefungen"))
        }
        if out.isEmpty { out.append(Satz(text: "Heute steht nichts an. Genieß den Tag.", icon: "sun.max.fill", page: "heute")) }
        return out
    }

    static func current(_ snap: Snapshot, now: Date) -> Satz {
        let list = all(snap, now: now)
        return list[Int(now.timeIntervalSince1970 / 1800) % list.count]
    }
}

struct SatzView: View {
    let entry: SnapshotEntry
    let satz: Satz

    var body: some View {
        if entry.empty {
            EmptyHint()
        } else {
            VStack(alignment: .leading, spacing: 8) {
                Text(satz.text)
                    .font(.system(size: 19, weight: .heavy, design: .rounded))
                    .lineSpacing(1)
                    .minimumScaleFactor(0.6)
                    .widgetAccentable()
                Spacer(minLength: 0)
                if satz.habits {
                    HStack(spacing: 5) {
                        ForEach(entry.snapshot.habits.sorted { $0.done && !$1.done }.prefix(6), id: \.id) { habit in
                            if habit.done {
                                Circle().fill(Color.white).frame(width: 16, height: 16)
                            } else {
                                Circle().strokeBorder(Color.white, lineWidth: 2).frame(width: 16, height: 16)
                            }
                        }
                    }
                } else {
                    Image(systemName: satz.icon).font(.system(size: 16, weight: .bold)).foregroundStyle(.primary.opacity(0.9))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }
}

struct SatzWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSSatz", provider: TaktProvider()) { entry in
            let satz = Satz.current(entry.snapshot, now: entry.date)
            SatzView(entry: entry, satz: satz).widgetBackground(.ringe).widgetURL(AppLink.page(satz.page))
        }
        .configurationDisplayName("Ein Satz")
        .description("Statt Zahlen ein Satz, der über den Tag wechselt: Gewohnheiten, Termin, Aufgaben, Budget, Prüfung.")
        .supportedFamilies([.systemSmall])
    }
}

/* ---------- Wasser ---------- */

/// Glas, das sich nach unten verjüngt
private struct GlassShape: Shape {
    /// Füllhöhe 0…1 (1 = ganzes Glas)
    var level: CGFloat = 1

    func path(in rect: CGRect) -> Path {
        let taper = rect.width * 0.14
        let y = rect.maxY - rect.height * level
        // Oben am Rand, unten um `taper` eingerückt
        let inset = taper * (1 - level)
        var path = Path()
        path.move(to: CGPoint(x: rect.minX + inset, y: y))
        path.addLine(to: CGPoint(x: rect.maxX - inset, y: y))
        path.addLine(to: CGPoint(x: rect.maxX - taper, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX + taper, y: rect.maxY))
        path.closeSubpath()
        return path
    }
}

struct WasserView: View {
    let entry: SnapshotEntry

    var body: some View {
        if entry.empty {
            EmptyHint()
        } else {
            let water = entry.snapshot.water ?? WWater(habitId: "", perUnit: 1, ml: 0, goal: 2000, step: 250)
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .bottom, spacing: 10) {
                    ZStack {
                        GlassShape(level: CGFloat(water.share)).fill(Color.white)
                        GlassShape().stroke(Color.white, style: StrokeStyle(lineWidth: 2.5, lineJoin: .round))
                    }
                    .frame(width: 34, height: 50)
                    .padding(2)
                    VStack(alignment: .leading, spacing: 0) {
                        Text("\(Fmt.number(water.ml / 1000)) l").bigNumber(27)
                        Text(water.ml >= water.goal && water.goal > 0 ? "Ziel geschafft" : "von \(Fmt.number(water.goal / 1000)) l")
                            .font(.caption2.weight(.medium)).foregroundStyle(.primary.opacity(0.9)).lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
                HStack(spacing: 6) {
                    if water.ml > 0 {
                        Button(intent: water.intent(by: -water.step)) {
                            Image(systemName: "minus")
                                .font(.system(size: 13, weight: .bold))
                                .frame(width: 34, height: 36)
                                .background(Color.white.opacity(0.22), in: Capsule())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("\(Int(water.step)) Milliliter weniger")
                    }
                    Button(intent: water.intent(by: water.step)) {
                        Text("+\(Int(water.step)) ml")
                            .font(.system(size: 14, weight: .heavy, design: .rounded))
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                            .foregroundStyle(Color(hex: "#1B7FBD"))
                            .padding(.horizontal, 6)
                            .frame(maxWidth: .infinity)
                            .frame(height: 36)
                            .background(Color.white, in: Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(Int(water.step)) Milliliter Wasser eintragen")
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }
}

struct WasserWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSWasser", provider: SnapshotProvider(stack: .water)) { entry in
            WasserView(entry: entry).widgetBackground(.haustier).widgetURL(AppLink.page("essen"))
        }
        .configurationDisplayName("Wasser")
        .description("Ein Tipp, ein Glas. Zählt bei Essen und für die Wasser-Gewohnheit.")
        .supportedFamilies([.systemSmall])
    }
}

/* ---------- Tagebuch ---------- */

struct TagebuchView: View {
    let entry: SnapshotEntry

    /// Vormittags gestern, ab Mittag heute vor einem Jahr – fehlt eins davon, den ganzen Tag das andere
    private var pick: (label: String, day: WJournalDay)? {
        let cal = Calendar.current
        let days = entry.snapshot.journal?.days ?? []
        func find(_ date: Date?) -> WJournalDay? {
            guard let date else { return nil }
            let key = WidgetStore.dayString(date)
            return days.first { $0.date == key }
        }
        let yesterday = find(cal.date(byAdding: .day, value: -1, to: entry.date)).map { ("Gestern", $0) }
        let lastYear = find(cal.date(byAdding: .year, value: -1, to: entry.date)).map { ("Vor einem Jahr", $0) }
        return cal.component(.hour, from: entry.date) < 12 ? yesterday ?? lastYear : lastYear ?? yesterday
    }

    var body: some View {
        if entry.empty {
            EmptyHint()
        } else if entry.snapshot.journal?.locked == true {
            VStack(alignment: .leading, spacing: 6) {
                Caption(text: "Tagebuch", icon: "lock.fill")
                Spacer(minLength: 0)
                Text("Mit Face ID gesperrt").font(.subheadline.weight(.bold))
                Text("Tippen zum Öffnen").font(.caption2).foregroundStyle(.primary.opacity(0.85))
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        } else if let pick {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Caption(text: pick.label)
                    Spacer(minLength: 0)
                    if pick.day.starred { Image(systemName: "star.fill").font(.system(size: 12)) }
                }
                Text(pick.day.text.isEmpty ? "Kein Satz zu diesem Tag" : pick.day.text)
                    .font(.system(size: 15, weight: .bold, design: .rounded))
                    .minimumScaleFactor(0.75)
                Spacer(minLength: 0)
                if !pick.day.facts.isEmpty {
                    Text(pick.day.facts).font(.system(size: 11, weight: .medium)).foregroundStyle(.primary.opacity(0.9)).lineLimit(2)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        } else {
            VStack(alignment: .leading, spacing: 6) {
                Caption(text: "Tagebuch", icon: "book.fill")
                Spacer(minLength: 0)
                Text("Wie war dein Tag?").font(.subheadline.weight(.bold))
                Text("Ein Satz genügt, morgen steht er hier.").font(.caption2).foregroundStyle(.primary.opacity(0.85))
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }
}

struct TagebuchWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSTagebuch", provider: TaktProvider()) { entry in
            TagebuchView(entry: entry).widgetBackground(.lernen).widgetURL(AppLink.page("tagebuch"))
        }
        .configurationDisplayName("Tagebuch")
        .description("Dein Satz von gestern, ab Mittag der von heute vor einem Jahr.")
        .supportedFamilies([.systemSmall])
    }
}

/* ---------- Countdown-Kette ---------- */

struct KetteView: View {
    let entry: SnapshotEntry

    /// Ein Strich je Tag bis zur Prüfung, mindestens 30, höchstens 60
    private func chain(until exam: Date, days: Int) -> [Double] {
        let total = min(max(days, 30), 60)
        let learned = Set(entry.snapshot.examLearned ?? [])
        let today = WidgetStore.dayString(entry.date)
        return (0..<total).map { i in
            guard let date = Calendar.current.date(byAdding: .day, value: i - total, to: exam) else { return 0.35 }
            let key = WidgetStore.dayString(date)
            if learned.contains(key) { return 1 }
            // Vergangen ohne Lernen: fast leer; heute: halb hell; kommt noch: matt
            return key < today ? 0.14 : key == today ? 0.6 : 0.35
        }
    }

    var body: some View {
        if entry.empty {
            EmptyHint()
        } else if let exam = entry.snapshot.exam, let date = WidgetStore.date(fromDay: exam.date), let days = WidgetStore.daysUntil(exam.date, from: entry.date), days >= 0 {
            let bars = chain(until: date, days: days)
            VStack(alignment: .leading, spacing: 0) {
                Caption(text: exam.title)
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(days == 0 ? "Heute" : "\(days)").bigNumber(days == 0 ? 30 : 42)
                    if days > 0 { Text(days == 1 ? "Tag" : "Tage").font(.subheadline.weight(.semibold)) }
                }
                Spacer(minLength: 4)
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 3), count: 10), spacing: 3) {
                    ForEach(Array(bars.enumerated()), id: \.offset) { _, opacity in
                        RoundedRectangle(cornerRadius: 2)
                            .fill(Color.white.opacity(opacity))
                            .frame(height: bars.count > 40 ? 6 : 10)
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(days == 0 ? "\(exam.title) ist heute" : "\(exam.title) in \(days) Tagen")
        } else {
            VStack(alignment: .leading, spacing: 6) {
                Caption(text: "Countdown-Kette", icon: "graduationcap.fill")
                Spacer(minLength: 0)
                Text("Keine Prüfung geplant").font(.subheadline.weight(.bold))
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }
}

struct KetteWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSKette", provider: SnapshotProvider()) { entry in
            KetteView(entry: entry).widgetBackground(.rauchen).widgetURL(AppLink.page("pruefungen"))
        }
        .configurationDisplayName("Countdown-Kette")
        .description("Jeder Strich ein Tag bis zur nächsten Prüfung. Tage, an denen du gelernt hast, leuchten.")
        .supportedFamilies([.systemSmall])
    }
}
