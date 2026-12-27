import AppIntents
import SwiftUI
import WidgetKit

/* ---------- Widget-Baukasten ----------
   Eigene Widgets, in der App aus Bausteinen gebaut (src/lib/baukasten.ts). Die App legt jedes
   Widget fertig ausgerechnet und in Zeilen angeordnet in den Stand (`Snapshot.custom`). Hier wird nur
   noch gezeichnet: ein breiter Baustein pro Zeile oder zwei halbe nebeneinander. Welches eigene
   Widget erscheint, wählt man beim Bearbeiten des Widgets aus. Felder gleich halten mit
   `WidgetCustom` / `WidgetCustomBlock` in src/lib/baukasten.ts. */

struct WCustomItem: Codable {
    var text: String
    var done: Bool
    var color: String
}

struct WCustomBlock: Codable {
    var kind: String
    var wide: Bool
    var label: String
    var text: String
    var sub: String
    /// -1 = kein Anteil
    var share: Double
    var color: String
    var items: [WCustomItem]
    /// Countdown-Ziel in ms, 0 = keins
    var at: Double
    var url: String
    var icon: String

    var target: Date? { at > 0 ? Date(timeIntervalSince1970: at / 1000) : nil }
    var link: URL? { url.isEmpty ? nil : URL(string: url) }
}

struct WCustom: Codable {
    var id: String
    var name: String
    var size: String
    var look: String
    var rows: [[WCustomBlock]]
    var lines: Int
}

/// Eigenes Widget zur Auswahl beim Bearbeiten
struct CustomWidgetEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Eigenes Widget"
    static let defaultQuery = CustomWidgetQuery()

    let id: String
    let name: String

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

struct CustomWidgetQuery: EntityQuery {
    private func all() -> [CustomWidgetEntity] {
        (WidgetStore.load()?.custom ?? []).map { CustomWidgetEntity(id: $0.id, name: $0.name) }
    }

    func entities(for identifiers: [String]) async throws -> [CustomWidgetEntity] {
        all().filter { identifiers.contains($0.id) }
    }

    func suggestedEntities() async throws -> [CustomWidgetEntity] { all() }

    func defaultResult() async -> CustomWidgetEntity? { all().first }
}

struct BaukastenConfigIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Baukasten"
    static let description = IntentDescription("Welches deiner selbst gebauten Widgets erscheint.")

    @Parameter(title: "Widget") var widget: CustomWidgetEntity?

    init() {}
}

struct BaukastenEntry: TimelineEntry {
    let date: Date
    let widget: WCustom?
    /// Die App hat noch keinen Stand bzw. kein eigenes Widget abgelegt
    var empty = false
}

extension WCustom {
    /// Beispiel für die Widget-Galerie
    static var sample: WCustom {
        let now = Date().timeIntervalSince1970 * 1000
        func b(_ kind: String, _ label: String, _ text: String, _ sub: String = "", share: Double = -1, color: String = "#2BB85D", at: Double = 0, icon: String = "", wide: Bool = false) -> WCustomBlock {
            WCustomBlock(kind: kind, wide: wide, label: label, text: text, sub: sub, share: share, color: color, items: [], at: at, url: "", icon: icon)
        }
        return WCustom(id: "beispiel", name: "Mein Widget", size: "mittel", look: "hell", rows: [
            [b("ring", "Lernen", "1:30", share: 0.75, color: "#3FD674"), b("zahl", "Aufgaben", "3", "offen", share: 0.4)],
            [b("countdown", "Analysis", "12 Tage", "Fr., 11. Dez.", color: "#FF9500", at: now + 12 * 86_400_000), b("knopf", "", "Fokus starten", icon: "timer")],
        ], lines: 2)
    }
}

