import AppIntents
import SwiftUI
import WidgetKit

/* ---------- Lernkarten zum Umdrehen ----------
   Zeigt die nächste fällige Karte aus dem Stand der App (`WidgetSnapshot.cards` in src/lib/widgets.ts).
   Tippen dreht sie um (die umgedrehte Karte steht unter `karten.umgedreht` im gemeinsamen Speicher),
   danach „Nochmal“ oder „Wusste ich“. Die Bewertung landet als Aktion `card` in der Warteschlange;
   die App rechnet sie mit derselben Spaced-Repetition-Logik wie in der Lern-Sitzung (src/lib/srs.ts).
   Bis dahin blendet `WidgetStore.load` gewusste Karten aus und hängt „Nochmal“-Karten hinten an. */

enum KartenZustand {
    static let flippedKey = "karten.umgedreht"

    static var flipped: String? { WidgetStore.defaults?.string(forKey: flippedKey) }

    /// Umdrehen bzw. wieder zurückdrehen
    static func flip(_ id: String) {
        if flipped == id {
            WidgetStore.defaults?.removeObject(forKey: flippedKey)
        } else {
            WidgetStore.defaults?.set(id, forKey: flippedKey)
        }
    }

    static func clear() {
        WidgetStore.defaults?.removeObject(forKey: flippedKey)
    }
}

struct FlipCardIntent: AppIntent {
    static let title: LocalizedStringResource = "Lernkarte umdrehen"
    static let isDiscoverable: Bool = false

    @Parameter(title: "Karte") var cardID: String

    init() {}

    init(id: String) {
        self.cardID = id
    }

    func perform() async throws -> some IntentResult {
        KartenZustand.flip(cardID)
        WidgetCenter.shared.reloadTimelines(ofKind: KartenWidget.kind)
        return .result()
    }
}

struct RateCardIntent: AppIntent {
    static let title: LocalizedStringResource = "Lernkarte bewerten"
    static let isDiscoverable: Bool = false

    @Parameter(title: "Karte") var cardID: String
    @Parameter(title: "Gewusst") var known: Bool

    init() {}

    init(id: String, known: Bool) {
        self.cardID = id
        self.known = known
    }

    func perform() async throws -> some IntentResult {
        WidgetStore.enqueue(kind: "card", id: cardID, done: known)
        KartenZustand.clear()
        WidgetCenter.shared.reloadTimelines(ofKind: KartenWidget.kind)
        return .result()
    }
}

/// Knopf „Nochmal“ bzw. „Wusste ich“, schmal nur der Haken
private struct RateButton: View {
    let card: WCard
    let known: Bool
    var short = false
    var height: CGFloat = 34

    var body: some View {
        Button(intent: RateCardIntent(id: card.id, known: known)) {
            PurPille(main: known, height: height) {
                if known && short { Image(systemName: "checkmark") } else { Text(known ? "Wusste ich" : "Nochmal") }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(known ? "Wusste ich" : "Nochmal")
    }
}

/// Homescreen: Vorderseite zum Antippen, Rückseite mit Bewertung
private struct HomeCard: View {
    let card: WCard?
    let flipped: Bool
    let left: Int
    let empty: Bool
    let large: Bool

    /// „Lineare Algebra, noch sieben“ bzw. „Sieben fällig“
    private func head(_ card: WCard) -> String {
        if large && !card.course.isEmpty { return left > 0 ? "\(card.course), noch \(Fmt.wort(left))" : card.course }
        return "\(Fmt.wort(max(left, 1), capital: true)) fällig"
    }

    var body: some View {
        if empty {
            EmptyHint()
        } else if let card {
            if flipped {
                VStack(alignment: .leading, spacing: 5) {
                    if large { Leise(head(card)) }
                    if large {
                        PurSatz(card.front, card.back, size: 18, lines: 3)
                    } else {
                        PurSatz(card.back, size: 17, lines: 4)
                    }
                    Spacer(minLength: 0)
                    HStack(spacing: 7) {
                        RateButton(card: card, known: false)
                        RateButton(card: card, known: true, short: !large)
                    }
                }
                .purFrame()
            } else {
                Button(intent: FlipCardIntent(id: card.id)) {
                    VStack(alignment: .leading, spacing: 5) {
                        Leise(head(card))
                        PurSatz(card.front, size: large ? 20 : 18, lines: large ? 3 : 4)
                        Spacer(minLength: 0)
                        Leise("Antippen dreht um")
                    }
                    .purFrame()
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        } else if left > 0 {
            // Das Widget kennt nur die ersten Karten – die nächsten bringt Daywerk beim Öffnen mit
            PurSatz("Weitere Karten warten.", "Antippen öffnet Daywerk mit den nächsten.", size: 19, lines: 5).purFrame()
        } else {
            PurSatz("Alles gelernt.", "Heute ist keine Karte mehr fällig.", size: 19, lines: 5).purFrame()
        }
    }
}

/// Sperrbildschirm: zwei Zeilen Vorderseite, umgedreht die Rückseite mit zwei kleinen Knöpfen
private struct LockCard: View {
    let card: WCard?
    let flipped: Bool
    let left: Int

    private var due: String { "\(Fmt.wort(max(left, 1), capital: true)) fällig" }

    var body: some View {
        if let card {
            if flipped {
                VStack(alignment: .leading, spacing: 4) {
                    Text(card.back).font(.system(size: 14, weight: .semibold)).lineLimit(2).minimumScaleFactor(0.75)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    HStack(spacing: 6) {
                        RateButton(card: card, known: false, height: 24)
                        RateButton(card: card, known: true, short: true, height: 24)
                    }
                }
            } else {
                Button(intent: FlipCardIntent(id: card.id)) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(card.front).font(.system(size: 15, weight: .semibold)).lineLimit(2).minimumScaleFactor(0.75)
                        Leise(due)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .buttonStyle(.plain)
            }
        } else {
            VStack(alignment: .leading, spacing: 1) {
                Text(left > 0 ? "Weitere Karten warten" : "Alles gelernt").font(.system(size: 16, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.75)
                Leise(left > 0 ? due : "Heute ist keine Karte fällig")
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

struct KartenView: View {
    let entry: SnapshotEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        let card = entry.snapshot.cards?.first
        let flipped = card != nil && KartenZustand.flipped == card?.id
        let left = entry.snapshot.cardsDue ?? 0
        if family == .accessoryRectangular {
            LockCard(card: card, flipped: flipped, left: left)
        } else {
            HomeCard(card: card, flipped: flipped, left: left, empty: entry.empty, large: family != .systemSmall)
        }
    }
}

struct KartenWidget: Widget {
    static let kind = "AntonOSKarten"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: Self.kind, provider: SnapshotProvider()) { entry in
            KartenView(entry: entry).widgetBackground().widgetURL(AppLink.page("lernen"))
        }
        .configurationDisplayName("Lernkarten")
        .description("Fällige Karte umdrehen und bewerten, ohne die App zu öffnen.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}
