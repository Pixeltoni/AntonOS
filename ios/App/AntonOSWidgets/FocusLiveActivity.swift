import ActivityKit
import SwiftUI
import WidgetKit

/* ---------- 11 Fokus-Timer, Satzpause und Routine als Live-Aktivität (Sperrbildschirm und Dynamic Island) ---------- */

private typealias FocusState = FocusActivityAttributes.ContentState

/// Fläche der Live-Aktivitäten: immer dunkel, wie die Dynamic Island
let liveGround = Color(hex: "#101214")

/// Kopf jeder Live-Aktivität: oranger Punkt (läuft gerade), Satz, rechts groß die Zeit
struct LiveKopf<Zeit: View>: View {
    let first: String
    var rest = ""
    var size: CGFloat = 17
    @ViewBuilder var zeit: Zeit

    var body: some View {
        HStack(alignment: .center, spacing: 9) {
            Punkt(size: 10)
            PurSatz(first, rest, size: size)
            Spacer(minLength: 8)
            zeit
                .font(.system(size: 28, weight: .semibold).monospacedDigit())
                .tracking(-0.6)
                .multilineTextAlignment(.trailing)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(maxWidth: 112, alignment: .trailing)
        }
    }
}

/// Knopf, der über einen Link Daywerk öffnet und dort schaltet
private struct LiveLink: View {
    let text: String
    let url: URL
    var main = false

    var body: some View {
        Link(destination: url) { PurPille(main: main, height: 34) { Text(text) } }
    }
}

/// Restzeit: läuft von selbst herunter, pausiert als feste Zahl
private struct FocusTime: View {
    let state: FocusState

    var body: some View {
        if state.paused {
            Text(String(format: "%02d:%02d", state.leftSeconds / 60, state.leftSeconds % 60))
        } else {
            Text(timerInterval: state.startAt...max(state.startAt, state.endAt), countsDown: true)
        }
    }
}

/// Fortschritt der Phase. Ein mitlaufender Punkt geht hier nicht: iOS bewegt nur seinen eigenen Balken von selbst.
private struct FocusProgress: View {
    let state: FocusState

    var body: some View {
        Group {
            if state.paused {
                let total = max(1, state.endAt.timeIntervalSince(state.startAt))
                ProgressView(value: max(0, min(1, 1 - Double(state.leftSeconds) / total)))
            } else {
                ProgressView(timerInterval: state.startAt...max(state.startAt, state.endAt), countsDown: false) {
                    EmptyView()
                } currentValueLabel: {
                    EmptyView()
                }
            }
        }
        .progressViewStyle(.linear)
        .tint(Color.primary)
    }
}

private func roundText(_ s: FocusState) -> String {
    s.phase == "fokus" ? "Runde \(s.round) von \(s.rounds)" : (s.phase == "pause" ? "Kurze Pause" : "Lange Pause")
}

private let pauseLink = URL(string: "antonos://fokus-pause")!
private let startLink = URL(string: "antonos://fokus-start")!
private let stopLink = URL(string: "antonos://fokus-stop")!
private let restPlusLink = URL(string: "antonos://satzpause-plus")!
private let restSkipLink = URL(string: "antonos://satzpause-skip")!

private let routineNextLink = URL(string: "antonos://routine-weiter")!
private let routinePlusLink = URL(string: "antonos://routine-plus")!

private func isRest(_ s: FocusState) -> Bool { s.phase == "satzpause" }
private func isRoutine(_ s: FocusState) -> Bool { s.phase == "routine" }
/// Routinen-Schritt ohne Uhr (wird abgehakt)
private func isUntimed(_ s: FocusState) -> Bool { s.endAt.timeIntervalSince(s.startAt) < 1 }

/// Nächste Schritte der Routine, je Zeile einer
private func routineLines(_ s: FocusState) -> [String] {
    (filled(s.detail) ?? "").split(separator: "\n").map(String.init)
}

/// Text, wenn er nicht leer ist
private func filled(_ text: String?) -> String? {
    guard let text, !text.isEmpty else { return nil }
    return text
}

/// Knöpfe: öffnen Daywerk und schalten dort den Timer
private struct FocusButtons: View {
    let state: FocusState

    var body: some View {
        HStack(spacing: 8) {
            LiveLink(text: state.paused ? "Weiter" : "Pause", url: state.paused ? startLink : pauseLink, main: state.paused)
            LiveLink(text: "Beenden", url: stopLink)
        }
    }
}

/// Knöpfe der Satzpause: öffnen Daywerk beim Training und verlängern bzw. beenden dort die Pause
private struct RestButtons: View {
    var body: some View {
        HStack(spacing: 8) {
            LiveLink(text: "+ 30 s", url: restPlusLink)
            LiveLink(text: "Überspringen", url: restSkipLink)
        }
    }
}

/// Knöpfe der Routine: öffnen Daywerk und haken dort den Schritt ab bzw. geben eine Minute dazu
private struct RoutineButtons: View {
    let state: FocusState

