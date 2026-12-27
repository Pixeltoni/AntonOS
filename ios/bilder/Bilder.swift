import SwiftUI
import WidgetKit

// Nur zum Ansehen: zeichnet die Widgets in einer kleinen App im Simulator
let jetzt: Date = Calendar.current.date(bySettingHour: 10, minute: 40, second: 0, of: Date())!
let stand: Snapshot = {
    var s = Snapshot.preview
    let day = WidgetStore.dayString(jetzt)
    let end = jetzt.addingTimeInterval(36_000).timeIntervalSince1970 * 1000
    s.agenda = [
        WAgenda(day: day, title: "Mensa mit Lea", time: "12:30", endTime: "", color: "#007AFF", kind: "event", location: "", endsAt: end),
        WAgenda(day: day, title: "Tutorium LA", time: "14:00", endTime: "15:30", color: "#007AFF", kind: "event", location: "HS 3", endsAt: end),
        WAgenda(day: day, title: "Kochen mit Papa", time: "18:30", endTime: "", color: "#007AFF", kind: "event", location: "", endsAt: end),
    ]
    s.tasks.append(WTask(id: "9", title: "Bibliothek", done: false, overdue: false, dueLabel: ""))
    s.tasksOpen = 3
    s.bands = [WBand(day: day, blocks: [
        WBandBlock(title: "Analysis II", start: 495, end: 585, kind: "lecture"), WBandBlock(title: "Mensa mit Lea", start: 750, end: 795, kind: "event"),
        WBandBlock(title: "Tutorium LA", start: 840, end: 930, kind: "lecture"), WBandBlock(title: "Kochen mit Papa", start: 1110, end: 1170, kind: "event"),
    ], focus: WBandFocus(title: "Übungsblatt 4", start: 960, end: 1050))]
    for (i, n) in ["Avocados", "Joghurt", "Spaghetti"].enumerated() { s.shopping.append(WShopping(id: "z\(i)", name: n, amount: "", done: false)) }
    s.shoppingOpen = 6
    return s
}()
let eintrag = SnapshotEntry(date: jetzt, snapshot: stand)
let modus = ProcessInfo.processInfo.environment["MODUS"] ?? "hell"
let seite = Int(ProcessInfo.processInfo.environment["SEITE"] ?? "0") ?? 0

// WidgetKit gibt die Größe nur zum Lesen heraus, darum ersetzt der Ablauf sie in der Kopie durch diese
private struct FamilyKey: EnvironmentKey { static let defaultValue: WidgetFamily = .systemSmall }
private struct ModeKey: EnvironmentKey { static let defaultValue: WidgetRenderingMode = .fullColor }
extension EnvironmentValues {
    var bildFamily: WidgetFamily { get { self[FamilyKey.self] } set { self[FamilyKey.self] = newValue } }
    var bildMode: WidgetRenderingMode { get { self[ModeKey.self] } set { self[ModeKey.self] = newValue } }
}

struct Karte: View {
    let family: WidgetFamily
    let inhalt: AnyView
    var grund = AnyView(Pur.paper)
    var margin: CGFloat = 16
    init(_ family: WidgetFamily, _ inhalt: some View, grund: some View = Pur.paper, margin: CGFloat = 16) {
        self.family = family; self.inhalt = AnyView(inhalt); self.grund = AnyView(grund); self.margin = margin
    }
    var size: CGSize {
        switch family {
        case .systemSmall: CGSize(width: 158, height: 158)
        case .systemMedium: CGSize(width: 338, height: 158)
        case .systemLarge: CGSize(width: 338, height: 354)
        case .accessoryCircular: CGSize(width: 72, height: 72)
        case .accessoryRectangular: CGSize(width: 160, height: 72)
        case .systemExtraLarge: CGSize(width: 700, height: 338)
        default: CGSize(width: 338, height: 550)
        }
    }
    var lock: Bool { family == .accessoryCircular || family == .accessoryRectangular }
    var body: some View {
        inhalt
            .environment(\.bildFamily, family)
            .environment(\.bildMode, modus == "klar" ? .accented : .fullColor)
            .padding(lock ? 0 : margin)
            .frame(width: size.width, height: size.height)
            .background { if !lock { if modus == "klar" { Color.white.opacity(0.2) } else { grund } } }
            .clipShape(RoundedRectangle(cornerRadius: lock ? 0 : 24, style: .continuous))
    }
}

