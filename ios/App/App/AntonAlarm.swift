import Foundation
import UIKit
import Capacitor
import UserNotifications
import AppIntents
import SwiftUI
import ActivityKit
#if canImport(AlarmKit)
import AlarmKit
#endif

/// Startet die Web-Ansicht und meldet das eigene Wecker-Plugin an (siehe Main.storyboard).
class AntonBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(AntonAlarmPlugin())
        bridge?.registerPluginInstance(AntonWidgetsPlugin())
        bridge?.registerPluginInstance(AntonExtrasPlugin())
        DaywerkNotices.shared.takeOver()
    }
}

/// Gemeinsamer Speicher zwischen Plugin und Intents (auch wenn die App im Hintergrund geweckt wird).
enum AlarmStore {
    static let defaults = UserDefaults.standard
    /// AlarmKit-ID → Wecker-ID aus Daywerk
    static let mapKey = "antonAlarm.map"
    /// AlarmKit-IDs des Nachklingelns (läuft, bis die Aufgabe gelöst ist) – früher eine einzelne ID
    static let fallbackKey = "antonAlarm.fallback"
    /// AlarmKit-ID → Einstellungen, mit denen der Wecker gestellt wurde (damit Abgleichen nichts unnötig neu stellt)
    static let signatureKey = "antonAlarm.signatures"
    /// Wecker, die beim Abgleichen gerade klingelten und danach nicht mehr gebraucht werden
    static let staleKey = "antonAlarm.stale"
    /// Gestoppter Wecker, dessen Aufgabe noch offen ist: { id, at }
    static let pendingKey = "antonAlarm.pending"
    static let stoppedNotification = Notification.Name("antonAlarmStopped")
    /// Wie oft geschlummert wurde: { jsId: [Anzahl, Zeitpunkt] }
    static let snoozeKey = "antonAlarm.snoozes"

    /// Schlummer-Zähler eines Weckers (verfällt nach zwei Stunden)
    static func snoozes(_ jsId: String) -> Int {
        guard let entry = (defaults.dictionary(forKey: snoozeKey) ?? [:])[jsId] as? [Double], entry.count == 2 else { return 0 }
        return Date().timeIntervalSince1970 - entry[1] < 2 * 3600 ? Int(entry[0]) : 0
    }

    static func setSnoozes(_ jsId: String, _ count: Int) {
        var all = defaults.dictionary(forKey: snoozeKey) ?? [:]
        all[jsId] = [Double(count), Date().timeIntervalSince1970]
        defaults.set(all, forKey: snoozeKey)
    }

    static var map: [String: String] {
        get { defaults.dictionary(forKey: mapKey) as? [String: String] ?? [:] }
        set { defaults.set(newValue, forKey: mapKey) }
    }

    static var fallbacks: [String] {
        get {
            if let list = defaults.stringArray(forKey: fallbackKey) { return list }
            if let one = defaults.string(forKey: fallbackKey) { return [one] }
            return []
        }
        set { defaults.set(newValue, forKey: fallbackKey) }
    }

    static var signatures: [String: String] {
        get { defaults.dictionary(forKey: signatureKey) as? [String: String] ?? [:] }
        set { defaults.set(newValue, forKey: signatureKey) }
    }

    static var stale: Set<String> {
        get { Set(defaults.stringArray(forKey: staleKey) ?? []) }
        set { defaults.set(Array(newValue), forKey: staleKey) }
    }

    /// Bis wann ein Wecker schlummert (Sekunden seit 1970): { jsId: Zeitpunkt } – für die Weckerliste in der App
    static let snoozeUntilKey = "antonAlarm.snoozeUntil"

    static var snoozeUntil: [String: Double] {
        get { defaults.dictionary(forKey: snoozeUntilKey) as? [String: Double] ?? [:] }
        set { defaults.set(newValue, forKey: snoozeUntilKey) }
    }

    static func setSnoozeUntil(_ jsId: String, _ until: Date?) {
        guard !jsId.isEmpty else { return }
        var all = snoozeUntil
        all[jsId] = until?.timeIntervalSince1970
        snoozeUntil = all
    }

    /// Daywerk-Kennung zu einem iPhone-Wecker: zuerst die im Knopf mitgegebene (geht nie verloren), sonst aus der Zuordnung.
    /// Fehlt sie dort, wird sie nachgetragen.
    static func jsId(for alarmID: String, given: String?) -> String {
        if let given, !given.isEmpty {
            if map[alarmID] != given {
                var all = map
                all[alarmID] = given
                map = all
            }
            return given
        }
        return map[alarmID] ?? ""
    }

