import AppIntents
import SwiftUI
import WidgetKit

/* ---------- Rauchen: Zigaretten zählen ----------
   Zeigt den Zähler aus dem Stand der App (`WidgetSnapshot.smoking`, src/lib/smoking.ts).
   „+1“ trägt eine Zigarette ein, „−“ nimmt die letzte von heute wieder weg. Jeder Tipp landet als
   Aktion `cigarette` in der Warteschlange; die App übernimmt sie (`resolveCigaretteActions`),
   bis dahin zählt `WidgetStore.load` schon mit. Dunkle Hero-Karte wie oben auf der Seite in der App. */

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

private let rauchGruen = Color(hex: "#3FD674")
private let rauchOrange = Color(hex: "#FF9500")
private let rauchRot = Color(hex: "#FF453A")
private let heroText = Color(hex: "#F3F5F2")
private let heroMuted = Color(hex: "#8D958B")

private extension WSmoking {
    var ringColor: Color { overLimit ? rauchRot : (limit > 0 && today == limit ? rauchOrange : rauchGruen) }
    var share: Double { limit > 0 ? min(1, Double(today) / Double(limit)) : min(1, Double(today) / 20) }
    var costToday: String { (Double(today) * price).formatted(.currency(code: "EUR").locale(Fmt.de)) }
}

/// Zahl von heute im Ring, der sich bis zum Limit füllt
private struct CountRing: View {
    let s: WSmoking
    var size: CGFloat = 64
    var line: CGFloat = 7

    var body: some View {
        ZStack {
            Circle().stroke(Color.white.opacity(0.1), lineWidth: line)
            Circle()
                .trim(from: 0, to: s.share)
                .stroke(s.ringColor, style: StrokeStyle(lineWidth: line, lineCap: .round))
                .rotationEffect(.degrees(-90))
            VStack(spacing: -2) {
                Text("\(s.today)")
                    .font(.system(size: size * 0.42, weight: .heavy, design: .rounded))
                    .foregroundStyle(heroText)
                    .contentTransition(.numericText())
                Text(s.limit > 0 ? "von \(s.limit)" : "heute")
                    .font(.system(size: max(9, size * 0.14), weight: .medium))
                    .foregroundStyle(heroMuted)
            }
        }
        .frame(width: size, height: size)
    }
}

/// Die Zigaretten von heute als kleine Zigaretten, freie Plätze bis zum Limit grau
private struct CigaretteRow: View {
    let s: WSmoking
    var max = 10

    var body: some View {
        let slots = Swift.max(s.limit > 0 ? s.limit : 0, s.today)
        let shown = Swift.min(slots, max)
        HStack(spacing: 3) {
            ForEach(0..<shown, id: \.self) { i in
                let smoked = i < s.today
                VStack(spacing: 0) {
                    Capsule().fill(smoked ? Color.white.opacity(0.9) : Color.white.opacity(0.12)).frame(width: 5, height: 13)
                    RoundedRectangle(cornerRadius: 1.5).fill(smoked ? (i >= s.limit && s.limit > 0 ? rauchRot : rauchOrange) : Color.white.opacity(0.12)).frame(width: 5, height: 6)
                }
            }
            if slots > max {
                Text("+\(slots - max)").font(.system(size: 10, weight: .semibold)).foregroundStyle(heroMuted)
            }
        }
    }
}

/// Letzte 7 Tage als Balken, heute zuletzt
private struct SmokeWeek: View {
    let s: WSmoking
    var height: CGFloat = 22

    var body: some View {
        let top = Swift.max(s.week.max() ?? 0, s.limit, 1)
        HStack(alignment: .bottom, spacing: 3) {
            ForEach(Array(s.week.enumerated()), id: \.offset) { i, v in
                let isToday = i == s.week.count - 1
                RoundedRectangle(cornerRadius: 2)
                    .fill(s.limit > 0 && v > s.limit ? rauchRot : (isToday ? rauchGruen : Color.white.opacity(0.3)))
                    .frame(height: v > 0 ? Swift.max(3, height * CGFloat(v) / CGFloat(top)) : 3)
            }
        }
        .frame(height: height, alignment: .bottom)
    }
}

/// „+1“ bzw. „−“
private struct SmokeButton: View {
    let plus: Bool
    var height: CGFloat = 32

