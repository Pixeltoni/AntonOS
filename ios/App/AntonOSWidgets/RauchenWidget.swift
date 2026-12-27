import AppIntents
import SwiftUI
import WidgetKit

/* ---------- Rauchen: Zigaretten zählen ----------
   Zeigt den Zähler aus dem Stand der App (`WidgetSnapshot.smoking`, src/lib/smoking.ts).
   „+1“ trägt eine Zigarette ein, „−“ nimmt die letzte von heute wieder weg. Jeder Tipp landet als
   Aktion `cigarette` in der Warteschlange; die App übernimmt sie (`resolveCigaretteActions`),
   bis dahin zählt `WidgetStore.load` schon mit. */

struct LogCigaretteIntent: AppIntent {
    static let title: LocalizedStringResource = "Zigarette eintragen"
    static let isDiscoverable: Bool = false

    @Parameter(title: "Eine mehr") var plus: Bool

    init() {}

    init(plus: Bool) {
        self.plus = plus
    }

    func perform() async throws -> some IntentResult {
        WidgetStore.enqueue(kind: "cigarette", id: "rauchen", done: plus)
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}

struct RauchenEntry: TimelineEntry {
    let date: Date
    let smoking: WSmoking?
    var empty = false
}

struct RauchenProvider: TimelineProvider {
    private func entry(preview: Bool) -> RauchenEntry {
        if preview { return RauchenEntry(date: Date(), smoking: Snapshot.preview.smoking) }
        guard let snap = WidgetStore.load() else { return RauchenEntry(date: Date(), smoking: Snapshot.preview.smoking, empty: true) }
        return RauchenEntry(date: Date(), smoking: snap.smoking ?? WSmoking(today: 0, limit: 0, lastAt: nil, week: Array(repeating: 0, count: 7), price: 0.45))
    }

    func placeholder(in context: Context) -> RauchenEntry { RauchenEntry(date: Date(), smoking: Snapshot.preview.smoking) }

    func getSnapshot(in context: Context, completion: @escaping (RauchenEntry) -> Void) {
        completion(entry(preview: context.isPreview))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<RauchenEntry>) -> Void) {
        let now = Date()
        // Um Mitternacht neu lesen, dann fängt „heute“ wieder bei null an
        let midnight = Calendar.current.date(byAdding: .day, value: 1, to: Calendar.current.startOfDay(for: now)) ?? now.addingTimeInterval(3600)
        completion(Timeline(entries: [entry(preview: false)], policy: .after(midnight.addingTimeInterval(5))))
    }
}

private extension WSmoking {
    var share: Double { limit > 0 ? min(1, Double(today) / Double(limit)) : min(1, Double(today) / 20) }
    var costToday: String { Fmt.money(Double(today) * price) }

    /// „Noch vier im Limit, heute 1,80 €.“
    var limitText: String {
        let cost = today > 0 ? ", heute \(costToday)" : ""
        if limit <= 0 { return today > 0 ? "Heute \(costToday)." : "" }
        if overLimit { return "\(Fmt.wort(today - limit, capital: true)) über dem Limit\(cost)." }
        return today == limit ? "Das Limit ist erreicht\(cost)." : "Noch \(Fmt.wort(limit - today)) im Limit\(cost)."
    }
}

/// Ein Strich je Zigarette bis zum Limit, die letzte ist orange; ohne Limit die letzten 7 Tage
private struct SmokeStrip: View {
    let s: WSmoking

    var body: some View {
        if s.limit > 0 {
            PurSegmente(count: min(max(s.limit, s.today), 24), done: min(s.today, 24), current: s.today > 0 ? min(s.today, 24) - 1 : nil)
        } else {
            PurBalken(week: s.week.map { Double($0) }, height: 16)
        }
    }
}

/// „+ 1“ bzw. „−“
private struct SmokeButton: View {
    let plus: Bool

    var body: some View {
        Button(intent: LogCigaretteIntent(plus: plus)) {
            PurPille(main: plus, width: plus ? nil : 40) {
                if plus { Text("+ 1") } else { Image(systemName: "minus") }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(plus ? "Zigarette eintragen" : "Letzte Zigarette von heute löschen")
    }
}

/// „Letzte vor 47 Min.“, zählt von selbst weiter
private struct SinceText: View {
    let s: WSmoking
    var size: CGFloat = 13

    var body: some View {
        Group {
            if let last = s.last {
                Text("Letzte vor \(Text(last, style: .relative))").monospacedDigit()
            } else {
                Text("Noch keine gezählt")
            }
        }
        .font(.system(size: size))
        .lineLimit(1)
        .minimumScaleFactor(0.7)
    }
}

struct RauchenView: View {
    @Environment(\.widgetFamily) private var family
    let entry: RauchenEntry

    var body: some View {
        if entry.empty {
            EmptyHint()
        } else if let s = entry.smoking {
            switch family {
            case .accessoryCircular:
                PurRing(share: s.share, line: 4) { Text("\(s.today)").bigNumber(22) }.padding(2)
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 1) {
                    Text(s.limit > 0 ? "\(s.today) von \(s.limit) geraucht" : "\(s.today) heute geraucht").font(.system(size: 16, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.75)
                    SinceText(s: s, size: 14).foregroundStyle(Pur.muted)
                    if s.limit > 0 { SmokeStrip(s: s).padding(.top, 4) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            case .systemMedium:
                medium(s)
            default:
                small(s)
            }
        }
    }

    private func buttons(_ s: WSmoking) -> some View {
        HStack(spacing: 7) {
            if s.today > 0 { SmokeButton(plus: false) }
            SmokeButton(plus: true)
        }
    }

    private func small(_ s: WSmoking) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            PurZahl(value: "\(s.today)", unit: s.limit > 0 ? "von \(s.limit)" : "heute", size: 40).contentTransition(.numericText())
            Spacer(minLength: 0)
            SmokeStrip(s: s)
            SinceText(s: s).foregroundStyle(Pur.muted).padding(.top, 6)
            Spacer(minLength: 0)
            buttons(s)
        }
        .purFrame()
    }

    private func medium(_ s: WSmoking) -> some View {
        HStack(alignment: .top, spacing: 16) {
            VStack(alignment: .leading, spacing: 0) {
                Text("\(s.today)").bigNumber(60).contentTransition(.numericText())
                Leise(s.limit > 0 ? "von \(s.limit) heute" : "heute")
            }
            .frame(width: 82, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                SinceText(s: s, size: 17).fontWeight(.semibold)
                if !s.limitText.isEmpty { Leise(s.limitText, size: 15, lines: 2) }
                Spacer(minLength: 0)
                SmokeStrip(s: s)
                Spacer(minLength: 0)
                buttons(s)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
        .purFrame()
    }
}

struct RauchenWidget: Widget {
    static let kind = "AntonOSRauchen"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: Self.kind, provider: RauchenProvider()) { entry in
            RauchenView(entry: entry).widgetBackground().widgetURL(AppLink.page("rauchen"))
        }
        .configurationDisplayName("Rauchen")
        .description("Zigaretten mit einem Tipp zählen, mit Limit, Kosten und wann die letzte war.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
    }
}