    static func markStopped(jsId: String) {
        defaults.set(["id": jsId, "at": Date().timeIntervalSince1970 * 1000, "snoozes": snoozes(jsId)], forKey: pendingKey)
    }
}

#if canImport(AlarmKit)
// AntonAlarmMetadata steht in AlarmActivity.swift (gehört auch zur Widget-Erweiterung)

/// Führt alle Änderungen an den iPhone-Weckern nacheinander aus. Liefen sie gleichzeitig (Abgleich aus der App,
/// „Stopp“ am Sperrbildschirm, Nachklingeln), überschrieben sie sich gegenseitig: Wecker wurden doppelt
/// gestellt oder ein Nachklingeln ging verloren und klingelte noch nach dem Lösen der Aufgabe.
@available(iOS 26.0, *)
actor AlarmQueue {
    static let shared = AlarmQueue()
    private var last: Task<Void, Never>?

    func run<T>(_ work: @escaping () async -> T) async -> T {
        let previous = last
        let task = Task { () async -> T in
            await previous?.value
            return await work()
        }
        last = Task { _ = await task.value }
        return await task.value
    }
}

@available(iOS 26.0, *)
enum AlarmScheduler {
    /// So lange nach „Stopp“ bleibt es still – danach klingelt der Wecker wieder, wenn die Aufgabe nicht gelöst ist.
    static let afterStopSeconds: TimeInterval = 60

    /// Zweiter Knopf: „Schlummern“, wenn erlaubt – sonst „Aufgabe lösen“ (bei Weckern mit Aufgabe).
    /// `countdownTitle`: Überschrift der Live-Aktivität, solange bis zum Klingeln heruntergezählt wird (Schlummern, Nachklingeln).
    static func attributes(title: String, withTask: Bool, snooze: Bool, countdownTitle: String? = nil) -> AlarmAttributes<AntonAlarmMetadata> {
        let stop = AlarmButton(text: "Stopp", textColor: .white, systemImageName: "stop.fill")
        let task = AlarmButton(text: "Aufgabe lösen", textColor: .white, systemImageName: "brain.head.profile")
        let nap = AlarmButton(text: "Schlummern", textColor: .white, systemImageName: "zzz")
        let second: AlarmButton? = snooze ? nap : (withTask ? task : nil)
        let alert = AlarmPresentation.Alert(
            title: LocalizedStringResource(stringLiteral: title),
            stopButton: stop,
            secondaryButton: second,
            secondaryButtonBehavior: second == nil ? nil : .custom
        )
        let presentation: AlarmPresentation
        if let countdownTitle {
            presentation = AlarmPresentation(alert: alert, countdown: AlarmPresentation.Countdown(title: LocalizedStringResource(stringLiteral: countdownTitle), pauseButton: nil))
        } else {
            presentation = AlarmPresentation(alert: alert)
        }
        let metadata = AntonAlarmMetadata(label: title, withTask: withTask)
        return AlarmAttributes(presentation: presentation, metadata: metadata, tintColor: .orange)
    }

    /// `snooze`: Schlummer-Dauer in Sekunden (0 = kein Schlummern), `snoozeMax`: höchste Anzahl
    /// Weckton: erster vorhandener aus „a.wav|b.wav“ – aus dem App-Paket (Standardtöne) oder
    /// Library/Sounds (eigene Lieder), sonst der iPhone-Weckton
    static func alertSound(_ names: String?) -> AlertConfiguration.AlertSound {
        if let name = soundName(names) { return .named(name) }
        return .default
    }

    /// Name des Tons, der tatsächlich klingelt – nil = iPhone-Weckton
    static func soundName(_ names: String?) -> String? {
        for name in (names ?? "").split(separator: "|").map(String.init) where !name.isEmpty {
            if Bundle.main.url(forResource: name, withExtension: nil) != nil || SoundFiles.exists(name) { return name }
        }
        return nil
    }