struct BaukastenProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> BaukastenEntry { BaukastenEntry(date: Date(), widget: .sample) }

    private func entry(for configuration: BaukastenConfigIntent, at date: Date = Date()) -> BaukastenEntry {
        let list = WidgetStore.load()?.custom ?? []
        let chosen = list.first { $0.id == configuration.widget?.id } ?? list.first
        return BaukastenEntry(date: date, widget: chosen, empty: chosen == nil)
    }

    func snapshot(for configuration: BaukastenConfigIntent, in context: Context) async -> BaukastenEntry {
        let e = entry(for: configuration)
        return context.isPreview && e.empty ? BaukastenEntry(date: Date(), widget: .sample) : e
    }

    func timeline(for configuration: BaukastenConfigIntent, in context: Context) async -> Timeline<BaukastenEntry> {
        let now = Date()
        let cal = Calendar.current
        // Countdowns zählen ganze Tage: zu Mitternacht neu zeichnen
        let midnight = cal.startOfDay(for: cal.date(byAdding: .day, value: 1, to: now) ?? now)
        // … und wenn ein Countdown in den nächsten 24 Stunden abläuft
        let targets = (entry(for: configuration).widget?.rows.flatMap { $0 } ?? []).compactMap(\.target).filter { $0 > now && $0 < now.addingTimeInterval(86_400) }
        let dates = ([now, midnight, cal.date(byAdding: .day, value: 1, to: midnight) ?? midnight] + targets).sorted()
        return Timeline(entries: dates.map { entry(for: configuration, at: $0) }, policy: .after(now.addingTimeInterval(6 * 3600)))
    }
}

/* ---------- Darstellung ---------- */

struct BaukastenView: View {
    @Environment(\.widgetFamily) private var family
    let entry: BaukastenEntry

