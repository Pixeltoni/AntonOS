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
        return WCustom(id: "beispiel", name: "Mein Widget", size: "mittel", look: "dunkel", rows: [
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

private let brandGreen = Color(hex: "#2BB85D")

struct BaukastenView: View {
    @Environment(\.widgetFamily) private var family
    let entry: BaukastenEntry

    var body: some View {
        if let w = entry.widget, !w.rows.isEmpty {
            let small = family == .systemSmall
            VStack(spacing: 6) {
                ForEach(Array(w.rows.enumerated()), id: \.offset) { _, row in
                    HStack(spacing: 6) {
                        ForEach(Array(row.enumerated()), id: \.offset) { _, block in
                            BlockCell(block: block, lines: w.lines, now: entry.date, compact: small || row.count > 1, linked: !small, look: w.look)
                        }
                    }
                    .frame(maxHeight: .infinity)
                }
            }
            .padding(12)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            VStack(alignment: .leading, spacing: 6) {
                Image(systemName: "square.grid.2x2").font(.title3).foregroundStyle(brandGreen)
                Text("Widget-Baukasten").font(.subheadline.weight(.semibold))
                Text("Bau dir in Daywerk unter „Widget-Baukasten“ ein eigenes Widget.").font(.caption).foregroundStyle(.secondary)
            }
            .padding(14)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }
}

/// Ein Kästchen im Widget
struct BlockCell: View {
    let block: WCustomBlock
    let lines: Int
    let now: Date
    /// Halbe Breite oder kleines Widget
    let compact: Bool
    /// Eigene Links gehen nur im mittleren und großen Widget
    let linked: Bool
    let look: String

    private var tint: Color { Color(hex: block.color) }
    private var tile: Color { look == "hell" ? Color.primary.opacity(0.06) : Color.white.opacity(0.1) }

    var body: some View {
        if block.kind == "knopf" {
            button
        } else if linked, let url = block.link {
            Link(destination: url) { content }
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
        .padding(8)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(tile))
    }

    private var caption: some View {
        Text(block.label)
            .font(.system(size: 11, weight: .semibold))
            .foregroundStyle(.secondary)
            .lineLimit(1)
    }

    private var ring: some View {
        GeometryReader { geo in
            let side = max(20, min(geo.size.width, geo.size.height - (compact ? 14 : 0)))
            let stroke = max(4, side / 8)
            let circle = ZStack {
                Circle().stroke(tint.opacity(0.22), lineWidth: stroke)
                Circle()
                    .trim(from: 0, to: min(max(block.share, 0), 1))
                    .stroke(tint, style: StrokeStyle(lineWidth: stroke, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Text(block.text)
                    .font(.system(size: max(9, side / 4.2), weight: .bold, design: .rounded))
                    .minimumScaleFactor(0.5)
                    .lineLimit(1)
                    .padding(stroke + 2)
            }
            .frame(width: side - stroke, height: side - stroke)
            if compact {
                VStack(spacing: 3) {
                    circle
                    caption
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                HStack(spacing: 12) {
                    circle
                    VStack(alignment: .leading, spacing: 2) {
                        caption
                        Text(block.text).font(.system(size: 22, weight: .bold, design: .rounded)).lineLimit(1).minimumScaleFactor(0.6)
                        if !block.sub.isEmpty { Text(block.sub).font(.caption2).foregroundStyle(.secondary).lineLimit(1) }
                    }
                    Spacer(minLength: 0)
                }
                .frame(maxHeight: .infinity)
            }
        }
    }

    private var number: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 4) {
                Circle().fill(tint).frame(width: 6, height: 6)
                caption
            }
            Spacer(minLength: 0)
            Text(block.text)
                .font(.system(size: compact ? 24 : 30, weight: .bold, design: .rounded))
                .minimumScaleFactor(0.5)
                .lineLimit(1)
            if !block.sub.isEmpty { Text(block.sub).font(.system(size: 10)).foregroundStyle(.secondary).lineLimit(1) }
            if block.share >= 0 {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule().fill(tint.opacity(0.22))
                        Capsule().fill(tint).frame(width: geo.size.width * min(max(block.share, 0), 1))
                    }
                }
                .frame(height: 4)
                .padding(.top, 2)
            }
        }
    }

    private var list: some View {
        VStack(alignment: .leading, spacing: 3) {
            caption
            if block.items.isEmpty {
                Text(block.text.isEmpty ? "Nichts offen" : block.text).font(.system(size: 12)).foregroundStyle(.secondary)
            }
            ForEach(Array(block.items.prefix(max(1, lines)).enumerated()), id: \.offset) { _, item in
                HStack(spacing: 6) {
                    Image(systemName: item.done ? "checkmark.circle.fill" : "circle")
                        .font(.system(size: 11))
                        .foregroundStyle(item.done ? brandGreen : Color(hex: item.color))
                    Text(item.text)
                        .font(.system(size: 12))
                        .strikethrough(item.done)
                        .foregroundStyle(item.done ? Color.secondary : Color.primary)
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
            if target <= now {
                Text("jetzt")
            } else if days >= 2 {
                HStack(alignment: .firstTextBaseline, spacing: 3) {
                    Text("\(days)")
                    Text("Tage").font(.system(size: 12, weight: .semibold))
                }
            } else if days == 1 {
                Text("morgen")
            } else {
                Text(target, style: .timer).monospacedDigit()
            }
        } else {
            Text(block.text).font(.system(size: 13, weight: .semibold)).foregroundStyle(.secondary)
        }
    }

    private var countdown: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 4) {
                Image(systemName: "hourglass").font(.system(size: 10, weight: .bold)).foregroundStyle(tint)
                caption
            }
            Spacer(minLength: 0)
            countdownValue
                .font(.system(size: compact ? 22 : 28, weight: .bold, design: .rounded))
                .minimumScaleFactor(0.5)
                .lineLimit(1)
            if !block.sub.isEmpty && block.target != nil { Text(block.sub).font(.system(size: 10)).foregroundStyle(.secondary).lineLimit(1) }
        }
    }

    private var text: some View {
        Text(block.text)
            .font(.system(size: compact ? 14 : 18, weight: .semibold, design: .rounded))
            .minimumScaleFactor(0.6)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    private var button: some View {
        let label = HStack(spacing: 6) {
            if !block.icon.isEmpty { Image(systemName: block.icon).font(.system(size: 14, weight: .bold)) }
            Text(block.text).font(.system(size: 13, weight: .bold)).lineLimit(2).minimumScaleFactor(0.7)
        }
        .foregroundStyle(look == "gruen" ? Color(hex: "#145C2E") : .white)
        .padding(8)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(look == "gruen" ? Color.white : brandGreen))
        return Group {
            if linked, let url = block.link { Link(destination: url) { label } } else { label }
        }
    }
}

struct BaukastenWidget: Widget {
    static let kind = "AntonOSBaukasten"

    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: Self.kind, intent: BaukastenConfigIntent.self, provider: BaukastenProvider()) { entry in
            let look = entry.widget?.look ?? "dunkel"
            let first = entry.widget?.rows.flatMap { $0 }.first { !$0.url.isEmpty }
            Group {
                if look == "hell" {
                    BaukastenView(entry: entry).widgetBackground(tint: brandGreen)
                } else if look == "gruen" {
                    BaukastenView(entry: entry).environment(\.colorScheme, .dark).widgetBackground(Color(hex: "#1F9D50"))
                } else {
                    BaukastenView(entry: entry).environment(\.colorScheme, .dark).widgetBackground(hero: true)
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
