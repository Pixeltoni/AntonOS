import AppIntents
import SwiftUI
import WidgetKit

/* ---------- Neue Widget-Arten: Cockpit, Tagesband, Jahr in Punkten, Ein Satz, Wasser, Tagebuch, Countdown-Kette ----------
   Alle lesen den Stand der App (`WidgetStore.load`); gerechnet wird er in src/lib/widgetday.ts und
   src/lib/widgets.ts. Look „Pur“, Bausteine in AntonOSWidgets.swift. */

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
        // … oder ein Wecker klingelt
        dates += snap.changes(after: now)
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

    /// Für die Zeile über der Uhr
    var headline: String {
        if let current { return current.title }
        if let next { return "Frei bis \(Fmt.clock(next.start))" }
        return band.blocks.isEmpty ? "Heute ist frei" : "Frei für heute"
    }

    /// Was noch kommt, der Reihe nach
    private var later: [WBandBlock] { band.blocks.filter { $0.start > minute }.sorted { $0.start < $1.start } }

    /// Erst was ist: „Frei bis 12:30.“ oder „Analysis II bis 11:45.“
    var first: String {
        guard let current else { return "\(headline)." }
        return "\(current.title) bis \(Fmt.clock(current.end))."
    }

    /// Dann, was kommt: „Dann Mensa mit Lea.“
    var rest: String {
        if let next { return "Dann \(next.title)." }
        if let tomorrow { return "Morgen um \(Fmt.clock(tomorrow.start)) \(tomorrow.title)." }
        return current == nil ? "Nichts mehr geplant." : "Dann ist frei."
    }

    /// Mit dem übernächsten Eintrag: „Dann Mensa, um 14:00 Tutorium.“
    var restLong: String {
        let list = later
        guard list.count > 1 else { return rest }
        return "Dann \(list[0].title), um \(Fmt.clock(list[1].start)) \(list[1].title)."
    }

    /// Ausschnitt des Bogens: 7 bis 23 Uhr, bei früheren oder späteren Blöcken länger
    var range: (from: Int, to: Int) {
        let first = band.blocks.map(\.start).min() ?? 7 * 60
        let last = band.blocks.map(\.end).max() ?? 23 * 60
        return (min(7 * 60, first / 60 * 60), max(23 * 60, (last + 59) / 60 * 60))
    }

    /// Stelle auf dem Bogen, 0…1
    private func place(_ minute: Int) -> Double {
        let range = self.range
        return min(max(Double(minute - range.from) / Double(max(1, range.to - range.from)), 0), 1)
    }

    var now: Double { place(minute) }

    var strokes: [PurBogen.Strich] {
        var out = band.blocks.map { PurBogen.Strich(from: place($0.start), to: place($0.end), past: $0.end <= minute) }
        if let focus = band.focus, focus.start >= minute {
            out.append(PurBogen.Strich(from: place(focus.start), to: place(focus.end), idea: true))
        }
        return out
    }
}

/// Bogen mit den Uhrzeiten an beiden Enden
struct TagesbogenView: View {
    let status: BandStatus
    var height: CGFloat = 56

    var body: some View {
        VStack(spacing: 1) {
            PurBogen(strokes: status.strokes, now: status.now).frame(height: height)
            HStack {
                Text(Fmt.clock(status.range.from))
                Spacer()
                Text(Fmt.clock(status.range.to))
            }
            .font(.system(size: 11).monospacedDigit())
            .foregroundStyle(Pur.muted)
        }
    }
}

struct TagesbandView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SnapshotEntry

    var body: some View {
        let status = BandStatus(snapshot: entry.snapshot, now: entry.date)
        switch family {
        case .accessoryInline:
            Text(String(status.first.dropLast()))
        case .accessoryCircular:
            Tagesuhr(status: status)
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Text(String(status.first.dropLast())).font(.system(size: 16, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.75)
                Leise(String(status.rest.dropLast()), size: 14)
                PurBogen(strokes: status.strokes, now: status.now, dot: 8, line: 3.5).frame(height: 22)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        default:
            if entry.empty {
                EmptyHint()
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    TagesbogenView(status: status)
                    Spacer(minLength: 4)
                    PurSatz(status.first, status.restLong, size: 18)
                }
                .purFrame()
            }
        }
    }
}

