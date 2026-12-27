import Foundation
import UIKit
import Capacitor
import LocalAuthentication
import HealthKit
import Vision
import CoreLocation
import UserNotifications
import EventKit
import Photos
#if canImport(ActivityKit)
import ActivityKit
#endif

/// Weitere iPhone-Funktionen für Daywerk (src/lib/native.ts → `AntonExtras`):
/// Face ID, Live-Aktivität des Fokus-Timers, Siri-Warteschlange, Apple Health,
/// Texterkennung für Kassenzettel, Erinnerungen beim Ankommen an Orten, die iPhone-Kalender (EventKit)
/// und die Fotos eines Tages fürs Tagebuch (Fotomediathek).
@objc(AntonExtrasPlugin)
public class AntonExtrasPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "AntonExtrasPlugin"
    public let jsName = "AntonExtras"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "biometry", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authenticate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "focusActivity", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeIntents", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "healthStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "healthAuthorize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "healthRead", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "recognizeText", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "detectBarcodes", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "locationStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "currentLocation", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "geocode", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "syncPlaces", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tuneNotices", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pushToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setTheme", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "calendarStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "calendarList", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "calendarEnsure", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "calendarEvents", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "calendarApply", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "photosStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "photosOfDay", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "photoThumbs", returnType: CAPPluginReturnPromise),
    ]

    private let healthStore = HKHealthStore()
    private let eventStore = EKEventStore()
    private var locationManager: CLLocationManager?
    private var permissionCalls: [CAPPluginCall] = []
    private var locationCalls: [CAPPluginCall] = []
    private var intentObserver: NSObjectProtocol?
    private var calendarObserver: NSObjectProtocol?

    override public func load() {
        intentObserver = NotificationCenter.default.addObserver(forName: IntentQueue.changed, object: nil, queue: .main) { [weak self] _ in
            self?.notifyListeners("intent", data: [:])
        }
        // Änderungen in den iPhone-Kalendern (auch aus iCloud) → Daywerk gleicht neu ab
        calendarObserver = NotificationCenter.default.addObserver(forName: .EKEventStoreChanged, object: eventStore, queue: .main) { [weak self] _ in
            self?.notifyListeners("calendarChanged", data: [:])
        }
    }

    deinit {
        if let intentObserver { NotificationCenter.default.removeObserver(intentObserver) }
        if let calendarObserver { NotificationCenter.default.removeObserver(calendarObserver) }
    }

    /// Zahl aus dem JS-Objekt (Int, Double oder NSNumber)
    private static func number(_ value: Any?) -> Double {
        if let d = value as? Double { return d }
        if let i = value as? Int { return Double(i) }
        if let n = value as? NSNumber { return n.doubleValue }
        return 0
    }

    /* ---------- Face ID ---------- */

    @objc func biometry(_ call: CAPPluginCall) {
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else { return call.resolve(["kind": "none"]) }
        var kind = "none"
        switch context.biometryType {
        case .faceID: kind = "faceID"
        case .touchID: kind = "touchID"
        default: kind = "none"
        }
        if #available(iOS 17.0, *), context.biometryType == .opticID { kind = "opticID" }
        call.resolve(["kind": kind])
    }

    /// Face ID bzw. Touch ID, sonst der iPhone-Code
    @objc func authenticate(_ call: CAPPluginCall) {
        let context = LAContext()
        context.localizedCancelTitle = "Abbrechen"
        let reason = call.getString("reason") ?? "Daywerk entsperren"
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { ok, _ in
            call.resolve(["ok": ok])
        }
    }

    /* ---------- Fokus-Timer als Live-Aktivität ---------- */

    @objc func focusActivity(_ call: CAPPluginCall) {
        #if canImport(ActivityKit)
        guard #available(iOS 16.2, *) else { return call.resolve(["active": false]) }
        let state = call.getObject("state")
        Task {
            let active = await FocusActivityController.apply(state)
            call.resolve(["active": active])
        }
        #else
        call.resolve(["active": false])
        #endif
    }

    /* ---------- Siri und Kurzbefehle ---------- */

    @objc func takeIntents(_ call: CAPPluginCall) {
        call.resolve(["items": IntentQueue.takeAll()])
    }

    /* ---------- Apple Health ---------- */

    private static var readTypes: Set<HKObjectType> {
        var types: Set<HKObjectType> = [HKObjectType.workoutType()]
        if let steps = HKQuantityType.quantityType(forIdentifier: .stepCount) { types.insert(steps) }
        if let sleep = HKCategoryType.categoryType(forIdentifier: .sleepAnalysis) { types.insert(sleep) }
        return types
    }

    @objc func healthStatus(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else { return call.resolve(["state": "unavailable"]) }
        healthStore.getRequestStatusForAuthorization(toShare: [], read: Self.readTypes) { status, _ in
            call.resolve(["state": status == .unnecessary ? "granted" : "prompt"])
        }
    }

    @objc func healthAuthorize(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else { return call.resolve(["state": "unavailable"]) }
        healthStore.requestAuthorization(toShare: nil, read: Self.readTypes) { ok, _ in
            call.resolve(["state": ok ? "granted" : "denied"])
        }
    }

    /// Sammelt die Ergebnisse der Health-Abfragen (laufen parallel)
    private final class HealthResult: @unchecked Sendable {
        let lock = NSLock()
        var steps: [String: Double] = [:]
        var sleep: [String: [(Date, Date)]] = [:]
        var workouts: [[String: Any]] = []

        func with(_ fn: (HealthResult) -> Void) {
            lock.lock()
            fn(self)
            lock.unlock()
        }
    }

    /// Schlaf ohne Doppelzählung (iPhone und Watch messen oft gleichzeitig): Zeiträume zusammenlegen
    private static func mergedSeconds(_ ranges: [(Date, Date)]) -> Double {
        let sorted = ranges.sorted { $0.0 < $1.0 }
        var total: Double = 0
        var current: (Date, Date)?
        for r in sorted {
            if let c = current, r.0 <= c.1 {
                current = (c.0, max(c.1, r.1))
            } else {
                if let c = current { total += c.1.timeIntervalSince(c.0) }
                current = r
            }
        }
        if let c = current { total += c.1.timeIntervalSince(c.0) }
        return total
    }

    private static func workoutName(_ type: HKWorkoutActivityType) -> String {
        switch type {
        case .running: return "Laufen"
        case .walking: return "Gehen"
        case .cycling: return "Radfahren"
        case .swimming: return "Schwimmen"
        case .traditionalStrengthTraining, .functionalStrengthTraining: return "Krafttraining"
        case .coreTraining: return "Core-Training"
        case .highIntensityIntervalTraining: return "HIIT"
        case .yoga: return "Yoga"
        case .pilates: return "Pilates"
        case .hiking: return "Wandern"
        case .rowing: return "Rudern"
        case .elliptical: return "Crosstrainer"
        case .soccer: return "Fußball"
        case .basketball: return "Basketball"
        case .tennis: return "Tennis"
        case .climbing: return "Klettern"
        case .cardioDance, .socialDance: return "Tanzen"
        case .mixedCardio: return "Cardio"
        default: return "Workout"
        }
    }

    @objc func healthRead(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else { return call.reject("Apple Health ist nicht verfügbar") }
        let days = max(1, min(60, call.getInt("days") ?? 14))
        let calendar = Calendar.current
        let end = Date()
        guard let start = calendar.date(byAdding: .day, value: -(days - 1), to: calendar.startOfDay(for: end)) else { return call.reject("Datum") }
        let formatter = DateFormatter()
        formatter.calendar = calendar
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        let result = HealthResult()
        let group = DispatchGroup()

        if let stepType = HKQuantityType.quantityType(forIdentifier: .stepCount) {
            group.enter()
            let query = HKStatisticsCollectionQuery(
                quantityType: stepType,
                quantitySamplePredicate: HKQuery.predicateForSamples(withStart: start, end: end),
                options: .cumulativeSum,
                anchorDate: start,
                intervalComponents: DateComponents(day: 1)
            )
            query.initialResultsHandler = { _, collection, _ in
                collection?.enumerateStatistics(from: start, to: end) { stat, _ in
                    let value = stat.sumQuantity()?.doubleValue(for: .count()) ?? 0
                    let key = formatter.string(from: stat.startDate)
                    result.with { $0.steps[key] = value }
                }
                group.leave()
            }
            healthStore.execute(query)
        }

        if let sleepType = HKCategoryType.categoryType(forIdentifier: .sleepAnalysis) {
            group.enter()
            // Ab dem Vorabend, damit die erste Nacht vollständig ist
            let predicate = HKQuery.predicateForSamples(withStart: start.addingTimeInterval(-12 * 3600), end: end)
            let query = HKSampleQuery(sampleType: sleepType, predicate: predicate, limit: HKObjectQueryNoLimit, sortDescriptors: nil) { _, samples, _ in
                for case let sample as HKCategorySample in samples ?? [] {
                    // 0 = im Bett, 2 = wach – zählt nicht als Schlaf
                    if sample.value == 0 || sample.value == 2 { continue }
                    let key = formatter.string(from: sample.endDate)
                    result.with { $0.sleep[key, default: []].append((sample.startDate, sample.endDate)) }
                }
                group.leave()
            }
            healthStore.execute(query)
        }

        group.enter()
        let workoutQuery = HKSampleQuery(sampleType: HKObjectType.workoutType(), predicate: HKQuery.predicateForSamples(withStart: start, end: end), limit: HKObjectQueryNoLimit, sortDescriptors: nil) { _, samples, _ in
            for case let workout as HKWorkout in samples ?? [] {
                let item: [String: Any] = [
                    "id": workout.uuid.uuidString,
                    "start": workout.startDate.timeIntervalSince1970 * 1000,
                    "minutes": workout.duration / 60,
                    "type": Self.workoutName(workout.workoutActivityType),
                ]
                result.with { $0.workouts.append(item) }
            }
            group.leave()
        }
        healthStore.execute(workoutQuery)

        group.notify(queue: .main) {
            var out: [[String: Any]] = []
            for i in 0..<days {
                guard let day = calendar.date(byAdding: .day, value: i, to: start) else { continue }
                let key = formatter.string(from: day)
                result.with { r in
                    out.append(["date": key, "steps": r.steps[key] ?? 0, "sleepMinutes": Self.mergedSeconds(r.sleep[key] ?? []) / 60])
                }
            }
            var workouts: [[String: Any]] = []
            result.with { workouts = $0.workouts }
            call.resolve(["days": out, "workouts": workouts])
        }
    }

    /* ---------- Texterkennung (Kassenzettel) ---------- */

    @objc func recognizeText(_ call: CAPPluginCall) {
        guard let base64 = call.getString("image"), let data = Data(base64Encoded: base64), let image = UIImage(data: data), let cgImage = image.cgImage else {
            return call.reject("Kein Bild")
        }
        let request = VNRecognizeTextRequest { request, _ in
            let observations = (request.results as? [VNRecognizedTextObservation]) ?? []
            let items: [(CGRect, String)] = observations
                .compactMap { obs in obs.topCandidates(1).first.map { (obs.boundingBox, $0.string) } }
                .sorted { $0.0.midY > $1.0.midY }
            // Wörter auf gleicher Höhe zu einer Zeile zusammenfügen (Artikel links, Preis rechts)
            var rows: [[(CGRect, String)]] = []
            for item in items {
                if let first = rows.last?.first, abs(first.0.midY - item.0.midY) < max(first.0.height, item.0.height) * 0.6 {
                    rows[rows.count - 1].append(item)
                } else {
                    rows.append([item])
                }
            }
            let lines = rows.map { row in row.sorted { $0.0.minX < $1.0.minX }.map { $0.1 }.joined(separator: " ") }
            call.resolve(["lines": lines])
        }
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["de-DE", "en-US"]
        request.usesLanguageCorrection = false
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                try VNImageRequestHandler(cgImage: cgImage, options: [:]).perform([request])
            } catch {
                call.reject("Texterkennung fehlgeschlagen")
            }
        }
    }

    /// Barcodes auf einem Foto (EAN-13, EAN-8, UPC-E) – fürs Ernährungstagebuch
    @objc func detectBarcodes(_ call: CAPPluginCall) {
        guard let base64 = call.getString("image"), let data = Data(base64Encoded: base64), let image = UIImage(data: data), let cgImage = image.cgImage else {
            return call.reject("Kein Bild")
        }
        let request = VNDetectBarcodesRequest { request, _ in
            let observations = (request.results as? [VNBarcodeObservation]) ?? []
            var codes: [String] = []
            for obs in observations.sorted(by: { $0.confidence > $1.confidence }) {
                if let value = obs.payloadStringValue, !codes.contains(value) { codes.append(value) }
            }
            call.resolve(["codes": codes])
        }
        request.symbologies = [.ean13, .ean8, .upce]
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                try VNImageRequestHandler(cgImage: cgImage, options: [:]).perform([request])
            } catch {
                call.reject("Barcode-Erkennung fehlgeschlagen")
            }
        }
    }

    /* ---------- Standort und Orte ---------- */

    private func withManager(_ fn: @escaping (CLLocationManager) -> Void) {
        DispatchQueue.main.async {
            if self.locationManager == nil {
                let manager = CLLocationManager()
                manager.delegate = self
                manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
                self.locationManager = manager
            }
            fn(self.locationManager!)
        }
    }

    private static func state(_ status: CLAuthorizationStatus) -> String {
        switch status {
        case .authorizedAlways, .authorizedWhenInUse: return "granted"
        case .denied, .restricted: return "denied"
        case .notDetermined: return "prompt"
        @unknown default: return "prompt"
        }
    }

    @objc func locationStatus(_ call: CAPPluginCall) {
        let ask = call.getBool("ask") ?? false
        withManager { manager in
            let status = manager.authorizationStatus
            if status == .notDetermined && ask {
                self.permissionCalls.append(call)
                manager.requestWhenInUseAuthorization()
            } else {
                call.resolve(["state": Self.state(status)])
            }
        }
    }

    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard manager.authorizationStatus != .notDetermined else { return }
        let state = Self.state(manager.authorizationStatus)
        permissionCalls.forEach { $0.resolve(["state": state]) }
        permissionCalls.removeAll()
    }

    @objc func currentLocation(_ call: CAPPluginCall) {
        withManager { manager in
            self.locationCalls.append(call)
            manager.requestLocation()
        }
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }
        locationCalls.forEach { $0.resolve(["lat": location.coordinate.latitude, "lon": location.coordinate.longitude]) }
        locationCalls.removeAll()
    }

    public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        locationCalls.forEach { $0.reject("Standort nicht verfügbar") }
        locationCalls.removeAll()
    }

    @objc func geocode(_ call: CAPPluginCall) {
        guard let address = call.getString("address"), !address.isEmpty else { return call.reject("Adresse fehlt") }
        CLGeocoder().geocodeAddressString(address) { marks, _ in
            guard let mark = marks?.first, let location = mark.location else { return call.reject("Nicht gefunden") }
            call.resolve(["lat": location.coordinate.latitude, "lon": location.coordinate.longitude, "name": mark.name ?? address])
        }
    }

    /// Knöpfe und Dringlichkeit der geplanten Mitteilungen (AntonNotices.swift)
    @objc func tuneNotices(_ call: CAPPluginCall) {
        let urgent = Set(call.getArray("urgent", String.self) ?? [])
        let openTasks = Set(call.getArray("openTasks", String.self) ?? [])
        DaywerkNotices.tune(urgent: urgent, openTasks: openTasks) { call.resolve() }
    }

    /// Push-Kennung des Geräts für Erinnerungen vom Server (nur mit erlaubten Mitteilungen); sonst leer
    @objc func pushToken(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional
                    || settings.authorizationStatus == .ephemeral else { return call.resolve(["token": NSNull()]) }
            PushToken.request { token in call.resolve(["token": token ?? NSNull()]) }
        }
    }

    /// Helles oder dunkles Design auch für Statusleiste, Tastatur und Auswahlfelder; sonst wie das iPhone
    @objc func setTheme(_ call: CAPPluginCall) {
        let mode = call.getString("mode") ?? ""
        let style: UIUserInterfaceStyle = mode == "hell" ? .light : mode == "dunkel" ? .dark : .unspecified
        DispatchQueue.main.async { [weak self] in
            self?.bridge?.viewController?.view.window?.overrideUserInterfaceStyle = style
            call.resolve()
        }
    }

    static let placePrefix = "antonos-ort-"

    /// Ersetzt alle Orts-Mitteilungen (UNLocationNotificationTrigger, das System überwacht die Bereiche)
    @objc func syncPlaces(_ call: CAPPluginCall) {
        let items = call.getArray("items", JSObject.self) ?? []
        let center = UNUserNotificationCenter.current()
        center.getPendingNotificationRequests { pending in
            let old = pending.map { $0.identifier }.filter { $0.hasPrefix(Self.placePrefix) }
            center.removePendingNotificationRequests(withIdentifiers: old)
            var count = 0
            for item in items.prefix(20) {
                guard let id = item["id"] as? String else { continue }
                let lat = Self.number(item["lat"])
                let lon = Self.number(item["lon"])
                let radius = max(100, min(1000, Self.number(item["radius"])))
                let onExit = item["onExit"] as? Bool ?? false
                let identifier = Self.placePrefix + id
                let region = CLCircularRegion(center: CLLocationCoordinate2D(latitude: lat, longitude: lon), radius: radius, identifier: identifier)
                region.notifyOnEntry = !onExit
                region.notifyOnExit = onExit
                let content = UNMutableNotificationContent()
                content.title = item["title"] as? String ?? "Daywerk"
                content.body = item["body"] as? String ?? ""
                content.sound = .default
                // Gleiches Format wie @capacitor/local-notifications: Tippen öffnet die Seite (onNoticeTap)
                content.userInfo = ["cap_extra": ["href": item["href"] as? String ?? "#/"]]
                let request = UNNotificationRequest(identifier: identifier, content: content, trigger: UNLocationNotificationTrigger(region: region, repeats: true))
                center.add(request, withCompletionHandler: nil)
                count += 1
            }
            call.resolve(["count": count])
        }
    }
}