    /// `schedule` nil + `countdown`: klingelt nach `countdown` Sekunden und zählt bis dahin am Sperrbildschirm herunter.
    /// Mit Schlummern zählt iOS nach „Schlummern“ selbst herunter (`postAlert`) – das klingelt auch dann wieder,
    /// wenn Daywerk im Hintergrund nicht rechtzeitig startet.
    /// `jsId`: Kennung des Weckers in Daywerk – steckt in jedem Knopf, damit nach „Stopp“ sicher die Aufgabe dieses Weckers kommt.
    static func schedule(id: UUID, jsId: String, title: String, schedule: Alarm.Schedule?, countdown: TimeInterval? = nil, countdownTitle: String? = nil, withTask: Bool = true, snooze: Int = 0, snoozeMax: Int = 3, sound: String? = nil) async throws {
        let secondary: (any LiveActivityIntent)?
        if snooze > 0 {
            secondary = AntonAlarmSnoozeIntent(alarmID: id.uuidString, jsId: jsId, title: title, withTask: withTask, seconds: snooze, maxCount: snoozeMax, sound: sound ?? "")
        } else if withTask {
            secondary = AntonAlarmOpenIntent(alarmID: id.uuidString, jsId: jsId, sound: sound ?? "")
        } else {
            secondary = nil
        }
        let postAlert: TimeInterval? = snooze > 0 ? TimeInterval(snooze) : nil
        let duration: Alarm.CountdownDuration? = (countdown != nil || postAlert != nil) ? Alarm.CountdownDuration(preAlert: countdown, postAlert: postAlert) : nil
        let label = duration == nil ? nil : (countdownTitle ?? "Schlummern")
        let config = AlarmManager.AlarmConfiguration<AntonAlarmMetadata>(
            countdownDuration: duration,
            schedule: countdown == nil ? schedule : nil,
            attributes: attributes(title: title, withTask: withTask, snooze: snooze > 0, countdownTitle: label),
            stopIntent: withTask ? AntonAlarmStopIntent(alarmID: id.uuidString, jsId: jsId, sound: sound ?? "") : AntonAlarmDoneIntent(alarmID: id.uuidString),
            secondaryIntent: secondary,
            sound: alertSound(sound)
        )
        _ = try await AlarmManager.shared.schedule(id: id, configuration: config)
    }

    /// Klingelt in `seconds` Sekunden erneut (ersetzt ein früheres Nachklingeln).
    /// `countdownTitle`: bis dahin als Live-Aktivität am Sperrbildschirm herunterzählen (sonst still im Hintergrund).
    static func ringAgain(in seconds: TimeInterval, jsId: String, title: String, withTask: Bool = true, snooze: Int = 0, snoozeMax: Int = 3, sound: String? = nil, countdownTitle: String? = nil) async throws {
        cancelFallback()
        let id = UUID()
        var map = AlarmStore.map
        map[id.uuidString] = jsId
        AlarmStore.map = map
        AlarmStore.fallbacks = [id.uuidString]
        let wait = max(5, seconds)
        AlarmStore.setSnoozeUntil(jsId, countdownTitle == "Schlummern" ? Date().addingTimeInterval(wait) : nil)
        if let countdownTitle {
            do {
                return try await schedule(id: id, jsId: jsId, title: title, schedule: nil, countdown: wait, countdownTitle: countdownTitle, withTask: withTask, snooze: snooze, snoozeMax: snoozeMax, sound: sound)
            } catch {
                // Countdown ging nicht: wenigstens zur festen Zeit klingeln
            }
        }
        try await schedule(id: id, jsId: jsId, title: title, schedule: .fixed(Date().addingTimeInterval(wait)), withTask: withTask, snooze: snooze, snoozeMax: snoozeMax, sound: sound)
    }

    /// „Schlummern“ am Sperrbildschirm: still und nach `seconds` wieder klingeln – höchstens `maxCount`-mal
    static func handleSnooze(alarmID: String, jsId given: String?, title: String, withTask: Bool, seconds: Int, maxCount: Int, sound: String) async {
        let jsId = AlarmStore.jsId(for: alarmID, given: given)
        let count = AlarmStore.snoozes(jsId)
        if count >= maxCount {
            // Genug geschlummert: mit Aufgabe wie „Stopp“, sonst gleich wieder klingeln – ohne Schlummern
            if withTask { return await handleStop(alarmID: alarmID, jsId: jsId, notify: true, sound: sound) }
            AlarmStore.setSnoozeUntil(jsId, nil)
            silence(alarmID)
            try? await ringAgain(in: 5, jsId: jsId, title: title, withTask: false, sound: sound)
            return
        }
        AlarmStore.setSnoozes(jsId, count + 1)
        AlarmStore.setSnoozeUntil(jsId, Date().addingTimeInterval(TimeInterval(seconds)))
        // Gleicher Wecker zählt bis zum nächsten Klingeln herunter – am Sperrbildschirm sichtbar wie beim iPhone-Wecker
        if let uuid = UUID(uuidString: alarmID), (try? AlarmManager.shared.countdown(id: uuid)) != nil { return }
        // Älterer Wecker ohne Schlummer-Countdown: still und als neuer Countdown-Wecker wieder klingeln
        silence(alarmID)
        do {
            try await ringAgain(in: TimeInterval(seconds), jsId: jsId, title: title, withTask: withTask, snooze: seconds, snoozeMax: maxCount, sound: sound, countdownTitle: "Schlummern")
        } catch {
            // Lieber ohne Schlummern als gar nicht wieder klingeln
            try? await ringAgain(in: TimeInterval(seconds), jsId: jsId, title: title, withTask: withTask, sound: sound)
        }
    }