/// Sperrbildschirm: 24-Stunden-Kreis, Mitternacht oben, Termine als Bögen, der Punkt ist jetzt
private struct Tagesuhr: View {
    let status: BandStatus

    var body: some View {
        let left = status.band.blocks.filter { $0.end > status.minute }.count
        GeometryReader { geo in
            let size = min(geo.size.width, geo.size.height)
            let radius = size / 2 - 6
            let angle = Double(status.minute) / 1440 * 2 * Double.pi - Double.pi / 2
            ZStack {
                Circle().stroke(Pur.line, lineWidth: 3).padding(6)
                ForEach(Array(status.band.blocks.enumerated()), id: \.offset) { _, block in
                    Circle()
                        .trim(from: CGFloat(block.start) / 1440, to: CGFloat(min(block.end, 1440)) / 1440)
                        .stroke(block.end <= status.minute ? Pur.faint : Color.primary, lineWidth: 5)
                        .rotationEffect(.degrees(-90))
                        .padding(6)
                }
                Punkt(size: 10).offset(x: radius * CGFloat(cos(angle)), y: radius * CGFloat(sin(angle)))
                Text("\(left)").font(.system(size: 20, weight: .semibold))
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Noch \(left) Einträge heute")
    }
}

struct TagesbandWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSTagesband", provider: TaktProvider()) { entry in
            TagesbandView(entry: entry).widgetBackground().widgetURL(AppLink.page("heute"))
        }
        .configurationDisplayName("Tagesbogen")
        .description("Dein Tag als Bogen, der Punkt ist jetzt. Am Sperrbildschirm als 24-Stunden-Uhr oder „Frei bis …“.")
        .supportedFamilies([.systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

/* ---------- Cockpit ---------- */

/// Kennzahl: leises Wort, große Zahl, leise Zeile. Antippen öffnet die Seite.
struct PurKennzahl: View {
    let page: String
    let label: String
    let value: String
    var detail = ""
    var size: CGFloat = 26

    var body: some View {
        Link(destination: AppLink.page(page)) {
            VStack(alignment: .leading, spacing: 0) {
                Leise(label, size: size > 20 ? 12.5 : 11.5)
                Text(value).bigNumber(size)
                if !detail.isEmpty { Leise(detail, size: 12.5) }
            }
            // Links färben Text sonst blau
            .foregroundStyle(Color.primary)
            .contentShape(Rectangle())
        }
    }
}

extension Snapshot {
    /// Durchschnitt aller Ringe
    var ringShare: Double {
        guard !rings.isEmpty else { return 0 }
        return rings.map { min(max($0.share, 0), 1) }.reduce(0, +) / Double(rings.count)
    }
}

struct CockpitView: View {
    let entry: SnapshotEntry

    var body: some View {
        let snap = entry.snapshot
        if entry.empty {
            EmptyHint()
        } else {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 14) {
                    cell(alarm(snap))
                    Haarlinie(vertical: true)
                    cell(event(snap))
                }
                .frame(height: 74, alignment: .top)
                Haarlinie()
                HStack(spacing: 14) {
                    cell(money(snap))
                    Haarlinie(vertical: true)
                    cell(rings(snap))
                }
                .frame(height: 84)
                Haarlinie()
                if snap.tasks.isEmpty {
                    PurSatz("Keine Aufgaben für heute.", size: 17).padding(.top, 14)
                    Spacer(minLength: 0)
                } else {
                    PurListe(items: snap.tasks.prefix(4), maxRow: 42) { TaskRow(task: $0) }.padding(.top, 5)
                    Spacer(minLength: 0)
                }
            }
            .purFrame()
        }
    }

    private func cell(_ zahl: PurKennzahl) -> some View {
        zahl.frame(maxWidth: .infinity, alignment: .leading)
    }

    private func alarm(_ snap: Snapshot) -> PurKennzahl {
        guard let ring = snap.alarm?.next(after: entry.date) else {
            return PurKennzahl(page: "wecker", label: "Wecker", value: "Aus", detail: "Antippen stellt einen")
        }
        let hours = Int((ring.date.timeIntervalSince(entry.date) / 3600).rounded())
        return PurKennzahl(page: "wecker", label: "Wecker", value: Fmt.time(ring.date), detail: hours < 1 ? "gleich" : hours < 24 ? "in \(hours) Std." : Fmt.dayLabel(ring.date, now: entry.date))
    }

    private func event(_ snap: Snapshot) -> PurKennzahl {
        let status = BandStatus(snapshot: snap, now: entry.date)
        if let current = status.current { return PurKennzahl(page: "kalender", label: "Jetzt bis", value: Fmt.clock(current.end), detail: current.title) }
        if let next = status.next { return PurKennzahl(page: "kalender", label: "Als Nächstes", value: Fmt.clock(next.start), detail: next.title) }
        if let tomorrow = status.tomorrow { return PurKennzahl(page: "kalender", label: "Morgen", value: Fmt.clock(tomorrow.start), detail: tomorrow.title) }
        return PurKennzahl(page: "kalender", label: "Als Nächstes", value: "Frei", detail: "Nichts geplant")
    }

    private func money(_ snap: Snapshot) -> PurKennzahl {
        if let budget = snap.budget, snap.moneyLocked != true {
            return PurKennzahl(page: "finanzen", label: budget.budget > 0 ? "Übrig" : "Saldo", value: Fmt.money(budget.available), detail: budget.budget > 0 ? "\(Fmt.money(budget.perDay)) am Tag" : budget.month)
        }
        return PurKennzahl(page: "gewohnheiten", label: "Gewohnheiten", value: "\(snap.habitsDone) von \(snap.habits.count)", detail: "heute erledigt")
    }

    private func rings(_ snap: Snapshot) -> PurKennzahl {
        let open = snap.rings.first { $0.share < 1 }
        return PurKennzahl(page: "gewohnheiten", label: "Ringe", value: "\(Int((snap.ringShare * 100).rounded())) %", detail: snap.ringsClosed ? "alle zu" : open.map { "\($0.label) fehlt noch" } ?? "")
    }
}

struct CockpitWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSCockpit", provider: TaktProvider()) { entry in
            CockpitView(entry: entry).widgetBackground().widgetURL(AppLink.page("heute"))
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

/// Ein Tag als Punkt: voll = erledigt, hell = ausgelassen, kaum sichtbar = vor dem Start oder Zukunft, orange = heute
private func drawDay(_ context: GraphicsContext, _ rect: CGRect, _ state: Character, today: Bool) {
    if today {
        // Heute noch offen: nur der Rand
        if state == "1" {
            context.fill(Path(ellipseIn: rect), with: .color(Pur.dot))
        } else {
            context.stroke(Path(ellipseIn: rect.insetBy(dx: 0.75, dy: 0.75)), with: .color(Pur.dot), lineWidth: 1.5)
        }
        return
    }
    let color: Color = state == "1" ? Color.primary : state == "0" ? Pur.line : Pur.fill
    context.fill(Path(ellipseIn: rect), with: .color(color))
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
            let left = size.width - pitch * 20 + pitch * 0.28
            let top = (size.height - pitch * 7) / 2
            for column in 0..<20 {
                for row in 0..<7 {
                    let back = (19 - column) * 7 + weekday - row
                    let index = days.count - 1 - back
                    let state: Character = back >= 0 && index >= 0 ? days[index] : " "
                    let rect = CGRect(x: left + CGFloat(column) * pitch, y: top + CGFloat(row) * pitch, width: pitch * 0.72, height: pitch * 0.72)
                    drawDay(context, rect, state, today: back == 0)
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
        /// Stelle von heute, sonst keine
        let today: Int?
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
            return Row(id: i, name: String(format.string(from: start).prefix(3)), states: states, today: offset < length ? offset : nil)
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            ForEach(rows) { row in
                HStack(spacing: 6) {
                    Text(row.name)
                        .font(.system(size: 11))
                        .foregroundStyle(Pur.muted)
                        .frame(width: 26, alignment: .leading)
                    Canvas { context, size in
                        let pitch = size.width / 31
                        let dot = min(pitch * 0.78, size.height)
                        for (i, state) in row.states.enumerated() {
                            let rect = CGRect(x: CGFloat(i) * pitch, y: (size.height - dot) / 2, width: dot, height: dot)
                            drawDay(context, rect, state, today: i == row.today)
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
                VStack(alignment: .leading, spacing: 12) {
                    PurSatz(streak(habit), "\(habit.name) an \(days.filter { $0 == "1" }.count) Tagen in einem Jahr.", size: 21)
                    MonthsGrid(days: days, now: entry.date)
                }
                .purFrame()
            } else {
                HStack(spacing: 16) {
                    VStack(alignment: .leading, spacing: 0) {
                        Text("\(habit.streak)").bigNumber(44)
                        Text(habit.streak == 1 ? "Tag am Stück" : "Tage am Stück").font(.system(size: 15, weight: .semibold)).lineLimit(2)
                        Spacer(minLength: 0)
                        Leise(habit.name)
                    }
                    .frame(width: 88, alignment: .leading)
                    WeeksGrid(days: days, now: entry.date)
                }
                .purFrame()
            }
        } else {
            PurSatz("Noch keine Gewohnheiten.", "In Daywerk anlegen, dann füllt sich hier das Jahr.", size: 19, lines: 4).purFrame()
        }
    }

    private func streak(_ habit: WHabit) -> String {
        habit.streak == 0 ? "Heute geht es los." : habit.streak == 1 ? "Ein Tag am Stück." : "\(habit.streak) Tage am Stück."
    }
}

struct JahrWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "AntonOSJahr", intent: JahrConfigIntent.self, provider: JahrProvider()) { entry in
            JahrView(entry: entry).widgetBackground().widgetURL(AppLink.page("gewohnheiten"))
        }
        .configurationDisplayName("Jahr in Punkten")
        .description("Eine Gewohnheit, jeder Tag ein Punkt: mittel 20 Wochen, groß das ganze Jahr. Lange drücken zum Auswählen.")
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}

/* ---------- Ein Satz ---------- */

/// Sätze, die gerade passen; jede halbe Stunde kommt der nächste dran
struct Satz {
    /// Erst was ist, dann leiser, was es heißt
    var first: String
    var rest: String
    var page: String
    /// Darunter ein Strich je Gewohnheit
    var habits = false

    static func all(_ snap: Snapshot, now: Date) -> [Satz] {
        var out: [Satz] = []
        let open = snap.habits.count - snap.habitsDone
        if !snap.habits.isEmpty {
            if open == 0 {
                out.append(Satz(first: "Alles geschafft.", rest: "Jede Gewohnheit ist für heute erledigt.", page: "gewohnheiten", habits: true))
            } else {
                out.append(Satz(first: open == 1 ? "Noch eine Gewohnheit." : "Noch \(Fmt.wort(open)) Gewohnheiten.", rest: "Dann ist heute voll.", page: "gewohnheiten", habits: true))
            }
        }
        let status = BandStatus(snapshot: snap, now: now)
        if status.current != nil || status.next != nil || status.tomorrow != nil {
            out.append(Satz(first: status.first, rest: status.rest, page: status.current == nil && status.next == nil ? "kalender" : "heute"))
        }
        if snap.tasksOpen > 0 {
            out.append(Satz(first: snap.tasksOpen == 1 ? "Eine Aufgabe." : "\(Fmt.wort(snap.tasksOpen, capital: true)) Aufgaben.", rest: snap.tasksOpen == 1 ? "Sie steht heute noch offen." : "Sie stehen heute noch offen.", page: "aufgaben"))
        }
        if let budget = snap.budget, budget.budget > 0, snap.moneyLocked != true {
            out.append(budget.available > 0
                ? Satz(first: "\(Fmt.money(budget.perDay)) am Tag.", rest: "So viel bleibt dir bis Monatsende.", page: "finanzen")
                : Satz(first: "Das Budget ist aufgebraucht.", rest: "Der \(budget.month) läuft noch.", page: "finanzen"))
        }
        if let exam = snap.exam, let days = WidgetStore.daysUntil(exam.date, from: now), days >= 0, days <= 60 {
            out.append(days == 0
                ? Satz(first: "Heute ist \(exam.title).", rest: "Viel Erfolg!", page: "pruefungen")
                : Satz(first: days == 1 ? "Noch ein Tag." : "Noch \(days) Tage.", rest: "Dann ist \(exam.title).", page: "pruefungen"))
        }
        if out.isEmpty { out.append(Satz(first: "Heute steht nichts an.", rest: "Genieß den Tag.", page: "heute")) }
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
                PurSatz(satz.first, satz.rest, size: 21, lines: 5)
                Spacer(minLength: 0)
                if satz.habits {
                    PurSegmente(count: entry.snapshot.habits.count, done: entry.snapshot.habitsDone)
                }
            }
            .purFrame()
        }
    }
}

