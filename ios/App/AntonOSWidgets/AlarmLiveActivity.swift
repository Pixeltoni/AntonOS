import SwiftUI
import WidgetKit
#if canImport(AlarmKit)
import ActivityKit
import AlarmKit
import AppIntents

/* ---------- Wecker: Schlummern und Nachklingeln als Live-Aktivität (Sperrbildschirm und Dynamic Island) ---------- */
// AlarmKit verlangt diese Ansicht für Wecker mit Countdown – ohne sie kann iOS solche Wecker verwerfen.

@available(iOS 26.0, *)
private typealias AlarmAttrs = AlarmAttributes<AntonAlarmMetadata>

/// Zusatzdaten, egal ob AlarmKit sie optional liefert oder nicht
@available(iOS 26.0, *)
private func meta(_ attributes: AlarmAttrs) -> AntonAlarmMetadata? {
    let value: AntonAlarmMetadata? = attributes.metadata
    return value
}

/// Restzeit bis zum nächsten Klingeln
@available(iOS 26.0, *)
private struct AlarmTime: View {
    let state: AlarmPresentationState

    var body: some View {
        switch state.mode {
        case .countdown(let countdown):
            let now = Date.now
            Text(timerInterval: now...max(now, countdown.fireDate), countsDown: true)
        case .paused(let paused):
            let left = Int(max(0, paused.totalCountdownDuration - paused.previouslyElapsedDuration))
            Text(String(format: "%d:%02d", left / 60, left % 60))
        case .alert(let alert):
            Text(String(format: "%02d:%02d", alert.time.hour, alert.time.minute))
        @unknown default:
            Text("")
        }
    }
}

/// Uhrzeit, zu der es wieder klingelt
@available(iOS 26.0, *)
private func fireText(_ state: AlarmPresentationState) -> String? {
    guard case .countdown(let countdown) = state.mode else { return nil }
    return "Klingelt um " + countdown.fireDate.formatted(date: .omitted, time: .shortened)
}

@available(iOS 26.0, *)
private func headline(_ attributes: AlarmAttrs) -> String {
    if let title = attributes.presentation.countdown?.title { return String(localized: title) }
    return "Schlummern"
}

/// Antippen: mit Aufgabe gleich dorthin, sonst zur Weckerliste
@available(iOS 26.0, *)
private func alarmLink(_ attributes: AlarmAttrs) -> URL {
    meta(attributes)?.withTask == true ? AppLink.alarmTask : AppLink.page("wecker")
}

/// Ohne Aufgabe: „Aus“ beendet das Schlummern gleich hier. Mit Aufgabe: Daywerk öffnet direkt die Aufgabe.
@available(iOS 26.0, *)
private struct AlarmActionButton: View {
    let attributes: AlarmAttrs
    let state: AlarmPresentationState

    var body: some View {
        if meta(attributes)?.withTask == true {
            Link(destination: AppLink.alarmTask) { PurPille(main: true) { Text("Aufgabe lösen") } }
        } else {
            Button(intent: AntonAlarmEndCountdownIntent(alarmID: state.alarmID.uuidString)) {
                PurPille(main: true) { Text("Aus") }
            }
            .buttonStyle(.plain)
        }
    }
}

@available(iOS 26.0, *)
private struct AlarmLockView: View {
    let attributes: AlarmAttrs
    let state: AlarmPresentationState

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            LiveKopf(first: "\(headline(attributes)).", rest: fireText(state) ?? meta(attributes)?.label ?? "") { AlarmTime(state: state) }
            AlarmActionButton(attributes: attributes, state: state)
        }
        .padding(16)
    }
}

@available(iOS 26.0, *)
struct AlarmLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AlarmAttributes<AntonAlarmMetadata>.self) { context in
            AlarmLockView(attributes: context.attributes, state: context.state)
                .environment(\.colorScheme, .dark)
                .activityBackgroundTint(liveGround)
                .activitySystemActionForegroundColor(.white)
                .widgetURL(alarmLink(context.attributes))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 12) {
                        LiveKopf(first: "\(headline(context.attributes)).", rest: fireText(context.state) ?? "", size: 16) { AlarmTime(state: context.state) }
                        AlarmActionButton(attributes: context.attributes, state: context.state)
                    }
                    .environment(\.colorScheme, .dark)
                }
            } compactLeading: {
                Punkt(size: 11).padding(.leading, 4)
            } compactTrailing: {
                AlarmTime(state: context.state)
                    .font(.system(size: 15, weight: .semibold).monospacedDigit())
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 46)
            } minimal: {
                Punkt(size: 11)
            }
            .widgetURL(alarmLink(context.attributes))
            .keylineTint(Pur.dot)
        }
    }
}
#endif
