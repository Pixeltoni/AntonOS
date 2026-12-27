import SwiftUI
import WidgetKit
import AppIntents

/* ---------- Zeitleiste: alle Widgets lesen denselben Stand der App ---------- */

struct SnapshotEntry: TimelineEntry {
    let date: Date
    let snapshot: Snapshot
    /// Die App hat noch keinen Stand abgelegt
    var empty = false
    var target: CountdownTarget = .automatic
    /// Wie passend das Widget gerade ist – danach dreht der Smart Stack von selbst
    var relevance: TimelineEntryRelevance?
}

/// Wann ein Widget im Smart Stack nach vorn soll. Punkte gelten nur im Vergleich der Einträge desselben Widgets.
enum SmartStack {
    case none
    /// Ab 30 Minuten vor einem Termin mit Uhrzeit
    case event
    /// Abends, solange heute noch nicht trainiert ist
    case training
    /// Mittags und am frühen Abend, solange zu wenig getrunken ist
    case water

    private static let lead: TimeInterval = 30 * 60
    /// Bis kurz nach dem Beginn vorn lassen
    private static let after: TimeInterval = 10 * 60

    private static func hour(_ hour: Double, of date: Date) -> Date {
        Calendar.current.startOfDay(for: date).addingTimeInterval(hour * 3600)
    }

    /// Zeitraum, in dem das Widget nach vorn soll
    private struct Window {
        var from: Date
        var to: Date
        var score: Float
    }

    private func windows(_ snap: Snapshot, on day: Date) -> [Window] {
        let same = snap.day == WidgetStore.dayString(day)
        switch self {
        case .none:
            return []
        case .event:
            return snap.agenda.compactMap(\.start).map { Window(from: $0.addingTimeInterval(-Self.lead), to: $0.addingTimeInterval(Self.after), score: 100) }
        case .training:
            // Ohne Einzelheiten steht heute kein Training an
            guard same, let training = snap.training, !training.doneToday, !training.detail.isEmpty else { return [] }
            // Fest für heute eingetragen zählt mehr als „als Nächstes im Plan“
            return [Window(from: Self.hour(17, of: day), to: Self.hour(21, of: day), score: training.fromPlan ? 40 : 80)]
        case .water:
            guard same, let share = snap.water?.share else { return [] }
            var out: [Window] = []
            if share < 0.5 { out.append(Window(from: Self.hour(11.5, of: day), to: Self.hour(14, of: day), score: 70)) }
            if share < 0.75 { out.append(Window(from: Self.hour(17, of: day), to: Self.hour(19, of: day), score: 40)) }
            return out
        }
    }

    func relevance(_ snap: Snapshot, at date: Date) -> TimelineEntryRelevance? {
        if case .none = self { return nil }
        guard let now = windows(snap, on: date).filter({ $0.from <= date && date < $0.to }).max(by: { $0.score < $1.score }) else {
            return TimelineEntryRelevance(score: 0)
        }
        return TimelineEntryRelevance(score: now.score, duration: now.to.timeIntervalSince(date))
    }

    /// Zusätzliche Zeitpunkte der Zeitleiste, an denen sich die Punkte ändern
    func changes(_ snap: Snapshot, after now: Date) -> [Date] {
        let limit = now.addingTimeInterval(36 * 3600)
        return windows(snap, on: now).flatMap { [$0.from, $0.to] }.filter { $0 > now && $0 < limit }
    }
}

enum Timelines {
    static func make(target: CountdownTarget = .automatic, stack: SmartStack = .none) -> Timeline<SnapshotEntry> {
        let now = Date()
        guard let snap = WidgetStore.load() else {
            return Timeline(entries: [SnapshotEntry(date: now, snapshot: .preview, empty: true, target: target)], policy: .after(now.addingTimeInterval(3600)))
        }
        let dates = [now] + Set(snap.changes(after: now) + stack.changes(snap, after: now)).sorted()
        let entries = dates.map { SnapshotEntry(date: $0, snapshot: snap, target: target, relevance: stack.relevance(snap, at: $0)) }
        return Timeline(entries: entries, policy: .after(now.addingTimeInterval(6 * 3600)))
    }

    static func current(preview: Bool, target: CountdownTarget = .automatic) -> SnapshotEntry {
        if preview { return SnapshotEntry(date: Date(), snapshot: .preview, target: target) }
        if let snap = WidgetStore.load() { return SnapshotEntry(date: Date(), snapshot: snap, target: target) }
        return SnapshotEntry(date: Date(), snapshot: .preview, empty: true, target: target)
    }
}

struct SnapshotProvider: TimelineProvider {
    var stack: SmartStack = .none

    func placeholder(in context: Context) -> SnapshotEntry { SnapshotEntry(date: Date(), snapshot: .preview) }

    func getSnapshot(in context: Context, completion: @escaping (SnapshotEntry) -> Void) {
        completion(Timelines.current(preview: context.isPreview))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<SnapshotEntry>) -> Void) {
        completion(Timelines.make(stack: stack))
    }
}

struct CountdownProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> SnapshotEntry { SnapshotEntry(date: Date(), snapshot: .preview) }

    func snapshot(for configuration: CountdownConfigIntent, in context: Context) async -> SnapshotEntry {
        Timelines.current(preview: context.isPreview, target: configuration.target)
    }

    func timeline(for configuration: CountdownConfigIntent, in context: Context) async -> Timeline<SnapshotEntry> {
        Timelines.make(target: configuration.target)
    }
}

/* ---------- Bausteine ----------
   Look „Pur“ wie in der App: ein Satz, eine Linie, ein oranger Punkt. Weiße bzw. fast schwarze Fläche,
   alles andere ist Schriftfarbe in Stufen. Die Stufen sind absichtlich Deckkraft und keine festen Grautöne:
   In den Homescreen-Modi „Klar“ und „Getönt“ behält iOS nur die Deckkraft, feste Grautöne würden dort alle
   gleich weiß. Der Punkt ist dort die Akzentfarbe (`widgetAccentable`). */

enum Pur {
    private static func farbe(_ hell: UInt32, _ dunkel: UInt32) -> Color {
        func ui(_ v: UInt32) -> UIColor {
            UIColor(red: CGFloat((v >> 16) & 0xFF) / 255, green: CGFloat((v >> 8) & 0xFF) / 255, blue: CGFloat(v & 0xFF) / 255, alpha: 1)
        }
        return Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? ui(dunkel) : ui(hell) })
    }

    /// Fläche des Widgets
    static let paper = farbe(0xFFFFFF, 0x161618)
    /// Jetzt, neu, wartet: die einzige Farbe
    static let dot = farbe(0xF56300, 0xFF7A1A)
    /// Schrift auf einer Fläche in Schriftfarbe
    static let inkText = farbe(0xFFFFFF, 0x000000)
    static let muted = Color.primary.opacity(0.6)
    static let faint = Color.primary.opacity(0.36)
    static let line = Color.primary.opacity(0.17)
    static let fill = Color.primary.opacity(0.08)
}

/// Hintergrund nur auf dem Homescreen; auf dem Sperrbildschirm zeichnet iOS selbst
struct WidgetBackground<Grund: View>: ViewModifier {
    @Environment(\.widgetFamily) private var family
    let grund: Grund