struct SatzWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSSatz", provider: TaktProvider()) { entry in
            let satz = Satz.current(entry.snapshot, now: entry.date)
            SatzView(entry: entry, satz: satz).widgetBackground().widgetURL(AppLink.page(satz.page))
        }
        .configurationDisplayName("Ein Satz")
        .description("Statt Zahlen ein Satz, der über den Tag wechselt: Gewohnheiten, Termin, Aufgaben, Budget, Prüfung.")
        .supportedFamilies([.systemSmall])
    }
}

/* ---------- Wasser ---------- */

/// Wasserfläche hinter dem Inhalt; die Linie ist die Strecke bis zum Ziel, der Punkt der Stand
struct WasserGrund: View {
    let share: Double
    static let surface: CGFloat = 0.45

    var body: some View {
        GeometryReader { geo in
            let y = geo.size.height * Self.surface
            ZStack(alignment: .topLeading) {
                Pur.paper
                Rectangle().fill(Pur.fill).frame(height: geo.size.height - y).offset(y: y)
                PurStrecke(share: share).frame(width: geo.size.width).position(x: geo.size.width / 2, y: y)
            }
        }
    }
}

struct WasserView: View {
    @Environment(\.widgetRenderingMode) private var mode
    let entry: SnapshotEntry

    var body: some View {
        if entry.empty {
            EmptyHint()
        } else {
            let water = entry.snapshot.water ?? WWater(habitId: "", perUnit: 1, ml: 0, goal: 2000, step: 250)
            VStack(alignment: .leading, spacing: 0) {
                Text("\(Fmt.number(water.ml / 1000)) l").bigNumber(29)
                Leise(water.ml >= water.goal && water.goal > 0 ? "Ziel geschafft" : "von \(Fmt.number(water.goal / 1000)) Litern")
                // „Klar“ und „Getönt“ lassen den Hintergrund weg, dort steht die Strecke im Inhalt
                if mode != .fullColor { PurStrecke(share: water.share).padding(.top, 6) }
                Spacer(minLength: 0)
                HStack(spacing: 7) {
                    if water.ml > 0 {
                        Button(intent: water.intent(by: -water.step)) {
                            PurPille(width: 40) { Image(systemName: "minus") }
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("\(Int(water.step)) Milliliter weniger")
                    }
                    Button(intent: water.intent(by: water.step)) {
                        PurPille(main: true) { Text("+ \(Int(water.step)) ml") }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(Int(water.step)) Milliliter Wasser eintragen")
                }
            }
            .purFrame()
        }
    }
}

struct WasserWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSWasser", provider: SnapshotProvider(stack: .water)) { entry in
            WasserView(entry: entry)
                .widgetBackground { WasserGrund(share: entry.empty ? 0 : entry.snapshot.water?.share ?? 0) }
                .widgetURL(AppLink.page("essen"))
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
            PurSatz("Mit Face ID gesperrt.", "Antippen öffnet das Tagebuch.", size: 19, lines: 5).purFrame()
        } else if let pick {
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 4) {
                    Leise(pick.label)
                    Spacer(minLength: 0)
                    if pick.day.starred { Image(systemName: "star.fill").font(.system(size: 11)).accessibilityLabel("Besonderer Tag") }
                }
                PurSatz(pick.day.text.isEmpty ? "Kein Satz zu diesem Tag." : pick.day.text, size: 17, lines: 5)
                Spacer(minLength: 0)
                if !pick.day.facts.isEmpty { Leise(pick.day.facts.pur) }
            }
            .purFrame()
        } else {
            PurSatz("Wie war dein Tag?", "Ein Satz genügt, morgen steht er hier.", size: 19, lines: 5).purFrame()
        }
    }
}