    /// Streicht jedes geplante Nachklingeln
    static func cancelFallback() {
        let old = AlarmStore.fallbacks
        guard !old.isEmpty else { return }
        var map = AlarmStore.map
        for id in old {
            if let uuid = UUID(uuidString: id) { try? AlarmManager.shared.cancel(id: uuid) }
            map.removeValue(forKey: id)
        }
        AlarmStore.map = map
        AlarmStore.defaults.removeObject(forKey: AlarmStore.fallbackKey)
    }

    /// Wecker verstummen lassen. Ein beim Abgleichen nur behaltener (veralteter) Wecker wird ganz gelöscht –
    /// sonst stellt iOS ihn als Wiederholung neu und er klingelt doppelt.
    static func silence(_ alarmID: String) {
        guard let uuid = UUID(uuidString: alarmID) else { return }
        var stale = AlarmStore.stale
        if stale.contains(alarmID) {
            try? AlarmManager.shared.cancel(id: uuid)
            stale.remove(alarmID)
            AlarmStore.stale = stale
            var map = AlarmStore.map
            map.removeValue(forKey: alarmID)
            AlarmStore.map = map
        } else {
            try? AlarmManager.shared.stop(id: uuid)
        }
    }

    static func weekday(_ n: Int) -> Locale.Weekday? {
        switch n {
        case 1: return .monday
        case 2: return .tuesday
        case 3: return .wednesday
        case 4: return .thursday
        case 5: return .friday
        case 6: return .saturday
        case 7: return .sunday
        default: return nil
        }
    }

    /// Nach „Stopp“ oder „Aufgabe lösen“: Aufgabe merken und Nachklingeln planen.
    static func handleStop(alarmID: String, jsId given: String? = nil, notify: Bool, sound: String = "") async {
        let jsId = AlarmStore.jsId(for: alarmID, given: given)
        AlarmStore.setSnoozeUntil(jsId, nil)
        silence(alarmID)
        AlarmStore.markStopped(jsId: jsId)
        try? await ringAgain(in: afterStopSeconds, jsId: jsId, title: "Wecker – Aufgabe noch offen", sound: sound, countdownTitle: "Aufgabe lösen")
        NotificationCenter.default.post(name: AlarmStore.stoppedNotification, object: nil)
        if notify {
            let content = UNMutableNotificationContent()
            content.title = "⏰ Aufgabe lösen"
            content.body = "Öffne Daywerk und löse die Aufgabe – sonst klingelt der Wecker in einer Minute wieder."
            content.sound = .default
            content.interruptionLevel = .timeSensitive
            let request = UNNotificationRequest(identifier: "antonos-wecker-aufgabe", content: content, trigger: nil)
            try? await UNUserNotificationCenter.current().add(request)
        }
    }
}

/// „Stopp“ am Sperrbildschirm: läuft im Hintergrund, der Wecker klingelt nach einer Minute wieder.
@available(iOS 26.0, *)
struct AntonAlarmStopIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Wecker stoppen"
    static var isDiscoverable: Bool = false

    @Parameter(title: "Wecker")
    var alarmID: String

    @Parameter(title: "Ton")
    var sound: String

    /// Kennung in Daywerk (fehlt bei älter gestellten Weckern)
    @Parameter(title: "Daywerk")
    var jsId: String?

    init() { alarmID = ""; sound = "" }
    init(alarmID: String, jsId: String, sound: String = "") { self.alarmID = alarmID; self.jsId = jsId; self.sound = sound }

    func perform() async throws -> some IntentResult {
        let alarmID = alarmID, sound = sound, jsId = jsId
        await AlarmQueue.shared.run { await AlarmScheduler.handleStop(alarmID: alarmID, jsId: jsId, notify: true, sound: sound) }
        return .result()
    }
}

/// „Stopp“ bei einem Wecker ohne Aufgabe: aus – ein veralteter Wecker wird dabei ganz gelöscht.
@available(iOS 26.0, *)
struct AntonAlarmDoneIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Wecker ausschalten"
    static var isDiscoverable: Bool = false

    @Parameter(title: "Wecker")
    var alarmID: String

    init() { alarmID = "" }
    init(alarmID: String) { self.alarmID = alarmID }

    func perform() async throws -> some IntentResult {
        let alarmID = alarmID
        await AlarmQueue.shared.run {
            AlarmStore.setSnoozeUntil(AlarmStore.map[alarmID] ?? "", nil)
            AlarmScheduler.silence(alarmID)
            AlarmStore.fallbacks = AlarmStore.fallbacks.filter { $0 != alarmID }
        }
        return .result()
    }
}