    @ViewBuilder
    func body(content: Content) -> some View {
        switch family {
        case .accessoryCircular, .accessoryRectangular, .accessoryInline:
            content.containerBackground(for: .widget) { Color.clear }
        default:
            content.containerBackground(for: .widget) { grund }
        }
    }
}

/// Große Zahl in Schriftfarbe, eng gesetzt
struct BigNumber: ViewModifier {
    var size: CGFloat

    func body(content: Content) -> some View {
        content
            .font(.system(size: size, weight: .semibold).monospacedDigit())
            .tracking(-size * 0.03)
            .foregroundStyle(.primary)
            .minimumScaleFactor(0.5)
            .lineLimit(1)
    }
}

extension View {
    func widgetBackground() -> some View { modifier(WidgetBackground(grund: Pur.paper)) }
    func widgetBackground<Grund: View>(@ViewBuilder _ grund: () -> Grund) -> some View { modifier(WidgetBackground(grund: grund())) }
    func bigNumber(_ size: CGFloat) -> some View { modifier(BigNumber(size: size)) }
    /// Füllt das Widget, Inhalt oben links
    func purFrame() -> some View { frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading) }
}

extension String {
    /// Texte aus der App ohne „·“, Gedankenstriche und Emojis
    var pur: String {
        let plain = unicodeScalars.filter { s in
            !(s.properties.isEmojiPresentation || (s.properties.isEmoji && s.value > 0x2380) || s.value == 0xFE0F || s.value == 0x200D)
        }
        return String(String.UnicodeScalarView(plain))
            .replacingOccurrences(of: " · ", with: ", ")
            .replacingOccurrences(of: " – ", with: ", ")
            .replacingOccurrences(of: "  ", with: " ")
            .trimmingCharacters(in: .whitespaces)
    }
}

/// Erst was ist (Schriftfarbe), dann leiser, was es heißt
struct PurSatz: View {
    let first: String
    var rest = ""
    var size: CGFloat = 18
    var lines = 2

    init(_ first: String, _ rest: String = "", size: CGFloat = 18, lines: Int = 2) {
        self.first = first
        self.rest = rest
        self.size = size
        self.lines = lines
    }

    var body: some View {
        satz
            .font(.system(size: size, weight: .semibold))
            .tracking(-size * 0.018)
            .lineLimit(lines)
            .minimumScaleFactor(0.65)
            .multilineTextAlignment(.leading)
    }

    private var satz: Text {
        if rest.isEmpty { return Text(first) }
        return Text("\(Text(first)) \(Text(rest).foregroundStyle(Pur.muted))")
    }
}

/// Zahl mit kleiner Einheit daneben: „26 Tage“
struct PurZahl: View {
    let value: String
    var unit = ""
    var size: CGFloat = 40

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 5) {
            Text(value).bigNumber(size).layoutPriority(1)
            if !unit.isEmpty {
                Text(unit).font(.system(size: max(13, size * 0.38), weight: .semibold)).foregroundStyle(Pur.muted).lineLimit(1).minimumScaleFactor(0.6)
            }
        }
    }
}

/// Leise Zeile unter oder über dem Satz
struct Leise: View {
    let text: String
    var size: CGFloat = 13
    var lines = 1

    init(_ text: String, size: CGFloat = 13, lines: Int = 1) {
        self.text = text
        self.size = size
        self.lines = lines
    }

    var body: some View {
        Text(text).font(.system(size: size)).foregroundStyle(Pur.muted).lineLimit(lines).minimumScaleFactor(0.75)
    }
}

/// Haarlinie, quer oder hochkant
struct Haarlinie: View {
    var vertical = false

    var body: some View {
        if vertical {
            Rectangle().fill(Pur.line).frame(width: 0.7)
        } else {
            Rectangle().fill(Pur.line).frame(height: 0.7)
        }
    }
}

/// Der orange Punkt; in „Getönt“ nimmt er die Akzentfarbe an
struct Punkt: View {
    var size: CGFloat = 12

    var body: some View {
        Circle().fill(Pur.dot).frame(width: size, height: size).widgetAccentable()
    }
}

/// Strecke mit Punkt: bis dorthin ist sie dunkel, danach hell. Rund um den Punkt bleibt eine echte Lücke.
struct PurStrecke: View {
    let share: Double
    /// Kleiner senkrechter Strich, z. B. der heutige Tag im Monat
    var marker: Double? = nil
    var dot: CGFloat = 12
    /// Nur die helle Linie mit dem Punkt
    var plain = false

    var body: some View {
        GeometryReader { geo in
            let r = dot / 2
            let width = max(1, geo.size.width - dot)
            let x = r + width * CGFloat(min(max(share, 0), 1))
            let y = geo.size.height / 2
            ZStack(alignment: .topLeading) {
                Canvas { context, size in
                    func line(_ to: CGFloat, _ color: Color) {
                        var path = Path()
                        path.move(to: CGPoint(x: 1.5, y: y))
                        path.addLine(to: CGPoint(x: max(1.5, to), y: y))
                        context.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: 3, lineCap: .round))
                    }
                    line(size.width - 1.5, Pur.line)
                    if !plain { line(x, Color.primary) }
                    if let marker {
                        let mx = r + width * CGFloat(min(max(marker, 0), 1))
                        context.fill(Path(CGRect(x: mx - 0.75, y: y - 7, width: 1.5, height: 14)), with: .color(Pur.muted))
                    }
                    context.blendMode = .clear
                    context.fill(Path(ellipseIn: CGRect(x: x - r - 3, y: y - r - 3, width: dot + 6, height: dot + 6)), with: .color(.black))
                }
                Punkt(size: dot).position(x: x, y: y)
            }
        }
        .frame(height: max(15, dot + 6))
        .accessibilityHidden(true)
    }
}

/// Der Tagesbogen aus „Heute“: flacher Bogen, Termine als dicke Striche, der Punkt ist jetzt
struct PurBogen: View {
    struct Strich {
        /// Anteil am Bogen, 0…1
        var from: Double
        var to: Double
        var past = false
        /// Vorschlag, nur gepunktet
        var idea = false
    }

    var strokes: [Strich] = []
    var now: Double? = nil
    var dot: CGFloat = 14
    var line: CGFloat = 5

    private func point(_ t: Double, _ size: CGSize) -> CGPoint {
        let pad = dot / 2 + 2
        let bottom = size.height - line
        let top = dot / 2 + 4
        let t = CGFloat(min(max(t, 0), 1))
        return CGPoint(x: pad + (size.width - 2 * pad) * t, y: bottom - 4 * (bottom - top) * t * (1 - t))
    }

    private func path(_ from: Double, _ to: Double, _ size: CGSize) -> Path {
        var path = Path()
        path.move(to: point(from, size))
        for i in 1...24 { path.addLine(to: point(from + (to - from) * Double(i) / 24, size)) }
        return path
    }

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .topLeading) {
                Canvas { context, size in
                    context.stroke(path(0, 1, size), with: .color(Pur.line), style: StrokeStyle(lineWidth: 1.6, lineCap: .round))
                    for s in strokes {
                        let style = s.idea
                            ? StrokeStyle(lineWidth: line * 0.6, lineCap: .round, dash: [0.1, line * 1.3])
                            : StrokeStyle(lineWidth: line, lineCap: .round, lineJoin: .round)
                        context.stroke(path(s.from, max(s.to, s.from + 0.004), size), with: .color(s.past || s.idea ? Pur.faint : Color.primary), style: style)
                    }
                    if let now {
                        let p = point(now, size)
                        let r = dot / 2 + 3.5
                        context.blendMode = .clear
                        context.fill(Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r)), with: .color(.black))
                    }
                }
                if let now { Punkt(size: dot).position(point(now, geo.size)) }
            }
        }
        .accessibilityHidden(true)
    }
}