struct TagebuchWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSTagebuch", provider: TaktProvider()) { entry in
            TagebuchView(entry: entry).widgetBackground().widgetURL(AppLink.page("tagebuch"))
        }
        .configurationDisplayName("Tagebuch")
        .description("Dein Satz von gestern, ab Mittag der von heute vor einem Jahr.")
        .supportedFamilies([.systemSmall])
    }
}

/* ---------- Countdown-Kette ---------- */

struct KetteView: View {
    let entry: SnapshotEntry

    private enum Strich {
        case learned, missed, today, coming
    }

    /// Ein Strich je Tag bis zur Prüfung, mindestens 30, höchstens 60
    private func chain(until exam: Date, days: Int) -> [Strich] {
        let total = min(max(days, 30), 60)
        let learned = Set(entry.snapshot.examLearned ?? [])
        let today = WidgetStore.dayString(entry.date)
        return (0..<total).map { i in
            guard let date = Calendar.current.date(byAdding: .day, value: i - total, to: exam) else { return .coming }
            let key = WidgetStore.dayString(date)
            if key == today { return .today }
            if learned.contains(key) { return .learned }
            return key < today ? .missed : .coming
        }
    }

    private func color(_ strich: Strich) -> Color {
        switch strich {
        case .learned: return .primary
        case .today: return Pur.dot
        case .missed: return Pur.fill
        case .coming: return Pur.line
        }
    }