struct Reihe<C: View>: View {
    @ViewBuilder var c: C
    var body: some View { HStack(spacing: 22) { c }.frame(width: 338) }
}

struct Seiten: View {
    var body: some View {
        VStack(spacing: 14) { inhalt }
            .environment(\.locale, Locale(identifier: "de_DE"))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(modus == "hell" ? Color(hex: "#B5C2CB") : modus == "klar" ? Color(hex: "#4A6272") : Color(hex: "#20282F"))
            .ignoresSafeArea()
            .environment(\.colorScheme, modus == "hell" ? .light : .dark)
    }
    var inhalt: AnyView {
        switch seite {
        case 0: AnyView(seite0)
        case 1: AnyView(seite1)
        case 2: AnyView(seite2)
        case 3: AnyView(seite3)
        case 4: AnyView(seite4)
        case 5: AnyView(seite5)
        case 6: AnyView(seite6)
        case 7: AnyView(seite7)
        case 8: AnyView(seite8)
        case 9: AnyView(seite9)
        default: AnyView(seite10)
        }
    }
    @ViewBuilder var seite0: some View {
        Karte(.systemMedium, TagesbandView(entry: eintrag))
        Reihe { Karte(.systemSmall, SatzView(entry: eintrag, satz: Satz.all(stand, now: jetzt)[1])); Karte(.systemSmall, AlarmView(entry: eintrag)) }
        Karte(.systemMedium, TodayView(entry: eintrag))
        Karte(.systemLarge, TodayView(entry: eintrag))
    }
    @ViewBuilder var seite1: some View {
        Karte(.systemLarge, UebersichtView(entry: eintrag))
        Karte(.systemLarge, CockpitView(entry: eintrag))
    }
    @ViewBuilder var seite2: some View {
        if #available(iOS 27.0, *) { Karte(.systemExtraLargePortrait, UebersichtView(entry: eintrag)) }
        Karte(.systemMedium, HabitsView(entry: eintrag))
    }
    @ViewBuilder var seite3: some View {
        Reihe { Karte(.systemSmall, HabitsView(entry: eintrag)); Karte(.systemSmall, RingsWidgetView(entry: eintrag)) }
        Karte(.systemLarge, HabitsView(entry: eintrag))
        Karte(.systemMedium, JahrView(entry: JahrEntry(date: jetzt, snapshot: stand)))
    }
    @ViewBuilder var seite4: some View {
        Karte(.systemLarge, JahrView(entry: JahrEntry(date: jetzt, snapshot: stand)))
        Reihe { Karte(.systemSmall, WasserView(entry: eintrag), grund: WasserGrund(share: 0.75)); Karte(.systemSmall, TrainingView(entry: eintrag)) }
        Karte(.systemMedium, KoerperView(entry: KoerperEntry(date: jetzt, body: stand.bodyweight)))
    }
    @ViewBuilder var seite5: some View {
        Reihe { Karte(.systemSmall, KoerperView(entry: KoerperEntry(date: jetzt, body: stand.bodyweight))); Karte(.systemSmall, RauchenView(entry: RauchenEntry(date: jetzt, smoking: stand.smoking))) }
        Karte(.systemMedium, RauchenView(entry: RauchenEntry(date: jetzt, smoking: stand.smoking)))
        Reihe { Karte(.systemSmall, CountdownView(entry: eintrag)); Karte(.systemSmall, KetteView(entry: eintrag)) }
        Reihe { Karte(.systemSmall, KartenView(entry: eintrag)); Karte(.systemSmall, BudgetView(entry: eintrag)) }
    }
    @ViewBuilder var seite6: some View {
        Karte(.systemMedium, KartenView(entry: eintrag))
        Reihe { Karte(.systemSmall, TagebuchView(entry: eintrag)); Karte(.systemSmall, LichtView(entry: .preview)) }
        Karte(.systemMedium, ShoppingView(entry: eintrag))
        Karte(.systemMedium, LichtView(entry: .preview), margin: 11)
    }
    @ViewBuilder var seite7: some View {
        Karte(.systemLarge, LichtView(entry: .preview))
        Karte(.systemMedium, AlarmListView(entry: eintrag))
        Reihe { Karte(.systemSmall, AlarmListView(entry: eintrag)); Karte(.systemSmall, LaeuferView(entry: LaeuferEntry(date: jetzt))) }
    }
    @ViewBuilder var seite8: some View {
        Karte(.systemMedium, BaukastenView(entry: BaukastenEntry(date: jetzt, widget: .sample)), margin: 0)
        Karte(.systemMedium, HaustierView(entry: tier))
        Reihe { Karte(.systemSmall, HaustierView(entry: tier)); Karte(.systemSmall, BaukastenView(entry: BaukastenEntry(date: jetzt, widget: .sample)), margin: 0) }
        Reihe { Karte(.systemSmall, EmptyHint()); Karte(.systemSmall, TrainingView(entry: SnapshotEntry(date: jetzt, snapshot: leer))) }
    }
    @ViewBuilder var seite9: some View {
        HStack(spacing: 14) { Karte(.accessoryCircular, AlarmView(entry: eintrag)); Karte(.accessoryCircular, TagesbandView(entry: eintrag)); Karte(.accessoryCircular, HabitsView(entry: eintrag)); Karte(.accessoryCircular, CountdownView(entry: eintrag)) }
        HStack(spacing: 14) { Karte(.accessoryCircular, RingsWidgetView(entry: eintrag)); Karte(.accessoryCircular, RauchenView(entry: RauchenEntry(date: jetzt, smoking: stand.smoking))); Karte(.accessoryCircular, HaustierView(entry: tier)) }
        HStack(spacing: 18) { Karte(.accessoryRectangular, TagesbandView(entry: eintrag)); Karte(.accessoryRectangular, HabitsView(entry: eintrag)) }
        HStack(spacing: 18) { Karte(.accessoryRectangular, AlarmView(entry: eintrag)); Karte(.accessoryRectangular, AlarmListView(entry: eintrag)) }
        HStack(spacing: 18) { Karte(.accessoryRectangular, RingsWidgetView(entry: eintrag)); Karte(.accessoryRectangular, CountdownView(entry: eintrag)) }
        HStack(spacing: 18) { Karte(.accessoryRectangular, BudgetView(entry: eintrag)); Karte(.accessoryRectangular, NextEventView(entry: eintrag)) }
        HStack(spacing: 18) { Karte(.accessoryRectangular, KartenView(entry: eintrag)); Karte(.accessoryRectangular, RauchenView(entry: RauchenEntry(date: jetzt, smoking: stand.smoking))) }
        HStack(spacing: 18) { Karte(.accessoryRectangular, HaustierView(entry: tier)); Karte(.accessoryRectangular, LaeuferView(entry: LaeuferEntry(date: jetzt))) }
    }
    @ViewBuilder var seite10: some View {
        VorschauFokus()
        Karte(.systemSmall, LichtView(entry: LichtEntry(date: jetzt, lights: [LichtEntry.preview.lights[2]])))
    }
}
let tier = HaustierEntry(date: jetzt, fed: jetzt.addingTimeInterval(-3 * 3600), born: jetzt.addingTimeInterval(-12 * 86_400), meals: 41)
let leer: Snapshot = { var s = stand; s.training = nil; return s }()

@main struct BilderApp: App {
    init() {
        for url in Bundle.main.urls(forResourcesWithExtension: "otf", subdirectory: nil) ?? [] { CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil) }
    }
    var body: some Scene { WindowGroup { Seiten().statusBarHidden() } }
}