/// Ein Ring in Schriftfarbe, auf Wunsch mit dem Punkt am Ende
struct PurRing<Inhalt: View>: View {
    let share: Double
    var line: CGFloat = 3
    var dot = false
    @ViewBuilder var inhalt: Inhalt

    var body: some View {
        GeometryReader { geo in
            let part = min(max(share, 0), 1)
            let rand = line / 2 + (dot ? 2 : 0)
            let radius = min(geo.size.width, geo.size.height) / 2 - rand
            let angle = part * 2 * Double.pi - Double.pi / 2
            ZStack {
                Circle().stroke(Pur.line, lineWidth: line).padding(rand)
                if part > 0 {
                    Circle()
                        .trim(from: 0, to: CGFloat(part))
                        .stroke(Color.primary, style: StrokeStyle(lineWidth: line, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                        .padding(rand)
                }
                if dot && part < 1 {
                    Punkt(size: line + 4).offset(x: radius * CGFloat(cos(angle)), y: radius * CGFloat(sin(angle)))
                }
                inhalt
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
    }
}

/// Kurze Striche nebeneinander: getan, jetzt dran, noch offen
struct PurSegmente: View {
    let count: Int
    let done: Int
    /// Dieser Strich ist orange
    var current: Int? = nil

    var body: some View {
        HStack(spacing: count > 12 ? 2 : 4) {
            ForEach(0..<max(count, 0), id: \.self) { i in
                if i == current {
                    Capsule().fill(Pur.dot).widgetAccentable()
                } else {
                    Capsule().fill(i < done ? Color.primary : Pur.line)
                }
            }
        }
        .frame(height: 4)
        .accessibilityHidden(true)
    }
}

/// Knopf als Pille; der Hauptknopf ist gefüllt. In „Klar“/„Getönt“ zählt nur die Deckkraft,
/// dort bleibt die Fläche durchscheinend, sonst wäre die Schrift darauf unsichtbar.
struct PurPille<Inhalt: View>: View {
    @Environment(\.widgetRenderingMode) private var mode
    var main = false
    var height: CGFloat = 34
    var width: CGFloat? = nil
    @ViewBuilder var inhalt: Inhalt

    var body: some View {
        let solid = main && mode == .fullColor
        inhalt
            .font(.system(size: height * 0.44, weight: .semibold))
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .foregroundStyle(solid ? Pur.inkText : Color.primary)
            .padding(.horizontal, width == nil ? 10 : 0)
            .frame(maxWidth: width == nil ? .infinity : nil)
            .frame(width: width, height: height)
            .background(solid ? Color.primary : Color.primary.opacity(main ? 0.26 : 0.08), in: Capsule())
            .contentShape(Capsule())
    }
}

/// Kreis zum Abhaken; der Haken ist ausgestanzt und bleibt so in jedem Homescreen-Modus sichtbar
struct PurKreis: View {
    let done: Bool
    var size: CGFloat = 18

    var body: some View {
        if done {
            Image(systemName: "checkmark.circle.fill").resizable().frame(width: size, height: size).foregroundStyle(Color.primary)
        } else {
            Circle().strokeBorder(Pur.faint, lineWidth: 1.5).frame(width: size, height: size)
        }
    }
}

/// Hinweis, solange die App noch keinen Stand abgelegt hat
struct EmptyHint: View {
    var body: some View {
        PurSatz("Daywerk einmal öffnen.", "Dann steht hier dein Stand.", size: 17, lines: 5).purFrame()
    }
}

/// Drei Ringe ineinander, außen der kräftigste; am äußeren sitzt der Punkt
struct RingsView: View {
    let rings: [WRing]
    var lineWidth: CGFloat = 7
    var gap: CGFloat = 4
    var dot = false

    private static let tones: [Double] = [1, 0.62, 0.4]

    var body: some View {
        GeometryReader { geo in
            let side = min(geo.size.width, geo.size.height)
            let rand: CGFloat = dot ? 2 : 0
            ZStack {
                ForEach(Array(rings.prefix(3).enumerated()), id: \.offset) { index, ring in
                    let inset = CGFloat(index) * (lineWidth + gap) + lineWidth / 2 + rand
                    let share = min(max(ring.share, 0), 1)
                    Circle().stroke(Pur.line, lineWidth: lineWidth).padding(inset)
                    if share > 0 {
                        Circle()
                            .trim(from: 0, to: CGFloat(share))
                            .stroke(Color.primary.opacity(Self.tones[min(index, 2)]), style: StrokeStyle(lineWidth: lineWidth, lineCap: .round))
                            .rotationEffect(.degrees(-90))
                            .padding(inset)
                    }
                    if dot && index == 0 && share < 1 {
                        let angle = share * 2 * Double.pi - Double.pi / 2
                        let radius = side / 2 - inset
                        Punkt(size: lineWidth + 4).offset(x: radius * CGFloat(cos(angle)), y: radius * CGFloat(sin(angle)))
                    }
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

struct TaskRow: View {
    let task: WTask
    var size: CGFloat = 15
    /// Rechts steht, dass sie überfällig ist; sonst nur der Punkt
    var note = false

    var body: some View {
        Button(intent: ToggleItemIntent(kind: "task", id: task.id, done: !task.done)) {
            HStack(spacing: size > 14 ? 9 : 7) {
                PurKreis(done: task.done, size: size + 4)
                Text(task.title)
                    .font(.system(size: size, weight: .medium))
                    .foregroundStyle(task.done ? Pur.muted : Color.primary)
                    .lineLimit(1)
                Spacer(minLength: 0)
                if task.overdue && !task.done {
                    if note { Leise("überfällig") }
                    Punkt(size: 6)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(task.overdue && !task.done ? "\(task.title), überfällig" : task.title)
    }
}

/// Uhrzeit, Titel und Ort nebeneinander
struct AgendaRow: View {
    let item: WAgenda
    let now: Date
    var size: CGFloat = 15
    var place = false

    var body: some View {
        let today = item.day == WidgetStore.dayString(now)
        HStack(spacing: 6) {
            Text(item.time.isEmpty ? (today ? "Heute" : "Morgen") : item.time)
                .font(.system(size: item.time.isEmpty ? size - 2 : size).monospacedDigit())
                .foregroundStyle(Pur.muted)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .frame(width: size * 2.95, alignment: .leading)
            Text(item.title).font(.system(size: size, weight: .medium)).lineLimit(1)
            Spacer(minLength: 0)
            if !today && !item.time.isEmpty {
                Leise("morgen", size: size - 2).fixedSize()
            } else if place && !item.location.isEmpty {
                Leise(item.location).frame(maxWidth: 90, alignment: .trailing).fixedSize(horizontal: true, vertical: false)
            }
        }
    }
}

/// Zeilen untereinander, dazwischen Haarlinien; jede bekommt gleich viel Platz
struct PurListe<Daten: RandomAccessCollection, Zeile: View>: View {
    let items: Daten
    var ruled = true
    /// Höchste Zeile; wenige Zeilen stehen sonst weit auseinander
    var maxRow: CGFloat = 40
    @ViewBuilder let row: (Daten.Element) -> Zeile

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                if ruled && index > 0 { Haarlinie() }
                row(item).frame(maxWidth: .infinity, maxHeight: maxRow, alignment: .leading)
            }
        }
    }
}

/* ---------- 1 Nächster Wecker ---------- */

struct AlarmView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SnapshotEntry

    var body: some View {
        let ring = entry.snapshot.alarm?.next(after: entry.date)
        let next = ring?.date
        switch family {
        case .accessoryInline:
            if let next {
                Label(Fmt.time(next), systemImage: "alarm")
            } else {
                Label("Kein Wecker", systemImage: "alarm")
            }
        case .accessoryCircular:
            PurRing(share: next.map { nearness($0) } ?? 0, line: 4) {
                Text(next.map { Fmt.time($0) } ?? "Aus").bigNumber(17).padding(8)
            }
            .padding(2)
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 2) {
                Text(next.map { Fmt.time($0) } ?? "Kein Wecker").bigNumber(next == nil ? 18 : 28)
                if let next, let alarm = ring {
                    Leise(detail(next, alarm), size: 14)
                    PurSegment(share: nearness(next))
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        default:
            if entry.empty {
                EmptyHint()
            } else if let next, let alarm = ring {
                VStack(alignment: .leading, spacing: 0) {
                    PurBogen(now: nearness(next), dot: 11).frame(height: 44)
                    Spacer(minLength: 0)
                    Text(Fmt.time(next)).bigNumber(42)
                    Leise(detail(next, alarm))
                }
                .purFrame()
            } else {
                PurSatz("Kein Wecker an.", "Antippen stellt einen.", size: 20, lines: 4).purFrame()
            }
        }
    }

    /// Wie weit der letzte Tag vor dem Klingeln schon vorbei ist, 0…1
    private func nearness(_ date: Date) -> Double {
        1 - min(max(date.timeIntervalSince(entry.date) / 86_400, 0), 1)
    }

    /// „in 8 Std., werktags“
    private func detail(_ date: Date, _ alarm: WAlarmRing) -> String {
        let hours = Int((date.timeIntervalSince(entry.date) / 3600).rounded())
        let lead = hours < 1 ? "gleich" : hours < 24 ? "in \(hours) Std." : Fmt.dayLabel(date, now: entry.date)
        switch alarm.repeatText {
        case "", "Einmalig": return lead
        case "Werktags", "Täglich": return "\(lead), \(alarm.repeatText.lowercased())"
        default: return "\(lead), \(alarm.repeatText)"
        }
    }
}

/// Schlichter Balken für den Sperrbildschirm
struct PurSegment: View {
    let share: Double

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(Pur.line)
                Capsule().fill(Color.primary).frame(width: geo.size.width * CGFloat(min(max(share, 0), 1)))
            }
        }
        .frame(height: 4)
        .accessibilityHidden(true)
    }
}

struct AlarmWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSAlarm", provider: TaktProvider()) { entry in
            AlarmView(entry: entry).widgetBackground().widgetURL(AppLink.page("wecker"))
        }
        .configurationDisplayName("Nächster Wecker")
        .description("Wann dein nächster Daywerk-Wecker klingelt.")
        .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

/* ---------- 1b Aktive Wecker (alle eingeschalteten, auch am Sperrbildschirm) ---------- */

struct AlarmListView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SnapshotEntry

    var body: some View {
        let active = entry.snapshot.alarm?.active(after: entry.date) ?? []
        switch family {
        case .accessoryInline:
            if let first = active.first {
                Label(active.count > 1 ? "\(Fmt.time(first.date)) und \(active.count - 1) weitere" : Fmt.time(first.date), systemImage: "alarm")
            } else {
                Label("Kein Wecker an", systemImage: "alarm")
            }
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                if active.isEmpty { Text("Kein Wecker an").font(.system(size: 16, weight: .semibold)) }
                ForEach(Array(active.prefix(3).enumerated()), id: \.offset) { _, a in
                    HStack(alignment: .firstTextBaseline, spacing: 5) {
                        Text(Fmt.time(a.date)).font(.system(size: 16, weight: .semibold).monospacedDigit())
                        Leise(line(a.item, a.date), size: 13)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        default:
            if entry.empty {
                EmptyHint()
            } else if active.isEmpty {
                PurSatz("Kein Wecker an.", "Antippen stellt einen.", size: 20, lines: 4).purFrame()
            } else if family == .systemSmall {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(active.prefix(3).enumerated()), id: \.offset) { _, a in
                        VStack(alignment: .leading, spacing: 0) {
                            Text(Fmt.time(a.date)).bigNumber(21)
                            Leise(line(a.item, a.date), size: 12)
                        }
                        .frame(maxHeight: .infinity, alignment: .leading)
                    }
                }
                .purFrame()
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    PurSatz("\(Fmt.dayLabel(active[0].date, now: entry.date)) um \(Fmt.time(active[0].date)).", active.count > 1 ? "\(Fmt.wort(active.count, capital: true)) Wecker sind an." : "Sonst ist kein Wecker an.", size: 18, lines: 1)
                    Spacer(minLength: 0)
                    PurListe(items: active.prefix(3), maxRow: 30) { a in
                        HStack {
                            Text(Fmt.time(a.date)).font(.system(size: 15, weight: .semibold).monospacedDigit())
                            Spacer(minLength: 8)
                            Leise(line(a.item, a.date))
                        }
                    }
                }
                .purFrame()
            }
        }
    }

    /// „Morgen, Schütteln“ bzw. „Werktags, Rechnen“
    private func line(_ item: WAlarmItem, _ date: Date) -> String {
        let day = item.repeatText == "Einmalig" ? Fmt.dayLabel(date, now: entry.date) : item.repeatText
        return [day, item.task].filter { !$0.isEmpty }.joined(separator: ", ")
    }
}

struct AlarmListWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSAlarmList", provider: SnapshotProvider()) { entry in
            AlarmListView(entry: entry).widgetBackground().widgetURL(AppLink.page("wecker"))
        }
        .configurationDisplayName("Aktive Wecker")
        .description("Alle eingeschalteten Daywerk-Wecker, auch auf dem Sperrbildschirm.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
    }
}

/* ---------- 2 Aktivitätsringe ---------- */

struct RingsWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SnapshotEntry

