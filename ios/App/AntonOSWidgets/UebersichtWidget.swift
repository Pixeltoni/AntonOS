import SwiftUI
import WidgetKit

/* ---------- Übersicht: alles Wichtige des Tages in einem extragroßen Widget ----------
   Liest denselben Stand wie die übrigen Widgets (`WidgetStore.load`, gerechnet in src/lib/widgets.ts
   und src/lib/widgetday.ts) – neue Felder braucht es nicht. Größen:
   - Groß (4×4) auf iPhone und iPad
   - Extragroß (iPad, quer)
   - Extragroß hochkant (iPhone, 4×6, ab iOS 27 – nur mit Xcode 27 gebaut, sonst fehlt die Größe) */

/// Kachel wie im Cockpit: leicht helle Fläche, Tippen öffnet die Seite
private struct UTile<Content: View>: View {
    let page: String
    @ViewBuilder var content: Content

    var body: some View {
        Link(destination: AppLink.page(page)) {
            content
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .background(Color.white.opacity(0.16), in: RoundedRectangle(cornerRadius: 14))
        }
    }
}

/// Kennzahl mit Symbol, großer Zahl und Unterzeile
private struct UStat: View {
    let icon: String
    let label: String
    let value: String
    let detail: String

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 3) {
                Image(systemName: icon).font(.system(size: 9, weight: .bold))
                Text(label).font(.system(size: 10, weight: .semibold))
            }
            .foregroundStyle(.primary.opacity(0.85))
            Text(value).bigNumber(19)
            Text(detail).font(.system(size: 9.5, weight: .medium)).foregroundStyle(.primary.opacity(0.8))
        }
        .lineLimit(1)
        .minimumScaleFactor(0.8)
    }
}

/// Überschrift eines Abschnitts mit Zähler rechts
private struct UHeader: View {
    let title: String
    let icon: String
    var count: String = ""

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: icon)
            Text(title.uppercased())
            Spacer(minLength: 4)
            if !count.isEmpty { Text(count) }
        }
        .font(.system(size: 9.5, weight: .bold, design: .rounded))
        .foregroundStyle(.primary.opacity(0.8))
        .lineLimit(1)
    }
}

/// Kleine Pille unten: Countdown, Einkauf, Lernkarten, Training
private struct UChip: View {
    let page: String
    let icon: String
    let text: String

    var body: some View {
        Link(destination: AppLink.page(page)) {
            HStack(spacing: 4) {
                Image(systemName: icon).font(.system(size: 10, weight: .bold))
                Text(text).font(.system(size: 11, weight: .semibold, design: .rounded)).lineLimit(1)
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 5)
            .background(Color.white.opacity(0.16), in: Capsule())
        }
    }
}

/// Termin als Zeile in Schriftfarbe (Bereichsfarben gingen auf dem Verlauf unter)
private struct UEventRow: View {
    let item: WAgenda
    let now: Date