    var body: some View {
        if entry.empty {
            EmptyHint()
        } else if let exam = entry.snapshot.exam, let date = WidgetStore.date(fromDay: exam.date), let days = WidgetStore.daysUntil(exam.date, from: entry.date), days >= 0 {
            let bars = chain(until: date, days: days)
            VStack(alignment: .leading, spacing: 1) {
                PurZahl(value: days == 0 ? "Heute" : "\(days)", unit: days == 0 ? "" : days == 1 ? "Tag" : "Tage", size: days == 0 ? 30 : 38)
                Leise(days == 0 ? "ist \(exam.title)" : "bis \(exam.title)")
                Spacer(minLength: 4)
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: 10), spacing: bars.count > 40 ? 3 : 4) {
                    ForEach(Array(bars.enumerated()), id: \.offset) { _, strich in
                        Capsule()
                            .fill(color(strich))
                            .frame(width: 4, height: bars.count > 50 ? 7 : bars.count > 40 ? 9 : 12)
                            .widgetAccentable(strich == .today)
                    }
                }
            }
            .purFrame()
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(days == 0 ? "\(exam.title) ist heute" : "\(exam.title) in \(days) Tagen")
        } else {
            PurSatz("Keine Prüfung geplant.", "Mit Termin beginnt hier die Kette.", size: 19, lines: 5).purFrame()
        }
    }
}

struct KetteWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSKette", provider: SnapshotProvider()) { entry in
            KetteView(entry: entry).widgetBackground().widgetURL(AppLink.page("pruefungen"))
        }
        .configurationDisplayName("Countdown-Kette")
        .description("Jeder Strich ein Tag bis zur nächsten Prüfung. Tage, an denen du gelernt hast, sind voll, heute ist orange.")
        .supportedFamilies([.systemSmall])
    }
}