    var body: some View {
        if let w = entry.widget, !w.rows.isEmpty {
            let small = family == .systemSmall
            VStack(spacing: 0) {
                ForEach(Array(w.rows.enumerated()), id: \.offset) { rowIndex, row in
                    if rowIndex > 0 { Haarlinie() }
                    HStack(spacing: 0) {
                        ForEach(Array(row.enumerated()), id: \.offset) { index, block in
                            if index > 0 { Haarlinie(vertical: true) }
                            BlockCell(block: block, lines: w.lines, now: entry.date, compact: small || row.count > 1, tight: small && row.count > 1, linked: !small)
                                .padding(.leading, index > 0 ? 12 : 0)
                                .padding(.trailing, index < row.count - 1 ? 12 : 0)
                        }
                    }
                    .padding(.top, rowIndex > 0 ? 8 : 0)
                    .padding(.bottom, rowIndex < w.rows.count - 1 ? 8 : 0)
                    .frame(maxHeight: .infinity)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            PurSatz("Bau dir ein Widget.", "In Daywerk unter „Widget-Baukasten“.", size: 19, lines: 5).padding(16).purFrame()
        }
    }
}

/// Ein Feld im Widget, durch Haarlinien getrennt
struct BlockCell: View {
    let block: WCustomBlock
    let lines: Int
    let now: Date
    /// Halbe Breite oder kleines Widget
    let compact: Bool
    /// Halbe Breite im kleinen Widget
    let tight: Bool
    /// Eigene Links gehen nur im mittleren und großen Widget
    let linked: Bool

    var body: some View {
        if block.kind == "knopf" {
            button
        } else if linked, let url = block.link {
            Link(destination: url) { content.foregroundStyle(Color.primary).contentShape(Rectangle()) }
        } else {
            content
        }
    }

    private var content: some View {
        Group {
            switch block.kind {
            case "ring": ring
            case "zahl": number
            case "liste": list
            case "countdown": countdown
            default: text
            }
        }
        .purFrame()
    }

    @ViewBuilder
    private var ring: some View {
        if tight {
            VStack(alignment: .leading, spacing: 3) {
                Leise(block.label, size: 11)
                PurRing(share: block.share, line: 3.5, dot: true) {
                    Text(block.text).font(.system(size: 12, weight: .semibold)).minimumScaleFactor(0.5).lineLimit(1).padding(7)
                }
                .aspectRatio(1, contentMode: .fit)
            }
        } else {
            wideRing
        }
    }

    private var wideRing: some View {
        HStack(spacing: 10) {
            PurRing(share: block.share, line: 4, dot: true) {
                if compact { Text(block.text).font(.system(size: 14, weight: .semibold)).minimumScaleFactor(0.5).lineLimit(1).padding(8) }
            }
            .aspectRatio(1, contentMode: .fit)
            .frame(maxWidth: 64, maxHeight: 64)
            VStack(alignment: .leading, spacing: 0) {
                Leise(block.label, size: 12.5, lines: 2)
                if !compact {
                    Text(block.text).bigNumber(23)
                    if !block.sub.isEmpty { Leise(block.sub.pur, size: 12.5) }
                }
            }
            Spacer(minLength: 0)
        }
        .frame(maxHeight: .infinity)
    }

    private var number: some View {
        VStack(alignment: .leading, spacing: 0) {
            Leise(block.label, size: 12.5)
            if compact && block.share >= 0 {
                // Mit Balken ist es für drei Zeilen zu eng
                PurZahl(value: block.text, unit: block.sub.pur, size: 24)
            } else {
                Text(block.text).bigNumber(compact ? 24 : 30)
                if !block.sub.isEmpty { Leise(block.sub.pur, size: 12.5) }
            }
            Spacer(minLength: 0)
            if block.share >= 0 { PurStrecke(share: block.share, dot: 9) }
        }
    }

    private var list: some View {
        VStack(alignment: .leading, spacing: 5) {
            Leise(block.label, size: 12.5)
            if block.items.isEmpty {
                Text(block.text.isEmpty ? "Nichts offen" : block.text).font(.system(size: 14, weight: .medium))
            }
            ForEach(Array(block.items.prefix(max(1, lines)).enumerated()), id: \.offset) { _, item in
                HStack(spacing: 7) {
                    PurKreis(done: item.done, size: 14)
                    Text(item.text)
                        .font(.system(size: 13, weight: .medium))
                        .foregroundStyle(item.done ? Pur.muted : Color.primary)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 0)
        }
    }

    @ViewBuilder
    private var countdownValue: some View {
        if let target = block.target {
            let cal = Calendar.current
            let days = cal.dateComponents([.day], from: cal.startOfDay(for: now), to: cal.startOfDay(for: target)).day ?? 0
            let size: CGFloat = tight ? 19 : compact ? 24 : 30
            if target <= now {
                Text("Jetzt").bigNumber(size)
            } else if days >= 2 {
                PurZahl(value: "\(days)", unit: "Tage", size: size)
            } else if days == 1 {
                Text("Morgen").bigNumber(size)
            } else {
                Text(target, style: .timer).bigNumber(size)
            }
        } else {
            Text(block.text).font(.system(size: 14, weight: .medium)).foregroundStyle(Pur.muted)
        }
    }

    private var countdown: some View {
        VStack(alignment: .leading, spacing: 0) {
            Leise(block.label, size: 12.5)
            countdownValue
            if !block.sub.isEmpty && block.target != nil { Leise(block.sub.pur, size: 12.5) }
            Spacer(minLength: 0)
        }
    }

    private var text: some View {
        PurSatz(block.text, size: compact ? 15 : 19, lines: 6)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    private var button: some View {
        let label = PurPille(main: true, height: compact ? 36 : 40) {
            Text(block.text)
                .font(.system(size: tight ? 11 : compact ? 15 : 17, weight: .semibold))
                .lineLimit(tight ? 2 : 1)
                .multilineTextAlignment(.center)
                .minimumScaleFactor(0.6)
        }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        return Group {
            if linked, let url = block.link { Link(destination: url) { label } } else { label }
        }
    }
}

struct BaukastenWidget: Widget {
    static let kind = "AntonOSBaukasten"

    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: Self.kind, intent: BaukastenConfigIntent.self, provider: BaukastenProvider()) { entry in
            // „hell“ folgt dem iPhone, „gruen“ (früher eine grüne Fläche) ist immer hell, „dunkel“ immer dunkel
            let look = entry.widget?.look ?? "hell"
            let scheme: ColorScheme? = look == "dunkel" ? .dark : look == "gruen" ? .light : nil
            let first = entry.widget?.rows.flatMap { $0 }.first { !$0.url.isEmpty }
            Group {
                if let scheme {
                    BaukastenView(entry: entry).environment(\.colorScheme, scheme).widgetBackground { Pur.paper.environment(\.colorScheme, scheme) }
                } else {
                    BaukastenView(entry: entry).widgetBackground()
                }
            }
            .widgetURL(first?.link ?? AppLink.page("baukasten"))
        }
        .configurationDisplayName("Baukasten")
        .description("Dein selbst gebautes Widget aus Daywerk. Lange drücken zum Auswählen.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
        .contentMarginsDisabled()
    }
}
