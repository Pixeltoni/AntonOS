import Foundation
import Capacitor
import WidgetKit
import CoreSpotlight
import UniformTypeIdentifiers

/// Brücke zu den Homescreen-Widgets (ios/App/AntonOSWidgets): Die App legt den Stand
/// im gemeinsamen Speicher (App Group) ab und holt im Widget Abgehaktes wieder ab.
@objc(AntonWidgetsPlugin)
public class AntonWidgetsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AntonWidgetsPlugin"
    public let jsName = "AntonWidgets"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeActions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getPet", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setPet", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setLights", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSearch", returnType: CAPPluginReturnPromise),
    ]

    /// Gleiche Namen wie `WidgetStore` in der Widget-Erweiterung
    static let group = "group.io.github.pixeltoni.antonos"
    static let snapshotKey = "widgets.snapshot"
    static let actionsKey = "widgets.actions"
    /// Knubbel – gleiche Schlüssel wie `TierZustand` im Widget (Sekunden seit 1970)
    static let petFedKey = "tier.gefuettert"
    static let petBornKey = "tier.geboren"
    static let petMealsKey = "tier.mahlzeiten"
    /// Govee-Lampen – gleiche Schlüssel wie `LichtStore` im Widget
    static let lightsKeyKey = "licht.schluessel"
    static let lightsKey = "licht.geraete"

    private var shared: UserDefaults? { UserDefaults(suiteName: Self.group) }

    /// `snapshot`: Stand als JSON; `applied`: bis zu diesem Zeitpunkt (ms) sind Widget-Aktionen übernommen
    @objc func update(_ call: CAPPluginCall) {
        guard let snapshot = call.getString("snapshot"), let shared else { return call.resolve() }
        shared.set(snapshot, forKey: Self.snapshotKey)
        let applied = call.getDouble("applied") ?? 0
        if applied > 0, let raw = shared.string(forKey: Self.actionsKey), let data = raw.data(using: .utf8),
           let list = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
            let rest = list.filter { ($0["at"] as? Double ?? 0) > applied }
            if let out = try? JSONSerialization.data(withJSONObject: rest), let text = String(data: out, encoding: .utf8) {
                shared.set(text, forKey: Self.actionsKey)
            }
        }
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }

    /// Liefert die Warteschlange (JSON). Gelöscht wird erst mit dem nächsten `update`,
    /// damit das Widget bis dahin nicht kurz den alten Stand zeigt.
    @objc func takeActions(_ call: CAPPluginCall) {
        call.resolve(["actions": shared?.string(forKey: Self.actionsKey) ?? "[]"])
    }

    /// Knubbels Zustand aus dem gemeinsamen Speicher (ms); leer, wenn noch keiner geschlüpft ist
    @objc func getPet(_ call: CAPPluginCall) {
        guard let shared, let fed = shared.object(forKey: Self.petFedKey) as? Double else { return call.resolve([:]) }
        let born = shared.object(forKey: Self.petBornKey) as? Double ?? fed
        call.resolve(["born": born * 1000, "fed": fed * 1000, "meals": shared.integer(forKey: Self.petMealsKey)])
    }

    /// Speichert Knubbel (ms) und lässt das Haustier-Widget neu zeichnen
    @objc func setPet(_ call: CAPPluginCall) {
        guard let shared, let born = call.getDouble("born"), let fed = call.getDouble("fed") else { return call.resolve() }
        shared.set(born / 1000, forKey: Self.petBornKey)
        shared.set(fed / 1000, forKey: Self.petFedKey)
        shared.set(call.getInt("meals") ?? 0, forKey: Self.petMealsKey)
        WidgetCenter.shared.reloadTimelines(ofKind: "AntonOSHaustier")
        call.resolve()
    }

    /// Govee-Schlüssel und Lampen (JSON) fürs Licht-Widget; leerer Schlüssel löscht beides
    @objc func setLights(_ call: CAPPluginCall) {
        guard let shared else { return call.resolve() }
        let key = call.getString("key") ?? ""
        if key.isEmpty {
            shared.removeObject(forKey: Self.lightsKeyKey)
            shared.removeObject(forKey: Self.lightsKey)
        } else {
            shared.set(key, forKey: Self.lightsKeyKey)
            shared.set(call.getString("lights") ?? "[]", forKey: Self.lightsKey)
        }
        WidgetCenter.shared.reloadTimelines(ofKind: "AntonOSLicht")
        if #available(iOS 18.0, *) { ControlCenter.shared.reloadControls(ofKind: "io.github.pixeltoni.antonos.licht") }
        call.resolve()
    }

    /* ---------- iPhone-Suche (Spotlight) – Einträge aus src/lib/systemsearch.ts ---------- */

    static let searchDomain = "daywerk"

    /// Seite in Daywerk zu einem angetippten Spotlight-Treffer (Kennung „<link>|<id>“)
    static func searchLink(_ identifier: String) -> String? {
        guard let link = identifier.split(separator: "|", maxSplits: 1).first, link.hasPrefix("#/") else { return nil }
        return String(link)
    }

    /// Ersetzt alle Daywerk-Einträge in der iPhone-Suche (JSON-Liste `SearchItem`); leere Liste löscht sie
    @objc func setSearch(_ call: CAPPluginCall) {
        let raw = call.getString("items") ?? "[]"
        guard CSSearchableIndex.isIndexingAvailable() else { return call.resolve() }
        let list = (raw.data(using: .utf8).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [[String: Any]] }) ?? []
        let items: [CSSearchableItem] = list.compactMap { it in
            guard let id = it["id"] as? String, let title = it["title"] as? String, let link = it["link"] as? String else { return nil }
            let attrs = CSSearchableItemAttributeSet(contentType: UTType.text)
            attrs.title = title
            attrs.contentDescription = it["detail"] as? String
            attrs.keywords = it["keywords"] as? [String]
            return CSSearchableItem(uniqueIdentifier: "\(link)|\(id)", domainIdentifier: Self.searchDomain, attributeSet: attrs)
        }
        let index = CSSearchableIndex.default()
        index.deleteSearchableItems(withDomainIdentifiers: [Self.searchDomain]) { _ in
            if items.isEmpty { return call.resolve() }
            index.indexSearchableItems(items) { error in
                if let error { call.reject(error.localizedDescription) } else { call.resolve() }
            }
        }
    }
}