    var body: some View {
        HStack(spacing: 8) {
            if !isUntimed(state) { LiveLink(text: "+ 1 Min.", url: routinePlusLink) }
            LiveLink(text: "Erledigt", url: routineNextLink, main: true)
        }
    }
}

/// Routine auf dem Sperrbildschirm: aktueller Schritt mit Countdown, darunter die nächsten mit Uhrzeit.
/// Läuft die Zeit bei gesperrtem iPhone ab, bleibt der Plan mit Uhrzeiten stehen (die Mitteilungen melden jeden Wechsel).
private struct RoutineLockView: View {
    let state: FocusState
    let stale: Bool

    var body: some View {
        let running = !stale && !isUntimed(state)
        let lines = routineLines(state)
        VStack(alignment: .leading, spacing: 10) {
            LiveKopf(first: stale ? "Die Zeit ist um." : "\((filled(state.goal) ?? state.label).pur).", rest: "Schritt \(state.round) von \(state.rounds)") {
                if running { FocusTime(state: state) }
            }
            if running { FocusProgress(state: state) }
            if !lines.isEmpty {
                VStack(alignment: .leading, spacing: 1) {
                    ForEach(Array(lines.prefix(3).enumerated()), id: \.offset) { _, line in Leise(line.pur) }
                }
            }
            RoutineButtons(state: state)
        }
        .padding(16)
    }
}

/// Restzeit in der Dynamic Island, bei Routinen-Schritten ohne Uhr ein Haken
private struct IslandTime: View {
    let state: FocusState

    var body: some View {
        if isRoutine(state) && isUntimed(state) {
            Image(systemName: "checkmark")
        } else {
            FocusTime(state: state)
        }
    }
}

/// Satzpause auf dem Sperrbildschirm: Countdown, nächster Satz und Ziel
private struct RestLockView: View {
    let state: FocusState
    let stale: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            LiveKopf(first: stale ? "Weiter geht es." : "\(state.label).", rest: filled(state.goal)?.pur ?? "") {
                if !stale { FocusTime(state: state) }
            }
            if !stale { FocusProgress(state: state) }
            if let detail = filled(state.detail) { Leise(detail.pur, size: 15) }
            RestButtons()
        }
        .padding(16)
    }
}

private struct FocusLockView: View {
    let state: FocusState
    let stale: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            LiveKopf(first: stale ? "Die Zeit ist um." : "\(state.label).", rest: stale ? "Antippen öffnet Daywerk" : state.paused ? "Angehalten" : roundText(state)) {
                if !stale { FocusTime(state: state) }
            }
            if !stale { FocusProgress(state: state) }
            FocusButtons(state: state)
        }
        .padding(16)
    }
}

/// Seite, die ein Tipp auf die Live-Aktivität öffnet
private func pageFor(_ s: FocusState) -> String {
    isRest(s) ? "training" : (isRoutine(s) ? "routinen" : "fokus")
}

struct FocusLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FocusActivityAttributes.self) { context in
            Group {
                if isRest(context.state) {
                    RestLockView(state: context.state, stale: context.isStale)
                } else if isRoutine(context.state) {
                    RoutineLockView(state: context.state, stale: context.isStale)
                } else {
                    FocusLockView(state: context.state, stale: context.isStale)
                }
            }
            .environment(\.colorScheme, .dark)
            .activityBackgroundTint(liveGround)
            .activitySystemActionForegroundColor(.white)
            .widgetURL(AppLink.page(pageFor(context.state)))
        } dynamicIsland: { context in
            let state = context.state
            let rest = isRest(state)
            let routine = isRoutine(state)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 10) {
                        LiveKopf(
                            first: "\((routine ? filled(state.goal) ?? state.label : state.label).pur).",
                            rest: routine ? "Schritt \(state.round) von \(state.rounds)" : rest ? filled(state.goal)?.pur ?? "" : state.paused ? "Angehalten" : roundText(state),
                            size: 16
                        ) { IslandTime(state: state) }
                        if !(routine && isUntimed(state)) { FocusProgress(state: state) }
                        if rest, let detail = filled(state.detail) { Leise(detail.pur).frame(maxWidth: .infinity, alignment: .leading) }
                        if routine {
                            RoutineButtons(state: state)
                        } else if rest {
                            RestButtons()
                        } else {
                            FocusButtons(state: state)
                        }
                    }
                    .environment(\.colorScheme, .dark)
                }
            } compactLeading: {
                Punkt(size: 11).padding(.leading, 4)
            } compactTrailing: {
                IslandTime(state: state)
                    .font(.system(size: 15, weight: .semibold).monospacedDigit())
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 46)
            } minimal: {
                Punkt(size: 11)
            }
            .widgetURL(AppLink.page(pageFor(state)))
            .keylineTint(Pur.dot)
        }
    }
}
