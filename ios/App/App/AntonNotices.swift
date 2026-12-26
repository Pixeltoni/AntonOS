import Foundation
import UIKit
import UserNotifications

/// Knöpfe in Mitteilungen („Erledigt“, „In 1 Std.“), die ohne Öffnen der App wirken.
/// Kennungen gleich halten mit `NoticeCategory` in src/lib/schedule.ts. Alles andere
/// (Antippen, Anzeigen bei offener App) geht an den Empfänger von Capacitor weiter.
final class DaywerkNotices: NSObject, UNUserNotificationCenterDelegate {
    static let shared = DaywerkNotices()
    /// Verschobene Mitteilungen – keine Zahl, damit `replacePlanned` (lib/native.ts) sie stehen lässt
    static let laterPrefix = "antonos-spaeter-"
    private static let doneAction = "daywerk.erledigt"
    private static let laterAction = "daywerk.in-einer-stunde"

    /// Empfänger von Capacitor; der Router lebt so lange wie die Bridge
    private weak var next: UNUserNotificationCenterDelegate?
    /// Antippen, bevor Capacitor bereit war (App wird gerade gestartet)
    private var waiting: [UNNotificationResponse] = []

    /// Beim Start der App: Knöpfe anmelden und Mitteilungen selbst entgegennehmen
    func start() {
        let center = UNUserNotificationCenter.current()
        let later = UNNotificationAction(identifier: Self.laterAction, title: "In 1 Std.", options: [], icon: UNNotificationActionIcon(systemImageName: "clock"))
        let done = UNNotificationAction(identifier: Self.doneAction, title: "Erledigt", options: [], icon: UNNotificationActionIcon(systemImageName: "checkmark.circle"))
        center.setNotificationCategories([
            UNNotificationCategory(identifier: "daywerk.aufgabe", actions: [done, later], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: "daywerk.spaeter", actions: [later], intentIdentifiers: [], options: []),
        ])
        takeOver()
    }

    /// Capacitor setzt beim Laden seinen eigenen Empfänger – danach wieder vorschalten
    func takeOver() {
        let center = UNUserNotificationCenter.current()
        if let current = center.delegate, current !== self { next = current }
        center.delegate = self
        guard let next else { return }
        let responses = waiting
        waiting = []
        for response in responses { next.userNotificationCenter?(center, didReceive: response, withCompletionHandler: {}) }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        // Push vom Server: Capacitor hat dafür keinen Empfänger und würde sie bei offener App verschlucken
        if notification.request.trigger is UNPushNotificationTrigger { return completionHandler([.banner, .list, .sound]) }
        guard let next, next.userNotificationCenter?(center, willPresent: notification, withCompletionHandler: completionHandler) != nil else {
            return completionHandler([.banner, .list, .sound])
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        switch response.actionIdentifier {
        case Self.doneAction:
            if let task = Self.task(of: response.notification.request) {
                SiriSnapshot.completeTask(id: task)
                center.removePendingNotificationRequests(withIdentifiers: [Self.laterPrefix + task])
            }
            completionHandler()
        case Self.laterAction:
            let old = response.notification.request
            guard let content = old.content.mutableCopy() as? UNMutableNotificationContent else { return completionHandler() }
            let base = old.identifier.hasPrefix(Self.laterPrefix) ? String(old.identifier.dropFirst(Self.laterPrefix.count)) : old.identifier
            let request = UNNotificationRequest(identifier: Self.laterPrefix + (Self.task(of: old) ?? base), content: content,
                                                trigger: UNTimeIntervalNotificationTrigger(timeInterval: 3600, repeats: false))
            center.add(request) { _ in completionHandler() }
        default:
            // Push vom Server antippen: Seite über die Warteschlange öffnen (Capacitor kennt keine Pushs)
            if response.notification.request.trigger is UNPushNotificationTrigger {
                if let href = (response.notification.request.content.userInfo["cap_extra"] as? [String: Any])?["href"] as? String,
                   href.hasPrefix("#/") {
                    IntentQueue.push(kind: "seite", text: href)
                }
                return completionHandler()
            }
            guard let next else {
                waiting.append(response)
                return completionHandler()
            }
            guard next.userNotificationCenter?(center, didReceive: response, withCompletionHandler: completionHandler) != nil else { return completionHandler() }
        }
    }

    /// Aufgabe hinter der Mitteilung (steht wie `href` in `extra`)
    private static func task(of request: UNNotificationRequest) -> String? {
        (request.content.userInfo["cap_extra"] as? [String: Any])?["task"] as? String
    }

    /// Nach dem Planen: Fristen „Dringlich“ machen (kann das Capacitor-Plugin nicht) und verschobene
    /// Mitteilungen wegräumen, deren Aufgabe inzwischen erledigt oder gelöscht ist
    static func tune(urgent: Set<String>, openTasks: Set<String>, done: @escaping () -> Void) {
        let center = UNUserNotificationCenter.current()
        center.getPendingNotificationRequests { pending in
            let stale = pending.filter { request in
                guard request.identifier.hasPrefix(laterPrefix), let id = task(of: request) else { return false }
                return !openTasks.contains(id)
            }
            center.removePendingNotificationRequests(withIdentifiers: stale.map(\.identifier))
            for request in pending where urgent.contains(request.identifier) {
                guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else { continue }
                content.interruptionLevel = .timeSensitive
                center.add(UNNotificationRequest(identifier: request.identifier, content: content, trigger: request.trigger), withCompletionHandler: nil)
            }
            done()
        }
    }
}