    private var closed: Int { entry.snapshot.rings.filter { $0.share >= 1 }.count }

    private var status: String {
        if entry.snapshot.ringsClosed { return "Alle Ringe zu." }
        return closed == 0 ? "Noch keiner zu." : closed == 1 ? "Einer zu." : "\(Fmt.wort(closed, capital: true)) zu."
    }

    /// Der erste offene Ring: „Lernen 90 von 120 Min.“
    private var open: String {
        guard !entry.snapshot.ringsClosed, let ring = entry.snapshot.rings.first(where: { $0.share < 1 }) else { return "" }
        guard ring.text != "–" else { return "" }
        return "\(ring.label) \(ring.text.replacingOccurrences(of: "/", with: " von "))"
    }

    var body: some View {
        let rings = entry.snapshot.rings
        switch family {
        case .accessoryCircular:
            RingsView(rings: rings, lineWidth: 5, gap: 2).padding(2)
        case .accessoryRectangular:
            HStack(spacing: 9) {
                RingsView(rings: rings, lineWidth: 5, gap: 2)
                VStack(alignment: .leading, spacing: 1) {
                    Text(status).font(.system(size: 15, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
                    if !open.isEmpty { Leise(open, lines: 2) }
                }
                Spacer(minLength: 0)
            }
        default:
            if entry.empty {
                EmptyHint()
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    RingsView(rings: rings, lineWidth: 7, gap: 5, dot: true).frame(width: 84, height: 84)
                    Spacer(minLength: 0)
                    PurSatz(status, open, size: 15)
                }
                .purFrame()
            }
        }
    }
}

struct RingsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSRings", provider: SnapshotProvider()) { entry in
            RingsWidgetView(entry: entry).widgetBackground().widgetURL(AppLink.page("gewohnheiten"))
        }
        .configurationDisplayName("Aktivitätsringe")
        .description("Deine drei Ringe mit dem Stand von heute.")
        .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryRectangular])
    }
}