/// „Schlummern“ am Sperrbildschirm: läuft im Hintergrund.
@available(iOS 26.0, *)
struct AntonAlarmSnoozeIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Schlummern"
    static var isDiscoverable: Bool = false

    @Parameter(title: "Wecker")
    var alarmID: String
    @Parameter(title: "Titel")
    var alarmTitle: String
    @Parameter(title: "Mit Aufgabe")
    var withTask: Bool
    @Parameter(title: "Sekunden")
    var seconds: Int
    @Parameter(title: "Höchstens")
    var maxCount: Int
    @Parameter(title: "Ton")
    var sound: String
    @Parameter(title: "Daywerk")
    var jsId: String?

    init() {
        alarmID = ""
        alarmTitle = "Wecker"
        withTask = true
        seconds = 540
        maxCount = 3
        sound = ""
    }

    init(alarmID: String, jsId: String, title: String, withTask: Bool, seconds: Int, maxCount: Int, sound: String) {
        self.alarmID = alarmID
        self.jsId = jsId
        self.alarmTitle = title
        self.withTask = withTask
        self.seconds = seconds
        self.maxCount = maxCount
        self.sound = sound
    }

    func perform() async throws -> some IntentResult {
        let alarmID = alarmID, jsId = jsId, title = alarmTitle, withTask = withTask, seconds = seconds, maxCount = maxCount, sound = sound
        await AlarmQueue.shared.run {
            await AlarmScheduler.handleSnooze(alarmID: alarmID, jsId: jsId, title: title, withTask: withTask, seconds: seconds, maxCount: maxCount, sound: sound)
        }
        return .result()
    }
}

/// „Aufgabe lösen“: öffnet Daywerk direkt bei der Aufgabe.
@available(iOS 26.0, *)
struct AntonAlarmOpenIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Aufgabe lösen"
    static var openAppWhenRun: Bool = true
    static var isDiscoverable: Bool = false

    @Parameter(title: "Wecker")
    var alarmID: String

    @Parameter(title: "Ton")
    var sound: String

    @Parameter(title: "Daywerk")
    var jsId: String?

    init() { alarmID = ""; sound = "" }
    init(alarmID: String, jsId: String, sound: String = "") { self.alarmID = alarmID; self.jsId = jsId; self.sound = sound }

    func perform() async throws -> some IntentResult {
        let alarmID = alarmID, sound = sound, jsId = jsId
        await AlarmQueue.shared.run { await AlarmScheduler.handleStop(alarmID: alarmID, jsId: jsId, notify: false, sound: sound) }
        return .result()
    }
}
#endif

