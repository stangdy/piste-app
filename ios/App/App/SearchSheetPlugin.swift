import Capacitor
import SwiftUI
import UIKit

/// "Where to?" in the phone's own sliding sheet, as in Apple Maps. The web page sends everything it shows,
/// already in the user's language (app/picker.ts), and hears which row they tapped.
/// Called by app/platform/native.ts.
@objc(SearchSheetPlugin)
public class SearchSheetPlugin: CAPPlugin, CAPBridgedPlugin, UIAdaptivePresentationControllerDelegate {
    public let identifier = "SearchSheetPlugin"
    public let jsName = "SearchSheet"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "prepare", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "trouble", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "close", returnType: CAPPluginReturnPromise),
    ]

    static weak var shared: SearchSheetPlugin?
    let model = SheetModel()
    /// A sheet of its own, only where the card with the search bar isn't up.
    private weak var shown: UIViewController?
    /// The list has just been pulled up by a finger, so the keyboard stays away.
    private var byFinger = false

    override public func load() {
        SearchSheetPlugin.shared = self
        // Typing has begun in the card's own bar: it grows, and the page sends what there is to find.
        model.began = {
            guard let panel = CardPanelPlugin.shared, !panel.searching else { return }
            panel.searchTapped()
        }
        model.pick = { [weak self] id in
            // Pasting a pin link reads what they copied, which only the app itself can do without asking.
            if id == "paste" { self?.notifyListeners("paste", data: ["text": UIPasteboard.general.string ?? ""]) }
            else { self?.notifyListeners("pick", data: ["id": id]) }
        }
        model.remove = { [weak self] id in self?.notifyListeners("remove", data: ["id": id]) }
        model.cancel = { [weak self] in self?.dismiss() }
    }

    @objc func open(_ call: CAPPluginCall) {
        let content = SheetContent(call.options as? [String: Any] ?? [:])
        DispatchQueue.main.async {
            self.model.content = content
            self.model.trouble = nil
            self.model.anyway = nil
            // The card with the search bar grows into it, where that is up: the same card, showing more.
            if CardPanelPlugin.shared?.search(true) == true {
                if self.byFinger { self.byFinger = false } else if content.typing { self.model.keyboard = true }
                return call.resolve()
            }
            self.model.typed = ""
            self.model.opened = []
            guard self.shown == nil, var parent = self.bridge?.viewController else { return call.resolve() }
            // Over the panel of cards, where that is up.
            while let above = parent.presentedViewController, !above.isBeingDismissed { parent = above }
            let host = UIHostingController(rootView: SearchSheetView(model: self.model))
            host.overrideUserInterfaceStyle = .light
            host.view.backgroundColor = .systemGroupedBackground
            if let sheet = host.sheetPresentationController {
                sheet.detents = [.large()]
                sheet.prefersGrabberVisible = true
                sheet.preferredCornerRadius = 14
            }
            host.presentationController?.delegate = self
            parent.present(host, animated: true)
            self.shown = host
            call.resolve()
        }
    }

    @objc func prepare(_ call: CAPPluginCall) {
        let content = SheetContent(call.options as? [String: Any] ?? [:])
        DispatchQueue.main.async {
            self.model.content = content
            call.resolve()
        }
    }

    @objc func trouble(_ call: CAPPluginCall) {
        let text = call.getString("text")
        let anyway = (call.getObject("anyway")).map { SheetRow($0) }
        DispatchQueue.main.async {
            self.model.trouble = text
            self.model.anyway = anyway
            call.resolve()
        }
    }

    @objc func close(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.dismiss(telling: false)
            call.resolve()
        }
    }

    /// Pulled up by a finger: the list shows, and the page is about to send it anew.
    func pulledOpen() { byFinger = true }

    /// The card has gone back to its own height.
    func putAway() {
        model.keyboard = false
        model.typed = ""
        model.trouble = nil
        model.anyway = nil
        model.opened = []
        byFinger = false
        notifyListeners("closed", data: [:])
    }

    private func dismiss(telling: Bool = true) {
        guard let shown else {
            if let panel = CardPanelPlugin.shared, panel.searching {
                panel.search(false)
                putAway()
            }
            return
        }
        shown.dismiss(animated: true)
        self.shown = nil
        if telling { notifyListeners("closed", data: [:]) }
    }

    /// Swiped down.
    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        shown = nil
        notifyListeners("closed", data: [:])
    }
}

struct SheetRow: Identifiable {
    let id: String
    let title: String
    let detail: String?
    let colour: Color
    let symbol: String?
    let letter: String?
    let removable: Bool

    init(_ data: [String: Any]) {
        id = data["id"] as? String ?? ""
        title = data["title"] as? String ?? ""
        detail = data["detail"] as? String
        colour = Color(hex: data["colour"] as? String ?? "#8e8e93")
        symbol = data["symbol"] as? String
        letter = data["letter"] as? String
        removable = data["removable"] as? Bool ?? false
    }
}