/* ---------- 3 Heute: Termine und Aufgaben ---------- */

extension Snapshot {
    /// „Drei Aufgaben sind noch offen.“
    var openTasksText: String {
        tasksOpen == 0 ? "Alles erledigt." : tasksOpen == 1 ? "Eine Aufgabe ist noch offen." : "\(Fmt.wort(tasksOpen, capital: true)) Aufgaben sind noch offen."
    }

    /// „Drei offen.“
    var openTasksShort: String {
        tasksOpen == 0 ? "Alles erledigt." : tasksOpen == 1 ? "Eine offen." : "\(Fmt.wort(tasksOpen, capital: true)) offen."
    }
}

struct TodayView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SnapshotEntry

    var body: some View {
        let snap = entry.snapshot
        let large = family == .systemLarge
        let status = BandStatus(snapshot: snap, now: entry.date)
        // Wenige Termine geben den Aufgaben Platz und umgekehrt
        let agenda = Array(snap.upcoming(at: entry.date).prefix(large ? max(3, 7 - snap.tasks.count) : 3))
        let tasks = Array(snap.tasks.prefix(large ? max(4, 7 - agenda.count) : 3))
        if entry.empty {
            EmptyHint()
        } else if large {
            VStack(alignment: .leading, spacing: 10) {
                PurSatz(status.first, snap.openTasksText, size: 21)
                VStack(spacing: 0) {
                    PurListe(items: agenda) { AgendaRow(item: $0, now: entry.date, place: true) }
                    if !agenda.isEmpty && !tasks.isEmpty { Haarlinie().padding(.vertical, 7) }
                    PurListe(items: tasks) { TaskRow(task: $0, note: true) }
                }
                Spacer(minLength: 0)
            }
            .purFrame()
        } else {
            HStack(alignment: .top, spacing: 16) {
                column(status.first, empty: agenda.isEmpty ? "Keine Termine mehr" : nil) {
                    PurListe(items: agenda, ruled: false, maxRow: 30) { AgendaRow(item: $0, now: entry.date, size: 14) }
                }
                column(snap.openTasksShort, empty: tasks.isEmpty ? "Nichts mehr zu tun" : nil) {
                    PurListe(items: tasks, ruled: false, maxRow: 30) { TaskRow(task: $0, size: 14) }
                }
            }
            .purFrame()
        }
    }

    private func column<Inhalt: View>(_ title: String, empty: String?, @ViewBuilder _ inhalt: () -> Inhalt) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            PurSatz(title, size: 18, lines: 1)
            if let empty { Leise(empty) } else { inhalt() }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }
}

struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSToday", provider: SnapshotProvider(stack: .event)) { entry in
            TodayView(entry: entry).widgetBackground().widgetURL(AppLink.page("kalender"))
        }
        .configurationDisplayName("Heute")
        .description("Nächste Termine und Aufgaben für heute, zum Abhaken.")
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}

/* ---------- 4 Gewohnheiten ---------- */

enum HabitStyle {
    /// Wochentage der letzten 7 Tage, heute zuletzt („Di Mi Do …“)
    static func weekLetters(_ now: Date) -> [String] {
        let letters = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"]
        let cal = Calendar.current
        return (0..<7).map { i in
            let day = cal.date(byAdding: .day, value: i - 6, to: now) ?? now
            return letters[(cal.component(.weekday, from: day) - 1) % 7]
        }
    }

    /// Linien-Symbol zum Emoji einer Gewohnheit (wie `EMOJI_ICONS` in src/components/icons.tsx)
    static let symbols: [String: String] = [
        "📖": "book", "📚": "books.vertical", "💊": "pills", "💧": "drop", "🧘": "figure.mind.and.body", "🤸": "figure.flexibility",
        "🏋": "dumbbell", "💪": "dumbbell", "🏃": "figure.run", "🚶": "figure.walk", "👟": "shoeprints.fill", "🚴": "bicycle", "🚲": "bicycle",
        "🏊": "figure.pool.swim", "🌊": "water.waves", "⚽": "soccerball", "🏐": "volleyball", "🥗": "carrot", "🥦": "carrot", "🥕": "carrot",
        "🍎": "carrot", "🍏": "carrot", "🍳": "frying.pan", "🍽": "fork.knife", "☕": "cup.and.saucer", "🍺": "mug", "🍷": "wineglass",
        "😴": "bed.double", "🛏": "bed.double", "💤": "bed.double", "🎸": "guitars", "🎵": "music.note", "🎧": "headphones", "🎬": "film",
        "🎮": "gamecontroller", "🧹": "sparkles", "🪥": "mouth", "🚿": "shower", "🛁": "bathtub", "🧴": "drop.circle", "🧺": "washer",
        "👕": "tshirt", "🚭": "nosign", "🚬": "smoke", "📵": "iphone.slash", "📱": "iphone", "📞": "phone", "✉": "envelope", "💻": "laptopcomputer",
        "🖥": "desktopcomputer", "🏠": "house", "🚗": "car", "🎒": "backpack", "🎨": "paintpalette", "❤": "heart", "🎓": "graduationcap",
        "⏱": "timer", "⏰": "alarm", "🐷": "banknote", "💰": "banknote", "💸": "banknote", "💶": "eurosign", "⭐": "star", "🌟": "star", "✨": "sparkles",
        "💡": "lightbulb", "📝": "square.and.pencil", "✏": "pencil", "✅": "checkmark", "☑": "checkmark", "✓": "checkmark", "🧠": "brain",
        "📷": "camera", "📸": "camera", "🛒": "cart", "🔥": "flame", "🎯": "target", "☀": "sun.max", "🌅": "sunrise", "🌤": "cloud.sun", "🌙": "moon",
        "🌱": "leaf", "🌿": "leaf", "🌸": "camera.macro", "🌻": "camera.macro", "⚡": "bolt", "👥": "person.2", "👤": "person", "🗣": "bubble",
        "🐕": "dog", "🐶": "dog", "🐱": "cat", "🐾": "pawprint", "🧩": "puzzlepiece", "⚖": "scalemass", "🙂": "face.smiling", "😄": "face.smiling",
        "📺": "tv", "🧊": "snowflake", "❄": "snowflake", "🌬": "wind", "🎁": "gift", "🏆": "trophy", "🏅": "medal", "📊": "chart.bar", "🧮": "plus.forwardslash.minus",
    ]