/// Brücke zu AlarmKit für `src/lib/native.ts` (JS-Name „AntonAlarm“).
@objc(AntonAlarmPlugin)
public class AntonAlarmPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AntonAlarmPlugin"
    public let jsName = "AntonAlarm"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sync", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ringIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "solved", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeStopped", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "active", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveSound", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removeSound", returnType: CAPPluginReturnPromise),
    ]

    private var observer: NSObjectProtocol?

    override public func load() {
        observer = NotificationCenter.default.addObserver(forName: AlarmStore.stoppedNotification, object: nil, queue: .main) { [weak self] _ in
            self?.notifyListeners("stopped", data: [:])
        }
    }

    deinit {
        if let observer { NotificationCenter.default.removeObserver(observer) }
    }

    private static func stateName() -> String {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            switch AlarmManager.shared.authorizationState {
            case .authorized: return "granted"
            case .denied: return "denied"
            default: return "prompt"
            }
        }
        #endif
        return "unavailable"
    }

    @objc func status(_ call: CAPPluginCall) {
        call.resolve(["state": Self.stateName()])
    }

    @objc func requestPermission(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            Task {
                _ = try? await AlarmManager.shared.requestAuthorization()
                call.resolve(["state": Self.stateName()])
            }
            return
        }
        #endif
        call.resolve(["state": "unavailable"])
    }

    /// Ersetzt alle Weckzeiten: `alarms: [{ id, title, hour, minute, days: [1…7], task, at?, snooze?, snoozeMax? }]` (leere Tage = einmalig, `at` = fester Zeitpunkt in ms)
    @objc func sync(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            let list = call.getArray("alarms", JSObject.self) ?? []
            Task {
                let failed = await AlarmQueue.shared.run { await Self.syncAlarms(list) }
                call.resolve(["state": Self.stateName(), "failed": failed])
            }
            return
        }
        #endif
        call.resolve(["state": "unavailable", "failed": 0])
    }

    #if canImport(AlarmKit)
    /// Gleicht die iPhone-Wecker mit der Liste ab: Unveränderte bleiben stehen, nur Neues wird gestellt und
    /// Überflüssiges gelöscht. Gibt zurück, wie viele sich nicht stellen ließen.
    @available(iOS 26.0, *)
    private static func syncAlarms(_ list: [JSObject]) async -> Int {
        // Liste der iPhone-Wecker nicht lesbar: nichts anfassen – sonst ginge die Zuordnung zu Daywerk verloren
        guard let current = try? AlarmManager.shared.alarms else { return list.count }
        let fallbacks = Set(AlarmStore.fallbacks)
        let oldMap = AlarmStore.map
        let oldSignatures = AlarmStore.signatures
        var stale = AlarmStore.stale
        var map: [String: String] = [:]
        var signatures: [String: String] = [:]
        for id in fallbacks { if let jsId = oldMap[id] { map[id] = jsId } }

        // Gewünschte Wecker mit ihren Einstellungen (als Text zum Vergleichen)
        struct Wanted { let jsId: String; let title: String; let withTask: Bool; let snooze: Int; let snoozeMax: Int; let sound: String?; let schedule: Alarm.Schedule; let signature: String }
        var wanted: [Wanted] = []
        for item in list {
            guard let jsId = item["id"] as? String, let hour = (item["hour"] as? NSNumber)?.intValue, let minute = (item["minute"] as? NSNumber)?.intValue else { continue }
            let title = item["title"] as? String ?? "Wecker"
            let withTask = item["task"] as? Bool ?? true
            let snooze = (item["snooze"] as? NSNumber)?.intValue ?? 0
            let snoozeMax = (item["snoozeMax"] as? NSNumber)?.intValue ?? 3
            let sound = item["sound"] as? String
            let dayNumbers = (item["days"] as? JSArray ?? []).compactMap { ($0 as? NSNumber)?.intValue }
            let days = dayNumbers.compactMap(AlarmScheduler.weekday)
            let schedule: Alarm.Schedule
            var when = "\(hour):\(minute)/\(dayNumbers.map(String.init).joined(separator: ","))"
            if let at = (item["at"] as? NSNumber)?.doubleValue {
                // Fester Termin (bestimmtes Datum, Überspringen oder Pause)
                let date = Date(timeIntervalSince1970: at / 1000)
                if date <= Date() { continue }
                schedule = .fixed(date)
                when = "@\(Int(at))"
            } else {
                let time = Alarm.Schedule.Relative.Time(hour: hour, minute: minute)
                schedule = .relative(.init(time: time, repeats: days.isEmpty ? .never : .weekly(days)))
            }
            // Auch der tatsächlich gefundene Ton zählt – ein neu gespeichertes Lied stellt den Wecker neu
            let tone = AlarmScheduler.soundName(sound) ?? "standard"
            let signature = ["v3", jsId, when, title, withTask ? "aufgabe" : "", "\(snooze)x\(snoozeMax)", tone].joined(separator: "|")
            wanted.append(Wanted(jsId: jsId, title: title, withTask: withTask, snooze: snooze, snoozeMax: snoozeMax, sound: sound, schedule: schedule, signature: signature))
        }

        var open = wanted
        for alarm in current {
            let key = alarm.id.uuidString
            if fallbacks.contains(key) { continue }
            // Unverändert: stehen lassen (auch während er klingelt)
            if let signature = oldSignatures[key], let index = open.firstIndex(where: { $0.signature == signature }), !stale.contains(key) {
                map[key] = open[index].jsId
                signatures[key] = signature
                open.remove(at: index)
                continue
            }
            // Ein gerade klingelnder Wecker bleibt – sonst verstummt er ohne Aufgabe. Beim Ausschalten wird er gelöscht,
            // damit er nicht neben dem neu gestellten weiterläuft und doppelt klingelt.
            // Gleiches gilt beim Schlummern: Der Countdown läuft weiter und klingelt danach wieder.
            if alarm.state == .alerting || alarm.state == .countdown || alarm.state == .paused {
                if let jsId = oldMap[key] { map[key] = jsId }
                stale.insert(key)
                continue
            }
            try? AlarmManager.shared.cancel(id: alarm.id)
            stale.remove(key)
        }
        // Nicht mehr vorhandene Wecker aus der Liste der veralteten streichen
        let existing = Set(((try? AlarmManager.shared.alarms) ?? []).map { $0.id.uuidString })
        stale = stale.intersection(existing)

        var failed = 0
        for item in open {
            let id = UUID()
            do {
                try await AlarmScheduler.schedule(id: id, jsId: item.jsId, title: item.title, schedule: item.schedule, withTask: item.withTask, snooze: item.snooze, snoozeMax: item.snoozeMax, sound: item.sound)
                map[id.uuidString] = item.jsId
                signatures[id.uuidString] = item.signature
            } catch {
                failed += 1
            }
        }
        AlarmStore.map = map
        AlarmStore.signatures = signatures
        AlarmStore.stale = stale
        return failed
    }

    /// Wecker, die gerade klingeln, schlummern oder auf die Aufgabe warten – je Daywerk-Kennung
    @available(iOS 26.0, *)
    /// nil: Liste der iPhone-Wecker nicht lesbar – dann weiß niemand, was gerade schlummert
    private static func activeAlarms() -> [[String: Any]]? {
        guard let current = try? AlarmManager.shared.alarms else { return nil }
        let map = AlarmStore.map
        let fallbacks = Set(AlarmStore.fallbacks)
        let until = AlarmStore.snoozeUntil
        let now = Date().timeIntervalSince1970
        var out: [[String: Any]] = []
        for alarm in current {
            let key = alarm.id.uuidString
            guard let jsId = map[key], !jsId.isEmpty else { continue }
            let snoozeEnd = until[jsId].flatMap { $0 > now ? $0 : nil }
            var entry: [String: Any] = ["id": jsId, "snoozes": AlarmStore.snoozes(jsId)]
            switch alarm.state {
            case .alerting:
                entry["state"] = "klingelt"
            case .countdown, .paused:
                if let snoozeEnd {
                    entry["state"] = "schlummert"
                    entry["until"] = snoozeEnd * 1000
                } else {
                    entry["state"] = fallbacks.contains(key) ? "aufgabe" : "schlummert"
                }
            default:
                // Gestellt, aber nicht am Herunterzählen: zählt nur als Schlummern, das ohne Countdown wieder klingelt
                guard fallbacks.contains(key), let snoozeEnd else { continue }
                entry["state"] = "schlummert"
                entry["until"] = snoozeEnd * 1000
            }
            out.append(entry)
        }
        return out
    }
    #endif

    /// Laufende Wecker: `{ alarms: [{ id, state: klingelt|schlummert|aufgabe, until? }] }`
    @objc func active(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            Task {
                guard let list = await AlarmQueue.shared.run({ Self.activeAlarms() }) else {
                    return call.reject("Wecker ließen sich nicht lesen")
                }
                call.resolve(["alarms": list])
            }
            return
        }
        #endif
        call.resolve(["alarms": []])
    }

    /// Nachklingeln in `seconds` Sekunden (verschiebt ein schon geplantes)
    @objc func ringIn(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            let seconds = call.getDouble("seconds") ?? 60
            let jsId = call.getString("id") ?? ""
            let title = call.getString("title") ?? "Wecker"
            let withTask = call.getBool("task") ?? true
            let snooze = call.getInt("snooze") ?? 0
            let snoozeMax = call.getInt("snoozeMax") ?? 3
            let sound = call.getString("sound")
            let countdownTitle = call.getString("countdown")
            Task {
                let ok = await AlarmQueue.shared.run { () async -> Bool in
                    do {
                        try await AlarmScheduler.ringAgain(in: seconds, jsId: jsId, title: title, withTask: withTask, snooze: snooze, snoozeMax: snoozeMax, sound: sound, countdownTitle: countdownTitle)
                        return true
                    } catch {
                        return false
                    }
                }
                if ok { call.resolve() } else { call.reject("Wecker ließ sich nicht planen") }
            }
            return
        }
        #endif
        call.resolve()
    }

    /// Aufgabe gelöst: kein Nachklingeln mehr
    @objc func solved(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            Task {
                await AlarmQueue.shared.run {
                    AlarmScheduler.cancelFallback()
                    Self.clearPending()
                }
                call.resolve()
            }
            return
        }
        #endif
        Self.clearPending()
        call.resolve()
    }

    /// Gelöschte oder ausgeschaltete Wecker sofort ganz beenden, auch wenn sie gerade klingeln oder schlummern
    /// (der Abgleich lässt laufende Wecker absichtlich stehen).
    /// `{ id }`: nur dieser Wecker, `{ keep: [id] }`: alle, die es in Daywerk nicht mehr gibt.
    @objc func end(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            let id = call.getString("id")
            let keep = call.getArray("keep", String.self).map { Set($0) }
            guard id != nil || keep != nil else { return call.reject("Kennung fehlt") }
            Task {
                let ok = await AlarmQueue.shared.run {
                    Self.endAlarms { jsId in
                        if let id { return jsId == id }
                        return !(keep?.contains(jsId) ?? true)
                    }
                }
                if ok { call.resolve() } else { call.reject("Wecker ließen sich nicht lesen") }
            }
            return
        }
        #endif
        call.resolve()
    }

    #if canImport(AlarmKit)
    @available(iOS 26.0, *)
    private static func endAlarms(where gone: (String) -> Bool) -> Bool {
        guard let current = try? AlarmManager.shared.alarms else { return false }
        var map = AlarmStore.map
        var signatures = AlarmStore.signatures
        var stale = AlarmStore.stale
        var fallbacks = AlarmStore.fallbacks
        var failed = false
        for alarm in current {
            let key = alarm.id.uuidString
            guard let jsId = map[key], !jsId.isEmpty, gone(jsId) else { continue }
            do {
                try AlarmManager.shared.cancel(id: alarm.id)
            } catch {
                // Zuordnung behalten, damit es beim nächsten Öffnen noch einmal versucht wird
                failed = true
                continue
            }
            map.removeValue(forKey: key)
            signatures.removeValue(forKey: key)
            stale.remove(key)
            fallbacks.removeAll { $0 == key }
        }
        AlarmStore.map = map
        AlarmStore.signatures = signatures
        AlarmStore.stale = stale
        AlarmStore.fallbacks = fallbacks
        AlarmStore.snoozeUntil = AlarmStore.snoozeUntil.filter { !gone($0.key) }
        if let id = AlarmStore.defaults.dictionary(forKey: AlarmStore.pendingKey)?["id"] as? String, !id.isEmpty, gone(id) {
            AlarmStore.defaults.removeObject(forKey: AlarmStore.pendingKey)
            UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ["antonos-wecker-aufgabe"])
        }
        return !failed
    }
    #endif

    private static func clearPending() {
        AlarmStore.defaults.removeObject(forKey: AlarmStore.pendingKey)
        AlarmStore.defaults.removeObject(forKey: AlarmStore.snoozeKey)
        AlarmStore.defaults.removeObject(forKey: AlarmStore.snoozeUntilKey)
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ["antonos-wecker-aufgabe"])
    }

    /// Eigenes Lied als Weckton speichern: `{ name, data }` (WAV als Base64) nach Library/Sounds
    @objc func saveSound(_ call: CAPPluginCall) {
        guard let name = call.getString("name"), let base64 = call.getString("data"), let data = Data(base64Encoded: base64) else {
            return call.reject("Ton fehlt")
        }
        do {
            try SoundFiles.save(name, data: data)
            call.resolve()
        } catch {
            call.reject("Ton ließ sich nicht speichern")
        }
    }

    @objc func removeSound(_ call: CAPPluginCall) {
        if let name = call.getString("name") { SoundFiles.remove(name) }
        call.resolve()
    }

    /// Gestoppter Wecker mit offener Aufgabe (einmal abholen): { id, at } oder leer
    @objc func takeStopped(_ call: CAPPluginCall) {
        guard let pending = AlarmStore.defaults.dictionary(forKey: AlarmStore.pendingKey) else { return call.resolve([:]) }
        AlarmStore.defaults.removeObject(forKey: AlarmStore.pendingKey)
        call.resolve(["id": pending["id"] as? String ?? "", "at": pending["at"] as? Double ?? 0, "snoozes": pending["snoozes"] as? Int ?? 0])
    }
}

/// Eigene Wecktöne in Library/Sounds – dort sucht iOS nach Tönen, die nicht im App-Paket liegen.
enum SoundFiles {
    static var folder: URL {
        FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0].appendingPathComponent("Sounds", isDirectory: true)
    }

    /// Nur einfache Dateinamen, keine Pfade
    static func url(_ name: String) -> URL? {
        guard !name.isEmpty, !name.contains("/"), !name.hasPrefix(".") else { return nil }
        return folder.appendingPathComponent(name)
    }

    static func exists(_ name: String) -> Bool {
        guard let url = url(name) else { return false }
        return FileManager.default.fileExists(atPath: url.path)
    }

    static func save(_ name: String, data: Data) throws {
        guard let url = url(name) else { throw CocoaError(.fileWriteInvalidFileName) }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try data.write(to: url, options: .atomic)
    }

    static func remove(_ name: String) {
        guard let url = url(name) else { return }
        try? FileManager.default.removeItem(at: url)
    }
}