struct SheetSection: Identifiable {
    let id: String
    let title: String
    var rows: [SheetRow]
    /// Rows kept back until they are asked for, and the words of the line that shows them and puts them away.
    var more: [SheetRow] = []
    var show = "", hide = ""
}

struct SheetContent {
    var placeholder = "", cancel = "", remove = "", nothing = "", caution = "", nearbyTitle = ""
    var nearby: [SheetRow] = []
    var sections: [SheetSection] = []
    var searchable: [SheetRow] = []
    var most = 20
    /// Whether to begin with the keyboard up.
    var typing = true

    init() {}
    init(_ data: [String: Any]) {
        placeholder = data["placeholder"] as? String ?? ""
        cancel = data["cancel"] as? String ?? ""
        remove = data["remove"] as? String ?? ""
        nothing = data["nothing"] as? String ?? ""
        caution = data["caution"] as? String ?? ""
        nearbyTitle = data["nearbyTitle"] as? String ?? ""
        let rows = { (key: Any?) in ((key as? [[String: Any]]) ?? []).map(SheetRow.init) }
        nearby = rows(data["nearby"])
        sections = ((data["sections"] as? [[String: Any]]) ?? []).enumerated().map { index, section in
            let more = section["more"] as? [String: Any] ?? [:]
            return SheetSection(id: "\(index)", title: section["title"] as? String ?? "", rows: rows(section["rows"]),
                                more: rows(more["rows"]), show: more["show"] as? String ?? "", hide: more["hide"] as? String ?? "")
        }
        searchable = rows(data["searchable"])
        most = data["most"] as? Int ?? 20
        typing = data["typing"] as? Bool ?? true
    }
}

final class SheetModel: ObservableObject {
    @Published var content = SheetContent()
    @Published var typed = ""
    @Published var trouble: String?
    @Published var anyway: SheetRow?
    /// Whether the card's own bar is being typed in.
    @Published var keyboard = false
    /// The card is open to its list, or on its way there or back.
    @Published var open = false
    /// The sections, by title, whose kept-back rows are showing.
    @Published var opened: Set<String> = []
    var began: () -> Void = {}
    var pick: (String) -> Void = { _ in }
    var remove: (String) -> Void = { _ in }
    var cancel: () -> Void = {}

    /// As in app/picker.ts: however it's typed, accents and all, names that start with it first.
    var found: [SheetRow] {
        let wanted = SheetModel.plain(typed.trimmingCharacters(in: .whitespaces))
        guard !wanted.isEmpty else { return [] }
        let matching = content.searchable.filter { SheetModel.plain($0.title).contains(wanted) }
        let first = matching.filter { SheetModel.plain($0.title).hasPrefix(wanted) }
        let rest = matching.filter { !SheetModel.plain($0.title).hasPrefix(wanted) }
        return Array((first + rest).prefix(content.most))
    }

    static func plain(_ text: String) -> String {
        text.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).replacingOccurrences(of: "’", with: "'")
    }

    func removeRow(_ id: String) {
        for index in content.sections.indices { content.sections[index].rows.removeAll { $0.id == id } }
        content.sections.removeAll { $0.rows.isEmpty && $0.more.isEmpty }
        remove(id)
    }
}

struct SearchSheetView: View {
    @ObservedObject var model: SheetModel
    @FocusState private var typing: Bool

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                HStack(spacing: 6) {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                    TextField(model.content.placeholder, text: $model.typed)
                        .focused($typing)
                        .submitLabel(.search)
                        .autocorrectionDisabled()
                    if !model.typed.isEmpty {
                        Button { model.typed = "" } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                            .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 10)
                .frame(height: 40)
                .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 11))
                Button(model.content.cancel) { model.cancel() }
            }
            .padding(.horizontal, 16)
            .padding(.top, 20)
            .padding(.bottom, 6)

            SearchList(model: model, nearby: true)
        }
        .background(Color(.systemGroupedBackground))
        .onAppear { DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { typing = true } }
    }
}

/// Everywhere they can go, or what they typed finds.
struct SearchList: View {
    @ObservedObject var model: SheetModel
    /// Begins with the round shortcuts, where nothing above it has them.
    var nearby = false
    /// Room to leave below the last line.
    var foot: CGFloat = 0
    /// In the card, lines sit on it as Saved's do; in a sheet of its own, as the phone's own lists.
    private var behind: Color? { nearby ? nil : Color(.secondarySystemBackground).opacity(0.85) }