    static func symbol(_ icon: String) -> String? {
        // Variantenzeichen und Zusätze (Hautton, Geschlecht) weg, nur das erste Zeichen zählt
        guard let first = icon.unicodeScalars.first else { return nil }
        return symbols[String(first)]
    }
}

extension Snapshot {
    var habitsDone: Int { habits.filter(\.done).count }
    /// Längste laufende Serie
    var bestHabit: WHabit? { habits.filter { $0.streak >= 2 }.max { $0.streak < $1.streak } }

    /// Passt nicht alles hinein, kommen offene Gewohnheiten zuerst (sonst Reihenfolge wie in der App)
    func habitSlots(_ count: Int) -> [WHabit] {
        if habits.count <= count { return habits }
        return Array((habits.filter { !$0.done } + habits.filter(\.done)).prefix(count))
    }

    /// „Zwei von fünf.“
    var habitsText: String {
        if habitsDone == habits.count { return "Alles geschafft." }
        return "\(habitsDone == 0 ? "Null" : habitsDone == 1 ? "Eine" : Fmt.wort(habitsDone, capital: true)) von \(Fmt.wort(habits.count))."
    }

    /// „Als Nächstes Trinken.“
    var habitsNext: String { habits.first { !$0.done }.map { "Als Nächstes \($0.name)." } ?? "" }
}

/// Runder Knopf: der Ring zeigt den Tagesstand, erledigt ist er ein voller Kreis mit Haken
struct HabitCheck: View {
    let habit: WHabit
    var size: CGFloat = 38

    var body: some View {
        Group {
            if habit.done {
                PurKreis(done: true, size: size)
            } else {
                PurRing(share: habit.share, line: max(2.2, size / 16)) {
                    if let symbol = HabitStyle.symbol(habit.icon) {
                        Image(systemName: symbol).font(.system(size: size * 0.38, weight: .medium))
                    } else {
                        Text(habit.name.prefix(1).uppercased()).font(.system(size: size * 0.4, weight: .semibold))
                    }
                }
            }
        }
        .frame(width: size, height: size)
        .contentShape(Circle())
        .accessibilityLabel(habit.done ? "\(habit.name) erledigt" : habit.isAmount ? "\(habit.name) \(habit.amountText)" : "\(habit.name) offen")
    }
}

/// Punkte der letzten 7 Tage, heute zuletzt; heute und noch offen ist orange
struct WeekDots: View {
    let week: [Bool]
    var dot: CGFloat = 13

    var body: some View {
        HStack(spacing: 5) {
            ForEach(Array(week.suffix(7).enumerated()), id: \.offset) { index, on in
                ZStack {
                    if on {
                        Circle().fill(Color.primary)
                    } else {
                        Circle().strokeBorder(Pur.line, lineWidth: 1.5)
                        if index == min(week.count, 7) - 1 { Punkt(size: 6) }
                    }
                }
                .frame(width: dot, height: dot)
            }
        }
        .accessibilityHidden(true)
    }
}

/// Zeile mit Knopf, Name, Stand und Woche; der ganze Streifen ist zum Tippen
struct HabitLine: View {
    let habit: WHabit

    private var detail: String {
        if habit.isAmount && !habit.done { return habit.amountText.replacingOccurrences(of: "/", with: " von ") }
        if habit.streak > 0 { return habit.streak == 1 ? "1 Tag" : "\(habit.streak) Tage" }
        return habit.done ? "erledigt" : "offen"
    }

