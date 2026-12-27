import SwiftUI
import WidgetKit

/* ---------- Übersicht: alles Wichtige des Tages in einem extragroßen Widget ----------
   Liest denselben Stand wie die übrigen Widgets (`WidgetStore.load`, gerechnet in src/lib/widgets.ts
   und src/lib/widgetday.ts) – neue Felder braucht es nicht. Größen:
   - Groß (4×4) auf iPhone und iPad
   - Extragroß (iPad, quer)
   - Extragroß hochkant (iPhone, 4×6, ab iOS 27 – nur mit Xcode 27 gebaut, sonst fehlt die Größe) */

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
        VStack(alignment: .leading, spacing: 0) {
            day(size: isTall ? 23 : 20)
            numbers.padding(.vertical, isTall ? 12 : 8)
            if isTall {
                events(3)
                if !snap.tasks.isEmpty {
                    Haarlinie().padding(.vertical, 6)
                    tasks(4)
                }
                Spacer(minLength: 0)
                habits(7)
            } else {
                HStack(alignment: .top, spacing: 16) {
                    events(3, compact: true)
                    tasks(3, compact: true)
                }
                Spacer(minLength: 0)
            }
        }
        .purFrame()
    }

    /* ---------- Quer: iPad extragroß ---------- */

    private var wide: some View {
        HStack(alignment: .top, spacing: 18) {
            VStack(alignment: .leading, spacing: 14) {
                day(size: 23)
                Spacer(minLength: 0)
                habits(6)
            }
            .purFrame()
            Haarlinie(vertical: true)
            VStack(alignment: .leading, spacing: 10) {
                numbers
                events(5)
                Spacer(minLength: 0)
            }
            .purFrame()
            Haarlinie(vertical: true)
            VStack(alignment: .leading, spacing: 10) {
                PurSatz(snap.openTasksShort, size: 18, lines: 1)
                tasks(6)
                Spacer(minLength: 0)
            }
            .purFrame()
        }
    }

    /* ---------- Bausteine ---------- */

    /// Bogen und Satz: was gerade ist und was kommt
    private func day(size: CGFloat) -> some View {
        let status = BandStatus(snapshot: snap, now: entry.date)
        return Link(destination: AppLink.page("heute")) {
            VStack(alignment: .leading, spacing: isTall || isWide ? 10 : 5) {
                TagesbogenView(status: status, height: isTall || isWide ? 56 : 46)
                PurSatz(status.first, status.rest, size: size)
            }
            .foregroundStyle(Color.primary)
            .contentShape(Rectangle())
        }
    }

    /// Vier Zahlen zwischen Haarlinien: Wecker, Geld (oder Aufgaben), Wasser (oder Training, Lernkarten), Countdown
    private var numbers: some View {
        VStack(spacing: 8) {
            Haarlinie()
            HStack(alignment: .top, spacing: 8) {
                PurKennzahl(page: "wecker", label: "Wecker", value: snap.alarm?.next(after: entry.date).map { Fmt.time($0.date) } ?? "Aus", size: 18)
                Spacer(minLength: 0)
                money
                Spacer(minLength: 0)
                third
                Spacer(minLength: 0)
                fourth
            }
            Haarlinie()
        }
    }

    private var money: PurKennzahl {
        if let budget = snap.budget, snap.moneyLocked != true {
            return PurKennzahl(page: "finanzen", label: budget.budget > 0 ? "Übrig" : "Saldo", value: Fmt.money(budget.available), size: 18)
        }
        return PurKennzahl(page: "aufgaben", label: "Aufgaben", value: "\(snap.tasksOpen)", size: 18)
    }

    private var third: PurKennzahl {
        if let water = snap.water {
            return PurKennzahl(page: "essen", label: "Wasser", value: "\(Fmt.number(water.ml / 1000)) l", size: 18)
        }
        if let training = snap.training {
            return PurKennzahl(page: "training", label: "Training", value: "\(training.weekDone) von \(training.weekGoal)", size: 18)
        }
        return PurKennzahl(page: "lernen", label: "Karten", value: "\(snap.cardsDue ?? 0)", size: 18)
    }

    /// Nächster Countdown (Prüfung oder Reise), sonst die Ringe
    private var fourth: PurKennzahl {
        let item: WCountdown?
        switch (snap.exam, snap.trip) {
        case let (exam?, trip?): item = trip.date < exam.date ? trip : exam
        case let (exam?, nil): item = exam
        case let (nil, trip?): item = trip
        default: item = nil
        }
        if let item, let days = WidgetStore.daysUntil(item.date, from: entry.date) {
            return PurKennzahl(page: item.kind == "trip" ? "reisen" : "pruefungen", label: item.kind == "trip" ? "Reise" : "Prüfung", value: days <= 0 ? "Heute" : "\(days) T.", size: 18)
        }
        return PurKennzahl(page: "gewohnheiten", label: "Ringe", value: "\(Int((snap.ringShare * 100).rounded())) %", size: 18)
    }

    @ViewBuilder private func events(_ count: Int, compact: Bool = false) -> some View {
        let items = Array(snap.upcoming(at: entry.date).prefix(count))
        if items.isEmpty {
            Leise("Keine Termine mehr", size: 14).frame(maxWidth: .infinity, alignment: .leading)
        } else {
            PurListe(items: items, ruled: !compact, maxRow: compact ? 34 : 38) { AgendaRow(item: $0, now: entry.date, size: compact ? 14 : 15, place: !compact) }
        }
    }

    @ViewBuilder private func tasks(_ count: Int, compact: Bool = false) -> some View {
        if snap.tasks.isEmpty {
            Leise("Nichts mehr zu tun", size: 14).frame(maxWidth: .infinity, alignment: .leading)
        } else {
            PurListe(items: snap.tasks.prefix(count), ruled: !compact, maxRow: compact ? 34 : 38) { TaskRow(task: $0, size: compact ? 14 : 15) }
        }
    }

    /// Gewohnheiten als Knöpfe nebeneinander: Tippen hakt ab bzw. zählt eine Portion
    @ViewBuilder private func habits(_ count: Int) -> some View {
        if !snap.habits.isEmpty {
            VStack(spacing: 10) {
                Haarlinie()
                HStack(spacing: 0) {
                    let shown = snap.habitSlots(count)
                    ForEach(Array(shown.enumerated()), id: \.offset) { index, habit in
                        if index > 0 { Spacer(minLength: 4) }
                        Button(intent: habit.tapIntent) { HabitCheck(habit: habit, size: isTall ? 38 : 32) }.buttonStyle(.plain)
                    }
                    if shown.count < 5 { Spacer(minLength: 0) }
                }
            }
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
            UebersichtView(entry: entry).widgetBackground().widgetURL(AppLink.page("heute"))
        }
        .configurationDisplayName("Übersicht")
        .description("Alles Wichtige auf einen Blick: was gerade ist und kommt, Wecker, Geld, Wasser, Prüfung, Termine, Aufgaben und Gewohnheiten.")
        .supportedFamilies(Self.families)
    }
}