    var body: some View {
        List {
            if let trouble = model.trouble {
                Section {
                    Text(trouble).font(.body.weight(.semibold)).listRowBackground(behind)
                    if let anyway = model.anyway { RowView(row: anyway) { model.pick(anyway.id) }.listRowBackground(behind) }
                }
            }
            if model.typed.trimmingCharacters(in: .whitespaces).isEmpty {
                if model.content.nearby.isEmpty {
                    // Choosing where a route starts: only places.
                } else if nearby {
                Section(header: Header(model.content.nearbyTitle)) {
                    HStack(alignment: .top) {
                        ForEach(model.content.nearby) { row in
                            Button { model.pick(row.id) } label: {
                                VStack(spacing: 6) {
                                    Badge(row: row, size: 52)
                                    Text(row.title).font(.footnote).foregroundStyle(Color(.secondaryLabel)).lineLimit(1).minimumScaleFactor(0.8)
                                }
                                .frame(maxWidth: .infinity)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.vertical, 8)
                }
                } else {
                    // The card's own shortcuts are above: only what they don't have.
                    Section(header: Header(model.content.nearbyTitle)) {
                        ForEach(model.content.nearby.filter { $0.id.hasPrefix("nearest-") }) { row in RowView(row: row) { model.pick(row.id) }.listRowBackground(behind) }
                    }
                }
                ForEach(model.content.sections) { section in
                    Section(header: Header(section.title)) {
                        ForEach(section.rows) { row in
                            RowView(row: row) { model.pick(row.id) }.listRowBackground(behind)
                                .swipeActions(allowsFullSwipe: true) {
                                    if row.removable {
                                        Button(model.content.remove, role: .destructive) { model.removeRow(row.id) }
                                    }
                                }
                        }
                        if !section.more.isEmpty {
                            let open = model.opened.contains(section.title)
                            MoreRow(words: open ? section.hide : section.show, open: open) {
                                withAnimation { if open { model.opened.remove(section.title) } else { model.opened.insert(section.title) } }
                            }
                            .listRowBackground(behind)
                            if open { ForEach(section.more) { row in RowView(row: row) { model.pick(row.id) }.listRowBackground(behind) } }
                        }
                    }
                }
                Section { } footer: { Text(model.content.caution) }
            } else {
                let found = model.found
                Section {
                    if found.isEmpty { Text(model.content.nothing).foregroundStyle(.secondary).listRowBackground(behind) }
                    ForEach(found) { row in RowView(row: row) { model.pick(row.id) }.listRowBackground(behind) }
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(nearby ? .automatic : .hidden)
        .safeAreaInset(edge: .bottom) { Color.clear.frame(height: foot) }
        .scrollDismissesKeyboard(.immediately)
        .onChange(of: model.typed) { _ in
            if model.trouble != nil { model.trouble = nil; model.anyway = nil }
        }
    }
}

/// A big bold section title, as Apple Maps has.
struct Header: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        if !text.isEmpty { Text(text).font(.title3.bold()).foregroundStyle(Color(.label)).textCase(nil).padding(.leading, -4) }
    }
}

/// The line that shows the rows kept back, and puts them away again.
struct MoreRow: View {
    let words: String
    let open: Bool
    let tap: () -> Void
    var body: some View {
        Button(action: tap) {
            HStack {
                Text(words).foregroundStyle(Color.accentColor)
                Spacer(minLength: 8)
                Image(systemName: "chevron.down").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                    .rotationEffect(.degrees(open ? 180 : 0)).accessibilityHidden(true)
            }
            .contentShape(Rectangle())
            .padding(.vertical, 6)
        }
        .buttonStyle(.plain)
    }
}

struct RowView: View {
    let row: SheetRow
    let tap: () -> Void
    var body: some View {
        Button(action: tap) {
            HStack(spacing: 12) {
                Badge(row: row, size: 34)
                VStack(alignment: .leading, spacing: 2) {
                    Text(row.title).font(.body.weight(.semibold)).foregroundStyle(Color(.label))
                    if let detail = row.detail, !detail.isEmpty { Text(detail).font(.subheadline).foregroundStyle(.secondary) }
                }
                Spacer(minLength: 0)
            }
            .contentShape(Rectangle())
            .padding(.vertical, 2)
        }
        .buttonStyle(.plain)
    }
}

/// A round badge in the place's colour, with its symbol or a letter.
struct Badge: View {
    let row: SheetRow
    let size: CGFloat
    var body: some View {
        ZStack {
            Circle().fill(row.colour)
            if let letter = row.letter {
                Text(letter).font(.system(size: size * 0.45, weight: .bold)).foregroundStyle(.white)
            } else if let symbol = row.symbol {
                Image(systemName: symbol).font(.system(size: size * 0.45, weight: .semibold)).foregroundStyle(.white)
            }
        }
        .frame(width: size, height: size)
    }
}

extension Color {
    /// From "#rrggbb".
    init(hex: String) {
        let digits = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        let value = UInt64(digits, radix: 16) ?? 0x8e8e93
        self.init(red: Double((value >> 16) & 0xff) / 255, green: Double((value >> 8) & 0xff) / 255, blue: Double(value & 0xff) / 255)
    }
}