    var body: some View {
        Button(intent: LogCigaretteIntent(plus: plus)) {
            Group {
                if plus {
                    HStack(spacing: 3) {
                        Image(systemName: "plus")
                        Text("1")
                    }
                } else {
                    Image(systemName: "minus")
                }
            }
            .font(.system(size: height * 0.45, weight: .bold, design: .rounded))
            .foregroundStyle(plus ? Color.white : heroText)
            .frame(maxWidth: plus ? .infinity : nil)
            .frame(width: plus ? nil : height, height: height)
            .background(plus ? rauchGruen : Color.white.opacity(0.14), in: Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(plus ? "Zigarette eintragen" : "Letzte Zigarette von heute löschen")
    }
}

/// „vor 47 Min.“ – zählt von selbst weiter
private struct SinceText: View {
    let s: WSmoking
    var big = false

    var body: some View {
        if let last = s.last {
            HStack(spacing: 3) {
                Text("Letzte vor")
                Text(last, style: .relative).monospacedDigit()
            }
            .font(big ? .subheadline.weight(.semibold) : .caption2.weight(.medium))
            .foregroundStyle(big ? heroText : heroMuted)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
        } else {
            Text("Noch keine gezählt")
                .font(big ? .subheadline.weight(.semibold) : .caption2)
                .foregroundStyle(heroMuted)
        }
    }
}

struct RauchenView: View {
    @Environment(\.widgetFamily) private var family
    let entry: RauchenEntry

    var body: some View {
        if entry.empty {
            EmptyHint().environment(\.colorScheme, .dark)
        } else if let s = entry.smoking {
            switch family {
            case .accessoryCircular:
                Gauge(value: Double(s.today), in: 0...Double(Swift.max(s.limit > 0 ? s.limit : 20, s.today, 1))) {
                    Image(systemName: "smoke.fill")
                } currentValueLabel: {
                    Text("\(s.today)")
                }
                .gaugeStyle(.accessoryCircular)
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 1) {
                    Label("Rauchen", systemImage: "smoke.fill").font(.caption.weight(.semibold))
                    Text(s.limit > 0 ? "\(s.today) von \(s.limit) heute" : "\(s.today) heute").font(.headline)
                    if let last = s.last {
                        Text("Letzte vor \(Text(last, style: .relative))").font(.caption2).lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            case .systemMedium:
                medium(s)
            default:
                small(s)
            }
        }
    }

    private func small(_ s: WSmoking) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .center, spacing: 8) {
                CountRing(s: s, size: 62, line: 6.5)
                VStack(alignment: .leading, spacing: 2) {
                    Text("RAUCHEN").font(.system(size: 10, weight: .bold)).tracking(0.6).foregroundStyle(rauchGruen)
                    Text(s.costToday).font(.caption.weight(.semibold)).foregroundStyle(heroText)
                    if s.overLimit {
                        Text("über Limit").font(.caption2.weight(.semibold)).foregroundStyle(rauchRot)
                    }
                }
            }
            SinceText(s: s)
            Spacer(minLength: 0)
            HStack(spacing: 6) {
                if s.today > 0 { SmokeButton(plus: false, height: 32) }
                SmokeButton(plus: true, height: 32)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func medium(_ s: WSmoking) -> some View {
        HStack(spacing: 14) {
            CountRing(s: s, size: 104, line: 10)
            VStack(alignment: .leading, spacing: 6) {
                Text("HEUTE GERAUCHT").font(.system(size: 10, weight: .bold)).tracking(0.6).foregroundStyle(rauchGruen)
                SinceText(s: s, big: true)
                HStack(spacing: 6) {
                    Text(s.costToday).font(.caption.weight(.medium)).foregroundStyle(heroMuted)
                    if s.limit > 0 {
                        Text(s.overLimit ? "· \(s.today - s.limit) über Limit" : s.today == s.limit ? "· Limit erreicht" : "· noch \(s.limit - s.today) im Limit")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(s.overLimit ? rauchRot : heroMuted)
                    }
                }
                .lineLimit(1)
                if s.limit > 0 || s.today > 0 { CigaretteRow(s: s) } else { SmokeWeek(s: s, height: 18) }
                Spacer(minLength: 0)
                HStack(spacing: 6) {
                    if s.today > 0 { SmokeButton(plus: false, height: 30) }
                    SmokeButton(plus: true, height: 30)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

struct RauchenWidget: Widget {
    static let kind = "AntonOSRauchen"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: Self.kind, provider: RauchenProvider()) { entry in
            RauchenView(entry: entry).widgetBackground(hero: true).widgetURL(AppLink.page("rauchen"))
        }
        .configurationDisplayName("Rauchen")
        .description("Zigaretten mit einem Tipp zählen – mit Limit, Kosten und wann die letzte war.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
    }
}