    var body: some View {
        Button(intent: habit.tapIntent) {
            HStack(spacing: 11) {
                HabitCheck(habit: habit, size: 36)
                VStack(alignment: .leading, spacing: 0) {
                    Text(habit.name).font(.system(size: 15, weight: .medium)).lineLimit(1)
                    Leise(detail, size: 12)
                }
                Spacer(minLength: 4)
                if let week = habit.week, !week.isEmpty { WeekDots(week: week) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

struct HabitsView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SnapshotEntry

    var snap: Snapshot { entry.snapshot }

    var body: some View {
        switch family {
        case .accessoryCircular:
            PurRing(share: snap.habits.isEmpty ? 0 : Double(snap.habitsDone) / Double(snap.habits.count), line: 4) {
                if entry.empty {
                    Image(systemName: "checkmark").font(.title3)
                } else {
                    HStack(alignment: .firstTextBaseline, spacing: 0) {
                        Text("\(snap.habitsDone)").font(.system(size: 20, weight: .semibold))
                        Text("/\(snap.habits.count)").font(.system(size: 12, weight: .semibold))
                    }
                }
            }
            .padding(2)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(snap.habitsDone) von \(snap.habits.count) Gewohnheiten")
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.empty ? "Daywerk einmal öffnen" : snap.habits.isEmpty ? "Keine Gewohnheiten" : String(snap.habitsText.dropLast()))
                    .font(.system(size: 16, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
                if !entry.empty && !snap.habits.isEmpty {
                    if !snap.habitsNext.isEmpty { Leise(String(snap.habitsNext.dropLast()), size: 14) }
                    PurSegmente(count: snap.habits.count, done: snap.habitsDone).padding(.top, 4)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        case .accessoryInline:
            Text(entry.empty ? "Daywerk öffnen" : snap.habits.isEmpty ? "Keine Gewohnheiten" : "\(snap.habitsDone) von \(snap.habits.count) Gewohnheiten")
        default:
            if entry.empty {
                EmptyHint()
            } else if snap.habits.isEmpty {
                PurSatz("Noch keine Gewohnheiten.", "In Daywerk anlegen, dann hakst du sie hier ab.", size: 18, lines: 5).purFrame()
            } else if family == .systemSmall {
                small
            } else if family == .systemLarge {
                large
            } else {
                medium
            }
        }
    }

    /// Bis zu 6 Knöpfe im Raster, darunter der Stand
    private var small: some View {
        let more = snap.habits.count > 6
        let shown = snap.habitSlots(more ? 5 : 6)
        let rows = Array(stride(from: 0, to: max(shown.count + (more ? 1 : 0), 1), by: 3))
        return VStack(alignment: .leading, spacing: 8) {
            ForEach(rows, id: \.self) { start in
                HStack(spacing: 0) {
                    ForEach(start..<start + 3, id: \.self) { i in
                        Group {
                            if i < shown.count {
                                Button(intent: shown[i].tapIntent) { HabitCheck(habit: shown[i]) }.buttonStyle(.plain)
                            } else if more && i == shown.count {
                                Text("+\(snap.habits.count - shown.count)")
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundStyle(Pur.muted)
                                    .frame(width: 38, height: 38)
                            } else {
                                Color.clear.frame(width: 38, height: 38)
                            }
                        }
                        if i < start + 2 { Spacer(minLength: 0) }
                    }
                }
            }
            Spacer(minLength: 0)
            PurSatz(snap.habitsText, size: 15, lines: 1)
        }
        .purFrame()
    }

    /// Satz, darunter fünf Knöpfe mit Namen
    private var medium: some View {
        VStack(alignment: .leading, spacing: 0) {
            PurSatz(snap.habitsText, snap.habitsNext, size: 18, lines: 1)
            Spacer(minLength: 0)
            HStack(alignment: .top, spacing: 4) {
                ForEach(snap.habitSlots(5), id: \.id) { habit in
                    Button(intent: habit.tapIntent) {
                        VStack(spacing: 5) {
                            HabitCheck(habit: habit, size: 48)
                            Text(habit.name).font(.system(size: 12)).lineLimit(1).minimumScaleFactor(0.8)
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .purFrame()
    }

    /// Bis zu sechs Gewohnheiten mit ihrer Woche
    private var large: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                PurSatz(snap.habitsText, size: 21, lines: 1)
                Spacer(minLength: 4)
                HStack(spacing: 5) {
                    ForEach(Array(HabitStyle.weekLetters(entry.date).enumerated()), id: \.offset) { index, letter in
                        Text(letter)
                            .font(.system(size: 10, weight: index == 6 ? .semibold : .regular))
                            .foregroundStyle(index == 6 ? Color.primary : Pur.muted)
                            .fixedSize()
                            .frame(width: 13)
                    }
                }
            }
            PurListe(items: snap.habitSlots(6), ruled: false, maxRow: 56) { HabitLine(habit: $0) }
            Spacer(minLength: 0)
            if snap.habits.count > 6 { Leise("\(snap.habits.count - 6) weitere in der App", size: 12) }
        }
        .purFrame()
    }
}

struct HabitsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSHabits", provider: SnapshotProvider()) { entry in
            HabitsView(entry: entry).widgetBackground().widgetURL(AppLink.page("gewohnheiten"))
        }
        .configurationDisplayName("Gewohnheiten")
        .description("Tagesstand und die letzten 7 Tage. Mit einem Tipp abhaken, Mengen Portion für Portion.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

/* ---------- 5 Training ---------- */

struct TrainingView: View {
    let entry: SnapshotEntry

    var body: some View {
        if entry.empty {
            EmptyHint()
        } else if let t = entry.snapshot.training {
            VStack(alignment: .leading, spacing: 0) {
                PurSatz("\(t.title).", t.doneToday ? "Für heute geschafft." : t.detail.pur, size: 19, lines: 4)
                Spacer(minLength: 6)
                if t.weekGoal > 0 {
                    PurSegmente(count: min(t.weekGoal, 7), done: t.weekDone, current: t.doneToday || t.weekDone >= t.weekGoal ? nil : t.weekDone)
                    Leise("\(Fmt.wort(t.weekDone, capital: true)) von \(Fmt.wort(t.weekGoal)) diese Woche").padding(.top, 7)
                }
            }
            .purFrame()
        } else {
            PurSatz("Kein Training geplant.", "Antippen öffnet den Plan.", size: 19, lines: 4).purFrame()
        }
    }
}

struct TrainingWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSTraining", provider: SnapshotProvider(stack: .training)) { entry in
            TrainingView(entry: entry).widgetBackground().widgetURL(AppLink.page("training"))
        }
        .configurationDisplayName("Training heute")
        .description("Was im Training dran ist und dein Wochenstand.")
        .supportedFamilies([.systemSmall])
    }
}

/* ---------- 6 Countdown ---------- */

struct CountdownView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SnapshotEntry

    private var item: WCountdown? {
        let s = entry.snapshot
        switch entry.target {
        case .exam: return s.exam
        case .trip: return s.trip
        case .automatic:
            guard let exam = s.exam else { return s.trip }
            guard let trip = s.trip else { return exam }
            return trip.date < exam.date ? trip : exam
        }
    }

    /// Die letzten 60 Tage davor als Strecke
    private func nearness(_ days: Int) -> Double { 1 - Double(min(max(days, 0), 60)) / 60 }

    /// „23. Januar um 9:00“
    private func when(_ item: WCountdown) -> String {
        guard let date = WidgetStore.date(fromDay: item.date) else { return "" }
        guard !item.time.isEmpty else { return Fmt.longDay(date) }
        return "\(Fmt.longDay(date)) um \(item.time.hasPrefix("0") ? String(item.time.dropFirst()) : item.time)"
    }

    var body: some View {
        let item = self.item
        let days = item.flatMap { WidgetStore.daysUntil($0.date, from: entry.date) }
        switch family {
        case .accessoryInline:
            if let item, let days {
                Text(days <= 0 ? "\(item.title) heute" : days == 1 ? "\(item.title) morgen" : "\(item.title) in \(days) Tagen")
            } else {
                Text("Kein Countdown")
            }
        case .accessoryCircular:
            PurRing(share: days.map { nearness($0) } ?? 0, line: 4) {
                if let days, days > 0 {
                    VStack(spacing: -1) {
                        Text("\(days)").font(.system(size: 20, weight: .semibold)).minimumScaleFactor(0.5).lineLimit(1)
                        Text(days == 1 ? "Tag" : "Tage").font(.system(size: 10, weight: .medium))
                    }
                } else {
                    Text(days == nil ? "Aus" : "Heute").font(.system(size: 14, weight: .semibold))
                }
            }
            .padding(2)
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Text(item?.title ?? "Nichts geplant").font(.system(size: 16, weight: .semibold)).lineLimit(1)
                if let item, let days {
                    Leise(days <= 0 ? "Heute" : days == 1 ? "Morgen" : "In \(days) Tagen, \(when(item))", size: 14)
                    PurSegment(share: nearness(days)).padding(.top, 4)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        default:
            if entry.empty {
                EmptyHint()
            } else if let item, let days {
                VStack(alignment: .leading, spacing: 0) {
                    PurZahl(value: days <= 0 ? "Heute" : "\(days)", unit: days <= 0 ? "" : days == 1 ? "Tag" : "Tage", size: days <= 0 ? 34 : 46)
                    Text(item.title).font(.system(size: 15, weight: .semibold)).lineLimit(2).minimumScaleFactor(0.85)
                    Spacer(minLength: 0)
                    PurStrecke(share: nearness(days))
                    Leise(when(item)).padding(.top, 4)
                }
                .purFrame()
            } else {
                PurSatz("Nichts geplant.", "Prüfungen und Reisen zählen hier herunter.", size: 19, lines: 5).purFrame()
            }
        }
    }
}

struct CountdownWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "AntonOSCountdown", intent: CountdownConfigIntent.self, provider: CountdownProvider()) { entry in
            CountdownView(entry: entry).widgetBackground().widgetURL(AppLink.page(entry.snapshot.exam != nil && entry.target != .trip ? "pruefungen" : "reisen"))
        }
        .configurationDisplayName("Countdown")
        .description("Tage bis zur nächsten Prüfung oder Reise. Lange drücken zum Auswählen.")
        .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

/* ---------- 7 Budget ---------- */

struct BudgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SnapshotEntry

    /// Wie weit der Monat ist, 0…1
    private var month: Double {
        let cal = Calendar.current
        let length = cal.range(of: .day, in: .month, for: entry.date)?.count ?? 30
        return Double(cal.component(.day, from: entry.date)) / Double(length)
    }

    private func detail(_ b: WBudget) -> String {
        if b.budget <= 0 { return "Saldo im \(b.month)" }
        return b.available < 0 ? "über dem Budget" : "übrig, \(Fmt.money(b.perDay)) am Tag"
    }

    var body: some View {
        let b = entry.snapshot.budget
        let share = (b?.budget ?? 0) > 0 ? min(max((b?.spent ?? 0) / (b?.budget ?? 1), 0), 1) : 0
        switch family {
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                if let b {
                    Text(b.budget > 0 && b.available >= 0 ? "\(Fmt.money(b.available)) übrig" : Fmt.money(b.available)).font(.system(size: 16, weight: .semibold)).lineLimit(1)
                    Leise(b.budget > 0 && b.available >= 0 ? "\(Fmt.money(b.perDay)) am Tag" : detail(b), size: 14)
                    if b.budget > 0 { PurSegment(share: share).padding(.top, 4) }
                } else {
                    Text("Kein Budget").font(.system(size: 16, weight: .semibold))
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        default:
            if entry.empty {
                EmptyHint()
            } else if let b {
                VStack(alignment: .leading, spacing: 0) {
                    Text(Fmt.money(b.available)).bigNumber(36)
                    Leise(detail(b), lines: 2)
                    Spacer(minLength: 0)
                    if b.budget > 0 {
                        PurStrecke(share: share, marker: month)
                        Leise("\(Fmt.money(b.spent)) von \(Fmt.money(b.budget))").padding(.top, 4)
                    }
                }
                .purFrame()
            } else {
                PurSatz("Kein Budget.", "In Daywerk unter Finanzen festlegen.", size: 19, lines: 5).purFrame()
            }
        }
    }
}

struct BudgetWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSBudget", provider: SnapshotProvider()) { entry in
            BudgetView(entry: entry).widgetBackground().widgetURL(AppLink.page("finanzen"))
        }
        .configurationDisplayName("Budget")
        .description("Wie viel vom Monatsbudget noch übrig ist. Der kleine Strich ist der heutige Tag im Monat.")
        .supportedFamilies([.systemSmall, .accessoryRectangular])
    }
}

/* ---------- 8 Einkaufsliste ---------- */

struct ShoppingRow: View {
    let item: WShopping
    var size: CGFloat = 14