/* ---------- iPhone-Kalender (EventKit) – Logik in src/lib/ioscal.ts, Abgleich in src/components/ioscal.tsx ---------- */

extension AntonExtrasPlugin {
    /// Lokale Zeit „yyyy-MM-dd'T'HH:mm“ (wie in Daywerk, ohne Zeitzone)
    private static func calFormatter(_ format: String = "yyyy-MM-dd'T'HH:mm") -> DateFormatter {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone.current
        f.calendar = Calendar(identifier: .gregorian)
        f.dateFormat = format
        return f
    }

    private static func calDate(_ raw: String?) -> Date? {
        guard let raw, !raw.isEmpty else { return nil }
        return calFormatter().date(from: raw) ?? calFormatter("yyyy-MM-dd").date(from: raw)
    }

    private static func hex(_ color: CGColor?) -> String {
        guard let color, let rgb = color.converted(to: CGColorSpaceCreateDeviceRGB(), intent: .defaultIntent, options: nil),
              let c = rgb.components, c.count >= 3 else { return "#888888" }
        return String(format: "#%02x%02x%02x", Int(c[0] * 255), Int(c[1] * 255), Int(c[2] * 255))
    }

    private func calendarState() -> String {
        let status = EKEventStore.authorizationStatus(for: .event)
        if #available(iOS 17.0, *) {
            switch status {
            case .fullAccess: return "granted"
            case .notDetermined: return "prompt"
            default: return "denied"
            }
        }
        switch status {
        case .authorized: return "granted"
        case .notDetermined: return "prompt"
        default: return "denied"
        }
    }

    @objc func calendarStatus(_ call: CAPPluginCall) {
        let state = calendarState()
        guard call.getBool("ask") ?? false, state == "prompt" else { return call.resolve(["state": state]) }
        let done: (Bool, Error?) -> Void = { [weak self] granted, _ in
            // Nach dem Erlauben sieht der vorhandene Speicher die Kalender sonst manchmal nicht
            if granted { self?.eventStore.reset() }
            call.resolve(["state": self?.calendarState() ?? "denied"])
        }
        if #available(iOS 17.0, *) {
            eventStore.requestFullAccessToEvents(completion: done)
        } else {
            eventStore.requestAccess(to: .event, completion: done)
        }
    }

    private static func kind(_ type: EKCalendarType) -> String {
        switch type {
        case .local: return "local"
        case .calDAV: return "caldav"
        case .exchange: return "exchange"
        case .subscription: return "subscription"
        case .birthday: return "birthday"
        @unknown default: return "other"
        }
    }

    @objc func calendarList(_ call: CAPPluginCall) {
        guard calendarState() == "granted" else { return call.reject("Kein Zugriff auf den Kalender") }
        eventStore.refreshSourcesIfNecessary()
        let items: [[String: Any]] = eventStore.calendars(for: .event).map { cal in
            [
                "id": cal.calendarIdentifier,
                "title": cal.title,
                "color": Self.hex(cal.cgColor),
                "source": cal.source?.title ?? "",
                "writable": cal.allowsContentModifications,
                "type": Self.kind(cal.type),
            ]
        }
        call.resolve(["calendars": items])
    }

    /// Kalender „Daywerk“ für die eigenen Termine: vorhanden lassen oder neu anlegen (iCloud, sonst lokal)
    @objc func calendarEnsure(_ call: CAPPluginCall) {
        guard calendarState() == "granted" else { return call.reject("Kein Zugriff auf den Kalender") }
        let title = call.getString("title") ?? "Daywerk"
        if let known = call.getString("id"), let cal = eventStore.calendar(withIdentifier: known), cal.allowsContentModifications {
            return call.resolve(["id": cal.calendarIdentifier])
        }
        if let cal = eventStore.calendars(for: .event).first(where: { $0.title == title && $0.allowsContentModifications }) {
            return call.resolve(["id": cal.calendarIdentifier])
        }
        let cal = EKCalendar(for: .event, eventStore: eventStore)
        cal.title = title
        cal.cgColor = UIColor(red: 0.17, green: 0.72, blue: 0.36, alpha: 1).cgColor
        // Am liebsten in iCloud (dann auch auf Mac und Watch), sonst wie neue Termine, sonst nur auf dem iPhone
        let sources = eventStore.sources
        cal.source = sources.first(where: { $0.sourceType == .calDAV && $0.title.lowercased().contains("icloud") })
            ?? eventStore.defaultCalendarForNewEvents?.source
            ?? sources.first(where: { $0.sourceType == .local })
        do {
            try eventStore.saveCalendar(cal, commit: true)
            call.resolve(["id": cal.calendarIdentifier])
        } catch {
            // Manche Quellen erlauben keine neuen Kalender – dann lokal
            if let local = sources.first(where: { $0.sourceType == .local }), cal.source != local {
                cal.source = local
                do {
                    try eventStore.saveCalendar(cal, commit: true)
                    return call.resolve(["id": cal.calendarIdentifier])
                } catch {}
            }
            call.reject("Kalender ließ sich nicht anlegen: \(error.localizedDescription)")
        }
    }

    @objc func calendarEvents(_ call: CAPPluginCall) {
        guard calendarState() == "granted" else { return call.reject("Kein Zugriff auf den Kalender") }
        guard let from = Self.calDate(call.getString("from")), let to = Self.calDate(call.getString("to")) else { return call.reject("Zeitraum fehlt") }
        let ids = (call.getArray("calendars") ?? []).compactMap { $0 as? String }
        let calendars = ids.compactMap { eventStore.calendar(withIdentifier: $0) }
        if calendars.isEmpty { return call.resolve(["events": [] as [Any], "missing": ids]) }
        let missing = ids.filter { id in !calendars.contains(where: { $0.calendarIdentifier == id }) }
        let f = Self.calFormatter()
        var out: [[String: Any]] = []
        // EventKit sucht höchstens vier Jahre am Stück
        var start = from
        while start < to {
            let end = min(to, Calendar.current.date(byAdding: .year, value: 1, to: start) ?? to)
            let predicate = eventStore.predicateForEvents(withStart: start, end: end, calendars: calendars)
            for ev in eventStore.events(matching: predicate) {
                guard let id = ev.eventIdentifier, ev.startDate >= start || start == from else { continue }
                out.append([
                    "id": id,
                    "calendarId": ev.calendar?.calendarIdentifier ?? "",
                    "title": ev.title ?? "",
                    "notes": ev.notes ?? "",
                    "location": ev.location ?? "",
                    "url": ev.url?.absoluteString ?? "",
                    "allDay": ev.isAllDay,
                    "start": f.string(from: ev.startDate),
                    "end": f.string(from: ev.endDate),
                    "recurring": ev.hasRecurrenceRules || ev.isDetached,
                    "occurrence": ev.occurrenceDate.map { f.string(from: $0) } ?? "",
                ])
            }
            start = end
        }
        call.resolve(["events": out, "missing": missing])
    }

    /// Ein Vorkommen einer Serie (über den ursprünglichen Beginn des Vorkommens) oder ein einzelner Termin.
    /// Findet sich das Vorkommen nicht, lieber nil als versehentlich den ersten Termin der Serie.
    private func findEvent(_ id: String, occurrence: String?) -> EKEvent? {
        guard let occurrence, let at = Self.calDate(occurrence) else { return eventStore.event(withIdentifier: id) }
        let predicate = eventStore.predicateForEvents(withStart: at.addingTimeInterval(-86_400), end: at.addingTimeInterval(2 * 86_400), calendars: nil)
        if let hit = eventStore.events(matching: predicate).first(where: { $0.eventIdentifier == id && abs(($0.occurrenceDate ?? $0.startDate).timeIntervalSince(at)) < 60 }) {
            return hit
        }
        guard let single = eventStore.event(withIdentifier: id), !single.hasRecurrenceRules else { return nil }
        return single
    }

    private enum CalendarFailure: LocalizedError {
        case missing, noCalendar, noTime
        var errorDescription: String? {
            switch self {
            case .missing: return "Termin nicht gefunden"
            case .noCalendar: return "Kalender nicht gefunden"
            case .noTime: return "Zeit fehlt"
            }
        }
    }

    /// Termin anlegen (ohne `id`) oder ändern; ein Vorkommen einer Serie wird nur einzeln geändert
    private func saveOp(_ op: JSObject) throws -> EKEvent {
        guard let start = Self.calDate(op["start"] as? String), let end = Self.calDate(op["end"] as? String) else { throw CalendarFailure.noTime }
        let id = (op["id"] as? String) ?? ""
        let occurrence = (op["occurrence"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        let event: EKEvent
        if !id.isEmpty {
            guard let known = findEvent(id, occurrence: occurrence) else { throw CalendarFailure.missing }
            event = known
        } else {
            guard let calId = op["calendarId"] as? String, let cal = eventStore.calendar(withIdentifier: calId) else { throw CalendarFailure.noCalendar }
            event = EKEvent(eventStore: eventStore)
            event.calendar = cal
        }
        event.title = (op["title"] as? String) ?? ""
        let notes = (op["notes"] as? String) ?? ""
        event.notes = notes.isEmpty ? nil : notes
        let location = (op["location"] as? String) ?? ""
        event.location = location.isEmpty ? nil : location
        if let url = op["url"] as? String { event.url = url.isEmpty ? nil : URL(string: url) }
        event.isAllDay = (op["allDay"] as? Bool) ?? false
        event.startDate = start
        event.endDate = max(start, end)
        try eventStore.save(event, span: .thisEvent, commit: false)
        return event
    }

    /// Termin bzw. ein Vorkommen löschen; schon weg zählt als erledigt
    private func deleteOp(_ op: JSObject) throws {
        guard let id = op["id"] as? String, !id.isEmpty else { throw CalendarFailure.missing }
        let occurrence = (op["occurrence"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        guard let event = findEvent(id, occurrence: occurrence) else { return }
        try eventStore.remove(event, span: .thisEvent, commit: false)
    }

    /// Mehrere Änderungen auf einmal (`ops`: save/delete), am Ende ein gemeinsames Speichern.
    /// Antwort: je Änderung `ok`, bei neuen Terminen `id`, bei Fehlern `error` und `missing`.
    @objc func calendarApply(_ call: CAPPluginCall) {
        guard calendarState() == "granted" else { return call.reject("Kein Zugriff auf den Kalender") }
        let ops = (call.getArray("ops") ?? []).compactMap { $0 as? JSObject }
        var results: [[String: Any]] = []
        var saved: [(Int, EKEvent)] = []
        for (index, op) in ops.enumerated() {
            do {
                if (op["op"] as? String) == "delete" {
                    try deleteOp(op)
                } else {
                    saved.append((index, try saveOp(op)))
                }
                results.append(["ok": true])
            } catch {
                results.append(["ok": false, "error": error.localizedDescription, "missing": (error as? CalendarFailure) == .missing])
            }
        }
        do {
            try eventStore.commit()
        } catch {
            eventStore.reset()
            return call.reject("Kalender ließ sich nicht speichern: \(error.localizedDescription)")
        }
        for (index, event) in saved { results[index]["id"] = event.eventIdentifier ?? "" }
        call.resolve(["results": results])
    }
}

/* ---------- Fotos eines Tages fürs Tagebuch (src/lib/journal.ts) – die Bilder bleiben auf dem iPhone ---------- */

extension AntonExtrasPlugin {
    private func photoState() -> String {
        switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
        case .authorized, .limited: return "granted"
        case .notDetermined: return "prompt"
        default: return "denied"
        }
    }

    @objc func photosStatus(_ call: CAPPluginCall) {
        let state = photoState()
        guard call.getBool("ask") ?? false, state == "prompt" else { return call.resolve(["state": state]) }
        PHPhotoLibrary.requestAuthorization(for: .readWrite) { [weak self] _ in
            call.resolve(["state": self?.photoState() ?? "denied"])
        }
    }

    /// Fotos (ohne Bildschirmfotos) eines Tages, nach Uhrzeit
    @objc func photosOfDay(_ call: CAPPluginCall) {
        guard photoState() == "granted" else { return call.resolve(["photos": [] as [Any]]) }
        guard let raw = call.getString("date"), let day = Self.calDate(raw + "T00:00"),
              let end = Calendar.current.date(byAdding: .day, value: 1, to: day) else { return call.reject("Datum fehlt") }
        let options = PHFetchOptions()
        options.predicate = NSPredicate(format: "creationDate >= %@ AND creationDate < %@ AND mediaType == %d", day as NSDate, end as NSDate, PHAssetMediaType.image.rawValue)
        options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: true)]
        let f = Self.calFormatter()
        var out: [[String: Any]] = []
        PHAsset.fetchAssets(with: options).enumerateObjects { asset, _, _ in
            if asset.mediaSubtypes.contains(.photoScreenshot) { return }
            out.append([
                "id": asset.localIdentifier,
                "at": f.string(from: asset.creationDate ?? day),
                "favorite": asset.isFavorite,
                "width": asset.pixelWidth,
                "height": asset.pixelHeight,
            ])
        }
        call.resolve(["photos": out])
    }

    /// Verkleinerte Bilder als JPEG (Base64) – für die Karten im Tagebuch und die Großansicht
    @objc func photoThumbs(_ call: CAPPluginCall) {
        guard photoState() == "granted" else { return call.resolve(["thumbs": [] as [Any]]) }
        let ids = Array((call.getArray("ids") ?? []).compactMap { $0 as? String }.prefix(24))
        let side = CGFloat(max(80, min(2000, call.getInt("size") ?? 360)))
        DispatchQueue.global(qos: .userInitiated).async {
            let assets = PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil)
            let options = PHImageRequestOptions()
            options.isSynchronous = true
            options.deliveryMode = .highQualityFormat
            options.resizeMode = .fast
            options.isNetworkAccessAllowed = true
            var out: [[String: Any]] = []
            assets.enumerateObjects { asset, _, _ in
                PHImageManager.default().requestImage(for: asset, targetSize: CGSize(width: side, height: side), contentMode: .aspectFill, options: options) { image, _ in
                    if let data = image?.jpegData(compressionQuality: 0.75) {
                        out.append(["id": asset.localIdentifier, "data": data.base64EncodedString()])
                    }
                }
            }
            call.resolve(["thumbs": out])
        }
    }
}