    var body: some View {
        HStack(spacing: 7) {
            Capsule().fill(Color.primary.opacity(0.85)).frame(width: 3)
            VStack(alignment: .leading, spacing: 0) {
                Text(item.title).font(.system(size: 12, weight: .semibold)).lineLimit(1)
                Text(subtitle).font(.system(size: 10, weight: .medium)).foregroundStyle(.primary.opacity(0.8)).lineLimit(1)
            }
            Spacer(minLength: 0)
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private var subtitle: String {
        var parts: [String] = []
        if item.day != WidgetStore.dayString(now) { parts.append("Morgen") }
        parts.append(item.timeText)
        if !item.location.isEmpty { parts.append(item.location) }
        return parts.joined(separator: " · ")
    }
}

struct UebersichtView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SnapshotEntry

    private var snap: Snapshot { entry.snapshot }
    private var isWide: Bool { family == .systemExtraLarge }
    private var isTall: Bool {
        #if compiler(>=6.4)
        if #available(iOS 27.0, *) { return family == .systemExtraLargePortrait }
        #endif
        return false
    }

    var body: some View {
        if entry.empty {
            EmptyHint()
        } else if isWide {
            wide
        } else {
            tall
        }
    }

    /* ---------- Hochkant: groß (4×4) und iPhone extragroß (4×6) ---------- */

    private var tall: some View {
        VStack(alignment: .leading, spacing: isTall ? 12 : 9) {
            header
            HStack(spacing: 6) { tiles }
                .frame(height: 58)
            now
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 6) { events(isTall ? 4 : 3) }
                    .frame(maxWidth: .infinity, alignment: .topLeading)
                VStack(alignment: .leading, spacing: 7) { tasks(isTall ? 5 : 3) }
                    .frame(maxWidth: .infinity, alignment: .topLeading)
            }
            if isTall {
                habits(7)
                shopping(6)
            }
            Spacer(minLength: 0)
            chips
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    /* ---------- Quer: iPad extragroß ---------- */

    private var wide: some View {
        VStack(alignment: .leading, spacing: 10) {
            header
            HStack(alignment: .top, spacing: 16) {
                VStack(alignment: .leading, spacing: 8) {
                    VStack(spacing: 6) {
                        HStack(spacing: 6) { tiles.prefix2 }
                        HStack(spacing: 6) { tiles.suffix2 }
                    }
                    .frame(maxHeight: .infinity)
                    chips
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                VStack(alignment: .leading, spacing: 9) {
                    now
                    VStack(alignment: .leading, spacing: 6) { events(4) }
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                VStack(alignment: .leading, spacing: 9) {
                    VStack(alignment: .leading, spacing: 7) { tasks(4) }
                    habits(6)
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }
    }

    /* ---------- Bausteine ---------- */

    private var header: some View {
        HStack(alignment: .center, spacing: 6) {
            Text(Fmt.weekday(entry.date)).bigNumber(20).layoutPriority(1)
            Text(Fmt.longDay(entry.date)).font(.system(size: 12, weight: .semibold)).foregroundStyle(.primary.opacity(0.85)).lineLimit(1)
            Spacer(minLength: 6)
            Link(destination: AppLink.page("wecker")) {
                HStack(spacing: 4) {
                    Image(systemName: alarmDate == nil ? "alarm" : "alarm.fill")
                    Text(alarmText)
                }
                .font(.system(size: 12, weight: .bold, design: .rounded))
                .padding(.horizontal, 9)
                .padding(.vertical, 5)
                .background(Color.white.opacity(0.16), in: Capsule())
            }
        }
    }

    private var alarmDate: Date? { snap.alarm?.next(after: entry.date)?.date }

    private var alarmText: String {
        guard let date = alarmDate else { return "Kein Wecker" }
        let label = Fmt.dayLabel(date, now: entry.date)
        return label == "Heute" ? Fmt.time(date) : "\(label) \(Fmt.time(date))"
    }

    private var ringShare: Double {
        let rings = snap.rings
        guard !rings.isEmpty else { return 0 }
        return rings.map { min(max($0.share, 0), 1) }.reduce(0, +) / Double(rings.count)
    }

    /// Vier Kacheln: Ringe, Gewohnheiten, Geld (oder Aufgaben), Wasser (oder Lernkarten)
    private var tiles: UTiles {
        UTiles(
            first: AnyView(UTile(page: "heute") {
                HStack(spacing: 6) {
                    RingsView(rings: snap.rings, lineWidth: 4, onGradient: true).frame(width: 34, height: 34)
                    VStack(alignment: .leading, spacing: 0) {
                        Text("\(Int((ringShare * 100).rounded())) %").bigNumber(17)
                        Text(snap.ringsClosed ? "geschlossen" : "Ringe").font(.system(size: 9.5, weight: .medium)).foregroundStyle(.primary.opacity(0.8))
                    }
                    .lineLimit(1)
                }
                .frame(maxHeight: .infinity)
            }),
            second: AnyView(UTile(page: "gewohnheiten") {
                UStat(icon: "checkmark.seal.fill", label: "Gewohnheiten", value: "\(snap.habitsDone)/\(snap.habits.count)", detail: snap.bestHabit.map { "Serie \($0.streak)" } ?? "heute")
            }),
            third: AnyView(moneyTile),
            fourth: AnyView(fourthTile)
        )
    }

    @ViewBuilder private var moneyTile: some View {
        if let budget = snap.budget, snap.moneyLocked != true {
            UTile(page: "finanzen") {
                UStat(icon: "eurosign.circle.fill", label: budget.budget > 0 ? "Noch frei" : "Saldo", value: Fmt.money(budget.available), detail: budget.budget > 0 ? "\(Fmt.money(budget.perDay)) am Tag" : budget.month)
            }
        } else {
            UTile(page: "aufgaben") {
                UStat(icon: "checklist", label: "Aufgaben", value: "\(snap.tasksOpen)", detail: "offen")
            }
        }
    }

    @ViewBuilder private var fourthTile: some View {
        if let water = snap.water {
            UTile(page: "essen") {
                UStat(icon: "drop.fill", label: "Wasser", value: Fmt.number((water.ml / 100).rounded() / 10) + " l", detail: "von \(Fmt.number((water.goal / 100).rounded() / 10)) l")
            }
        } else if let training = snap.training {
            UTile(page: "training") {
                UStat(icon: "dumbbell.fill", label: "Training", value: "\(training.weekDone)/\(training.weekGoal)", detail: training.doneToday ? "heute erledigt" : "diese Woche")
            }
        } else {
            UTile(page: "lernen") {
                UStat(icon: "rectangle.stack.fill", label: "Lernkarten", value: "\(snap.cardsDue ?? 0)", detail: "fällig")
            }
        }
    }

    /// Was gerade läuft oder als Nächstes kommt, mit Balken bis zum Wechsel
    private var now: some View {
        let status = BandStatus(snapshot: snap, now: entry.date)
        return Link(destination: AppLink.page("kalender")) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Image(systemName: status.current == nil ? "clock" : "play.circle.fill").font(.system(size: 13, weight: .bold))
                    Text(status.headline).font(.system(size: 14, weight: .bold, design: .rounded)).lineLimit(1)
                    Spacer(minLength: 4)
                    Text(status.short).font(.system(size: 11, weight: .medium)).foregroundStyle(.primary.opacity(0.85)).lineLimit(1)
                }
                if let span = status.span {
                    ProgressView(timerInterval: span, countsDown: false) { EmptyView() } currentValueLabel: { EmptyView() }
                        .progressViewStyle(.linear)
                        .tint(Color.primary)
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.white.opacity(0.16), in: RoundedRectangle(cornerRadius: 14))
        }
    }

    @ViewBuilder private func events(_ count: Int) -> some View {
        let items = snap.upcoming(at: entry.date)
        UHeader(title: "Termine", icon: "calendar", count: items.isEmpty ? "" : "\(items.count)")
        if items.isEmpty {
            Text("Nichts mehr geplant").font(.system(size: 11, weight: .medium)).foregroundStyle(.primary.opacity(0.85))
        } else {
            ForEach(Array(items.prefix(count).enumerated()), id: \.offset) { _, item in
                UEventRow(item: item, now: entry.date)
            }
        }
    }

    @ViewBuilder private func tasks(_ count: Int) -> some View {
        UHeader(title: "Aufgaben", icon: "checklist", count: snap.tasksOpen > 0 ? "\(snap.tasksOpen) offen" : "")
        if snap.tasks.isEmpty {
            Text("Keine Aufgaben für heute").font(.system(size: 11, weight: .medium)).foregroundStyle(.primary.opacity(0.85))
        } else {
            ForEach(snap.tasks.prefix(count), id: \.id) { TaskRow(task: $0) }
        }
    }

    /// Gewohnheiten als Knöpfe nebeneinander – Tippen hakt ab bzw. zählt eine Portion
    @ViewBuilder private func habits(_ count: Int) -> some View {
        if !snap.habits.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                UHeader(title: "Gewohnheiten", icon: "checkmark.seal.fill", count: "\(snap.habitsDone)/\(snap.habits.count)")
                HStack(spacing: 8) {
                    ForEach(snap.habitSlots(count), id: \.id) { habit in
                        Button(intent: habit.tapIntent) { HabitCheck(habit: habit, size: 32) }
                            .buttonStyle(.plain)
                    }
                    Spacer(minLength: 0)
                }
            }
        }
    }

    @ViewBuilder private func shopping(_ count: Int) -> some View {
        let open = snap.shopping.filter { !$0.done }
        if !open.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                UHeader(title: "Einkauf", icon: "cart.fill", count: "\(snap.shoppingOpen) offen")
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], alignment: .leading, spacing: 7) {
                    ForEach(open.prefix(count), id: \.id) { ShoppingRow(item: $0) }
                }
            }
        }
    }

    /// Nächster Countdown (Prüfung oder Reise)
    private var countdown: WCountdown? {
        switch (snap.exam, snap.trip) {
        case let (exam?, trip?): return trip.date < exam.date ? trip : exam
        case let (exam?, nil): return exam
        case let (nil, trip?): return trip
        default: return nil
        }
    }

    private var chips: some View {
        HStack(spacing: 6) {
            if let item = countdown, let days = WidgetStore.daysUntil(item.date, from: entry.date) {
                UChip(page: item.kind == "trip" ? "reisen" : "pruefungen", icon: item.kind == "trip" ? "airplane" : "graduationcap.fill", text: days <= 0 ? "\(item.title) heute" : "\(item.title) in \(days) T.")
            }
            if snap.shoppingOpen > 0 && !isTall {
                UChip(page: "einkauf", icon: "cart.fill", text: "\(snap.shoppingOpen)")
            }
            if let due = snap.cardsDue, due > 0 {
                UChip(page: "lernen", icon: "rectangle.stack.fill", text: "\(due)")
            }
            Spacer(minLength: 0)
        }
    }
}

/// Die vier Kacheln, damit iPad-quer sie als 2×2 und hochkant als Reihe zeigen kann
private struct UTiles: View {
    let first: AnyView
    let second: AnyView
    let third: AnyView
    let fourth: AnyView

    var body: some View {
        first
        second
        third
        fourth
    }

    var prefix2: some View {
        Group {
            first
            second
        }
    }

    var suffix2: some View {
        Group {
            third
            fourth
        }
    }
}

struct UebersichtWidget: Widget {
    static var families: [WidgetFamily] {
        var list: [WidgetFamily] = [.systemLarge, .systemExtraLarge]
        #if compiler(>=6.4)
        if #available(iOS 27.0, *) { list.append(.systemExtraLargePortrait) }
        #endif
        return list
    }

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AntonOSUebersicht", provider: TaktProvider()) { entry in
            UebersichtView(entry: entry).widgetBackground(.graphit).widgetURL(AppLink.page("heute"))
        }
        .configurationDisplayName("Übersicht")
        .description("Alles Wichtige auf einen Blick: Wecker, Ringe, Gewohnheiten, Geld, was gerade läuft, Termine, Aufgaben und Countdowns.")
        .supportedFamilies(Self.families)
    }
}
