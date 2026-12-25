import UIKit
import Capacitor

/// Szenen-Lebenszyklus (Pflicht für Apps mit dem iOS-27-SDK, sonst startet die App nicht).
/// Fenster und `AntonBridgeViewController` legt UIKit selbst aus Main.storyboard an
/// (`UISceneStoryboardFile` in Info.plist). Links und Aktivitäten kommen jetzt hier an statt im
/// `AppDelegate` und gehen wie bisher an Capacitor (`appUrlOpen`, `getLaunchUrl`).
class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        // Kaltstart über einen Link (Widget, Mitteilung, Kurzbefehl) oder einen Treffer der iPhone-Suche
        for context in connectionOptions.urlContexts { open(context) }
        for activity in connectionOptions.userActivities { handle(activity) }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        for context in URLContexts { open(context) }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        handle(userActivity)
    }

    private func open(_ context: UIOpenURLContext) {
        var options: [UIApplication.OpenURLOptionsKey: Any] = [.openInPlace: context.options.openInPlace]
        if let source = context.options.sourceApplication { options[.sourceApplication] = source }
        if let annotation = context.options.annotation { options[.annotation] = annotation }
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: context.url, options: options)
    }

    private func handle(_ activity: NSUserActivity) {
        if AppDelegate.openSearchResult(activity) { return }
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: activity) { _ in }
    }
}