#if canImport(ActivityKit)
/// Startet, aktualisiert und beendet die Live-Aktivität des Fokus-Timers.
@available(iOS 16.2, *)
enum FocusActivityController {
    private static func number(_ value: Any?) -> Double {
        if let d = value as? Double { return d }
        if let i = value as? Int { return Double(i) }
        if let n = value as? NSNumber { return n.doubleValue }
        return 0
    }

    /// `raw` = Stand aus src/lib/liveactivity.ts; nil beendet die Aktivität
    static func apply(_ raw: JSObject?) async -> Bool {
        let running = Activity<FocusActivityAttributes>.activities
        guard let raw else {
            for activity in running { await activity.end(nil, dismissalPolicy: .immediate) }
            return false
        }
        let date = { (key: String) in Date(timeIntervalSince1970: FocusActivityController.number(raw[key]) / 1000) }
        let state = FocusActivityAttributes.ContentState(
            label: raw["label"] as? String ?? "Fokus",
            icon: raw["icon"] as? String ?? "⏱️",
            colorHex: raw["color"] as? String ?? "#FF9500",
            phase: raw["phase"] as? String ?? "fokus",
            startAt: date("startAt"),
            endAt: date("endAt"),
            paused: raw["paused"] as? Bool ?? false,
            leftSeconds: Int(number(raw["leftSeconds"])),
            round: Int(number(raw["round"])),
            rounds: Int(number(raw["rounds"])),
            detail: raw["detail"] as? String,
            goal: raw["goal"] as? String
        )
        // Läuft die Phase ab, ohne dass Daywerk aktualisiert, gilt die Anzeige als veraltet
        let content = ActivityContent(state: state, staleDate: state.paused ? nil : state.endAt.addingTimeInterval(5))
        if let current = running.first {
            await current.update(content)
            for extra in running.dropFirst() { await extra.end(nil, dismissalPolicy: .immediate) }
            return true
        }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return false }
        do {
            _ = try Activity.request(attributes: FocusActivityAttributes(), content: content, pushType: nil)
            return true
        } catch {
            return false
        }
    }
}
#endif

/// Kennung fürs Anstupsen per Push (APNs). Kommt über `AppDelegate`, wird hier an die Wartenden verteilt.
enum PushToken {
    private static var waiting: [(String?) -> Void] = []
    private static var current: String?

    static func request(_ done: @escaping (String?) -> Void) {
        DispatchQueue.main.async {
            if let current { return done(current) }
            waiting.append(done)
            if waiting.count == 1 { UIApplication.shared.registerForRemoteNotifications() }
            // ohne Netz oder Berechtigung meldet sich das System womöglich nie
            DispatchQueue.main.asyncAfter(deadline: .now() + 15) { finish(nil) }
        }
    }

    static func received(_ token: Data) {
        let hex = token.map { String(format: "%02x", $0) }.joined()
        DispatchQueue.main.async {
            current = hex
            finish(hex)
        }
    }

    static func failed() {
        DispatchQueue.main.async { finish(nil) }
    }

    private static func finish(_ token: String?) {
        let list = waiting
        waiting = []
        for done in list { done(token) }
    }
}