    var body: some View {
        Button(intent: ToggleItemIntent(kind: "shopping", id: item.id, done: !item.done)) {
            HStack(spacing: 7) {
                PurKreis(done: item.done, size: size + 4)
                Text(item.amount.isEmpty ? item.name : "\(item.amount) \(item.name)")
                    .font(.system(size: size, weight: .medium))
                    .foregroundStyle(item.done ? Pur.muted : Color.primary)
                    .lineLimit(1)
                Spacer(minLength: 0)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

struct ShoppingView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SnapshotEntry

    private var title: String {
        let n = entry.snapshot.shoppingOpen
        return n == 0 ? "Alles eingekauft." : n == 1 ? "Eine Sache fehlt." : "\(Fmt.wort(n, capital: true)) Sachen fehlen."
    }

    var body: some View {
        let large = family == .systemLarge
        let items = Array(entry.snapshot.shopping.prefix(large ? 16 : 6))
        if entry.empty {
            EmptyHint()
        } else if items.isEmpty {
            PurSatz("Die Liste ist leer.", "Antippen schreibt etwas auf.", size: 19, lines: 3).purFrame()
        } else {
            VStack(alignment: .leading, spacing: large ? 12 : 8) {
                PurSatz(title, size: large ? 21 : 18, lines: 1)
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 14), GridItem(.flexible(), spacing: 14)], alignment: .leading, spacing: large ? 14 : 10) {
                    ForEach(items, id: \.id) { ShoppingRow(item: $0, size: large ? 15 : 14) }
                }
                Spacer(minLength: 0)
            }
            .purFrame()
        }
    }
}

struct ShoppingWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSShopping", provider: SnapshotProvider()) { entry in
            ShoppingView(entry: entry).widgetBackground().widgetURL(AppLink.page("einkauf"))
        }
        .configurationDisplayName("Einkaufsliste")
        .description("Offene Einträge zum Abhaken im Laden.")
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}

/* ---------- 9 Sperrbildschirm: nächster Termin ---------- */

struct NextEventView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SnapshotEntry

    /// „Morgen, HS 3“ bzw. „bis 11:45, HS 3“
    private func detail(_ next: WAgenda) -> String {
        var parts: [String] = []
        if next.day != WidgetStore.dayString(entry.date) {
            parts.append("Morgen")
        } else if next.time.isEmpty {
            parts.append("Heute, ganztägig")
        } else if !next.endTime.isEmpty {
            parts.append("Bis \(next.endTime)")
        }
        if !next.location.isEmpty { parts.append(next.location) }
        return parts.joined(separator: ", ")
    }

    var body: some View {
        let next = entry.snapshot.upcoming(at: entry.date).first { !$0.time.isEmpty } ?? entry.snapshot.upcoming(at: entry.date).first
        switch family {
        case .accessoryInline:
            if let next {
                let prefix = next.day == WidgetStore.dayString(entry.date) ? "" : "Morgen "
                Label("\(prefix)\(next.time.isEmpty ? "" : next.time + " ")\(next.title)", systemImage: "calendar")
            } else {
                Label("Keine Termine", systemImage: "calendar")
            }
        default:
            VStack(alignment: .leading, spacing: 1) {
                Text(next.map { $0.time.isEmpty ? $0.title : "\($0.time) \($0.title)" } ?? "Keine Termine mehr")
                    .font(.system(size: 16, weight: .semibold))
                    .lineLimit(2)
                if let next, !detail(next).isEmpty { Leise(detail(next), size: 14) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

struct NextEventWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSNextEvent", provider: SnapshotProvider(stack: .event)) { entry in
            NextEventView(entry: entry).widgetBackground().widgetURL(AppLink.page("kalender"))
        }
        .configurationDisplayName("Nächster Termin")
        .description("Der nächste Termin auf dem Sperrbildschirm, auch über der Uhr.")
        .supportedFamilies([.accessoryInline, .accessoryRectangular])
    }
}

/* ---------- Alle Widgets ---------- */

/// Eigenes Bündel, weil eines nur begrenzt viele Widgets aufnimmt
struct IdeenWidgets: WidgetBundle {
    var body: some Widget {
        CockpitWidget()
        UebersichtWidget()
        TagesbandWidget()
        JahrWidget()
        SatzWidget()
        WasserWidget()
        TagebuchWidget()
        KetteWidget()
    }
}

@main
struct AntonOSWidgetBundle: WidgetBundle {
    var body: some Widget {
        AlarmWidget()
        AlarmListWidget()
        RingsWidget()
        TodayWidget()
        HabitsWidget()
        TrainingWidget()
        CountdownWidget()
        BudgetWidget()
        ShoppingWidget()
        NextEventWidget()
        LaeuferWidget()
        HaustierWidget()
        KartenWidget()
        KoerperWidget()
        RauchenWidget()
        LichtWidget()
        BaukastenWidget()
        IdeenWidgets().body
        FocusLiveActivity()
        if #available(iOS 18.0, *) {
            QuickAddControl()
            FocusControl()
            LichtControl()
        }
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            AlarmLiveActivity()
        }
        #endif
    }
}
