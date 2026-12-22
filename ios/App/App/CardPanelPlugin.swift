import Capacitor
import Charts
import Combine
import SwiftUI
import UIKit

/// The cards along the bottom, in the phone's own sliding panel, as in Apple Maps. Every card is drawn the
/// same way, from building blocks the web page sends (core/card.ts, app/native-cards.ts); presses, switches
/// and sliders are sent back by id. The panel stays up, and the map behind it can still be used.
/// Called by app/platform/native.ts.
@objc(CardPanelPlugin)
public class CardPanelPlugin: CAPPlugin, CAPBridgedPlugin, UISheetPresentationControllerDelegate {
    public let identifier = "CardPanelPlugin"
    public let jsName = "CardPanel"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hide", returnType: CAPPluginReturnPromise),
    ]

    private let model = PanelModel()
    private var host: UIHostingController<PanelView>?
    private var watching: AnyCancellable?
    private var link: CADisplayLink?
    private var lastTop: CGFloat = -1
    /// The card last shown, to tell a new card from a changed one.
    private var lastName = ""
    /// The size a new card asked for, kept until it has been measured.
    private var wanted: UISheetPresentationController.Detent.Identifier?

    static let compact = UISheetPresentationController.Detent.Identifier("compact")
    static let half = UISheetPresentationController.Detent.Identifier("half")
    static let full = UISheetPresentationController.Detent.Identifier("full")

    override public func load() {
        model.tap = { [weak self] id in self?.notifyListeners("tap", data: ["id": id]) }
        model.change = { [weak self] id, value in self?.notifyListeners("change", data: ["id": id, "value": value]) }
        // Measured anew: the panel grows or shrinks to suit.
        watching = model.$sizes.removeDuplicates().sink { [weak self] _ in
            DispatchQueue.main.async {
                guard let self else { return }
                self.fit(selecting: self.wanted)
            }
        }
    }

    @objc func show(_ call: CAPPluginCall) {
        guard let data = try? JSONSerialization.data(withJSONObject: call.options ?? [:]),
              let card = try? JSONDecoder().decode(PanelCard.self, from: data)
        else { return call.reject("Not a card") }
        DispatchQueue.main.async {
            let fresh = card.name != self.lastName
            self.lastName = card.name
            withAnimation(.easeInOut(duration: 0.25)) { self.model.card = card }
            if self.host == nil { self.present() }
            // A new card opens in full; browsing keeps whatever size they left it at.
            else if fresh {
                self.wanted = card.name == "browse" ? nil : CardPanelPlugin.half
                self.fit(selecting: self.wanted)
                // Measured by the next moment or two; after that, they choose.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { self.wanted = nil }
            }
            call.resolve()
        }
    }

    @objc func hide(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.host?.dismiss(animated: true)
            self.host = nil
            self.link?.invalidate()
            self.link = nil
            call.resolve()
        }
    }

    private func present() {
        guard let parent = bridge?.viewController else { return }
        // Wait until the app is on screen, as it may not be at first.
        guard parent.view.window != nil, parent.presentedViewController == nil else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { if self.host == nil { self.present() } }
            return
        }
        let host = UIHostingController(rootView: PanelView(model: model))
        host.overrideUserInterfaceStyle = .light
        // From iOS 26 the sheet itself is Liquid Glass, see-through over the map as in Apple Maps; a colour here would cover it.
        if #available(iOS 26, *) { host.view.backgroundColor = .clear } else { host.view.backgroundColor = .systemBackground }
        host.isModalInPresentation = true
        if let sheet = host.sheetPresentationController {
            sheet.delegate = self
            sheet.prefersGrabberVisible = true
            sheet.preferredCornerRadius = 16
            sheet.prefersScrollingExpandsWhenScrolledToEdge = false
            sheet.prefersEdgeAttachedInCompactHeight = true
            sheet.widthFollowsPreferredContentSizeWhenEdgeAttached = true
        }
        self.host = host
        fit(selecting: CardPanelPlugin.full)
        parent.present(host, animated: true)
        let link = CADisplayLink(target: self, selector: #selector(report))
        // As often as the screen draws, up to 120 times a second, so what sits above the panel keeps up with a finger.
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
        link.add(to: .main, forMode: .common)
        self.link = link
    }

    /// The sizes it can be pulled to: just its top (as far as the search bar, or the title), and all of it.
    private func fit(selecting: UISheetPresentationController.Detent.Identifier?) {
        guard let sheet = host?.sheetPresentationController else { return }
        let sizes = model.sizes
        let full = UISheetPresentationController.Detent.custom(identifier: CardPanelPlugin.full) { context in
            min(sizes.full, context.maximumDetentValue)
        }
        var detents = [full]
        // A long card opens half way, as Apple Maps' do, leaving the map in view; pulled up, it shows the rest.
        let screen = host?.view.window?.bounds.height ?? UIScreen.main.bounds.height
        if sizes.full > screen * 0.55 {
            detents.insert(.custom(identifier: CardPanelPlugin.half) { context in min(screen * 0.45, context.maximumDetentValue) }, at: 0)
        }
        if sizes.compact > 0, sizes.compact < sizes.full - 24 {
            // The phone adds the home bar's gap below a sheet's own height; the card's measure already runs to the screen's foot.
            let gap = host?.view.window?.safeAreaInsets.bottom ?? 0
            detents.insert(.custom(identifier: CardPanelPlugin.compact) { _ in max(60, sizes.compact - gap) }, at: 0)
        }
        // Asked for a size it doesn't have: the nearest bigger one.
        var selecting = selecting
        if selecting == CardPanelPlugin.half, !detents.contains(where: { $0.identifier == CardPanelPlugin.half }) { selecting = CardPanelPlugin.full }
        sheet.animateChanges {
            sheet.detents = detents
            // The map behind stays in use at every size.
            sheet.largestUndimmedDetentIdentifier = CardPanelPlugin.full
            if let selecting { sheet.selectedDetentIdentifier = selecting }
            else if !detents.contains(where: { $0.identifier == sheet.selectedDetentIdentifier }) { sheet.selectedDetentIdentifier = CardPanelPlugin.full }
            sheet.invalidateDetents()
        }
    }

    /// Pulled down to just its top, a card that can be closed closes, as Apple's do.
    public func sheetPresentationControllerDidChangeSelectedDetentIdentifier(_ sheet: UISheetPresentationController) {
        guard sheet.selectedDetentIdentifier == CardPanelPlugin.compact, let close = model.card.close else { return }
        notifyListeners("tap", data: ["id": close])
    }

    /// Where the panel's top is, as it moves, so the page can keep things above it.
    @objc private func report() {
        guard let view = host?.view, view.window != nil else { return }
        // Where it is on screen now, part-way through any slide.
        let top = (view.layer.presentation() ?? view.layer).convert(CGPoint.zero, to: nil).y
        let now = CACurrentMediaTime()
        defer { lastTop = top; lastTime = now }
        guard abs(top - lastTop) >= 0.5 else {
            // Come to rest: where it really is, in place of the last guess ahead.
            if abs(top - lastSent) >= 0.5 { send(top) }
            return
        }
        // The page draws a moment after hearing, so on the move it is told where the panel is about to be.
        let speed = now > lastTime ? (top - lastTop) / CGFloat(now - lastTime) : 0
        send(top + max(-40, min(40, speed * CardPanelPlugin.lead)))
    }

    /// How far ahead, in seconds, a moving panel's place is told: about the time the page takes to draw it.
    private static let lead: CGFloat = 0.03
    private var lastTime: CFTimeInterval = 0
    private var lastSent: CGFloat = -1

    private func send(_ top: CGFloat) {
        lastSent = top
        notifyListeners("top", data: ["top": top])
    }
}

// MARK: What the page sends

struct PanelAction: Decodable, Hashable {
    let id: String
    let label: String
    let symbol: String?
    let colour: String?
}

struct PanelMenuItem: Decodable, Hashable, Identifiable {
    let id: String
    let label: String
    let symbol: String?
    let colour: String?
    let on: Bool?
    let dim: Bool?
}

struct PanelShortcut: Decodable, Hashable, Identifiable {
    let id: String
    let label: String
    let symbol: String?
    let colour: String?
    let menu: [PanelMenuItem]?
}

struct PanelButton: Decodable, Hashable, Identifiable {
    let id: String
    let label: String
    let symbol: String?
    let colour: String?
    let style: String
    let icon: Bool?
    let menu: [PanelMenuItem]?
}

/// Some words, or a colour mark: a run's dot, or a lift's square.
struct PanelPiece: Decodable, Hashable {
    let text: String?
    let mark: String?
    let square: Bool?
}

/// Words with their colour marks drawn in line, as the page shows them.
func marked(_ pieces: [PanelPiece]) -> Text {
    pieces.reduce(Text("")) { line, piece in
        if let mark = piece.mark {
            let shape = Text(Image(systemName: piece.square == true ? "square.fill" : "circle.fill"))
                .font(.system(size: 12))
                .baselineOffset(1)
                .foregroundColor(Color(hex: mark))
            return line + shape + Text("\u{2009}")
        }
        return line + Text(piece.text ?? "")
    }
}

struct PanelChart: Decodable, Hashable {
    let id: String
    let points: [[Double]]
    let floor: Double
    let ceiling: Double
    let colour: String
    let steep: [Double]?
    let skier: Double?
    let picked: Int?
    let start: String
    let end: String
    let read: String
}

struct PanelFigure: Decodable, Hashable {
    let value: String
    let label: String
}

enum PanelBlock: Decodable, Hashable {
    case title(text: String, detail: String?, close: String?)
    case text(text: String, tone: String, pieces: [PanelPiece]?)
    case search(go: PanelAction, menu: PanelAction?)
    case shortcuts([PanelShortcut])
    case buttons([PanelButton])
    case figures([PanelFigure])
    case list([String], pieces: [[PanelPiece]?]?)
    case toggle(id: String, label: String, on: Bool)
    case slider(id: String, label: String, min: Double, max: Double, step: Double, value: Double)
    case chart(PanelChart)
    case unknown

    private enum Keys: String, CodingKey { case type, text, detail, close, tone, go, menu, items, id, label, on, min, max, step, value, pieces }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        switch try c.decode(String.self, forKey: .type) {
        case "title": self = .title(text: try c.decode(String.self, forKey: .text), detail: try c.decodeIfPresent(String.self, forKey: .detail), close: try c.decodeIfPresent(String.self, forKey: .close))
        case "text": self = .text(text: try c.decode(String.self, forKey: .text), tone: try c.decode(String.self, forKey: .tone), pieces: try c.decodeIfPresent([PanelPiece].self, forKey: .pieces))
        case "search": self = .search(go: try c.decode(PanelAction.self, forKey: .go), menu: try c.decodeIfPresent(PanelAction.self, forKey: .menu))
        case "shortcuts": self = .shortcuts(try c.decode([PanelShortcut].self, forKey: .items))
        case "buttons": self = .buttons(try c.decode([PanelButton].self, forKey: .items))
        case "figures": self = .figures(try c.decode([PanelFigure].self, forKey: .items))
        case "list": self = .list(try c.decode([String].self, forKey: .items), pieces: try c.decodeIfPresent([[PanelPiece]?].self, forKey: .pieces))
        case "toggle": self = .toggle(id: try c.decode(String.self, forKey: .id), label: try c.decode(String.self, forKey: .label), on: try c.decode(Bool.self, forKey: .on))
        case "slider":
            self = .slider(id: try c.decode(String.self, forKey: .id), label: try c.decode(String.self, forKey: .label), min: try c.decode(Double.self, forKey: .min), max: try c.decode(Double.self, forKey: .max), step: try c.decode(Double.self, forKey: .step), value: try c.decode(Double.self, forKey: .value))
        case "chart": self = .chart(try PanelChart(from: decoder))
        default: self = .unknown
        }
    }

    var isSearch: Bool {
        if case .search = self { return true }
        return false
    }

    /// The panel can be pulled down to here: the search bar, or the title.
    var isTop: Bool {
        switch self {
        case .search, .title: return true
        default: return false
        }
    }
}

struct PanelCard: Decodable {
    var name = ""
    var blocks: [PanelBlock] = []
    var close: String?
    var big = false
}

struct PanelSizes: Equatable {
    var compact: CGFloat = 0
    var full: CGFloat = 200
}

final class PanelModel: ObservableObject {
    @Published var card = PanelCard()
    @Published var sizes = PanelSizes()
    var tap: (String) -> Void = { _ in }
    var change: (String, Double) -> Void = { _, _ in }
}

// MARK: How every card is drawn

private struct BottomsKey: PreferenceKey {
    static var defaultValue: [Int: CGFloat] = [:]
    static func reduce(value: inout [Int: CGFloat], nextValue: () -> [Int: CGFloat]) { value.merge(nextValue()) { $1 } }
}

/// Space above the first block, for the grabber, and below the last.
private let TOP: CGFloat = 22
private let BOTTOM: CGFloat = 12

struct PanelView: View {
    @ObservedObject var model: PanelModel

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                ForEach(Array(model.card.blocks.enumerated()), id: \.offset) { index, block in
                    BlockView(block: block, model: model)
                        .background(GeometryReader { geometry in
                            Color.clear.preference(key: BottomsKey.self, value: [index: geometry.frame(in: .named("card")).maxY])
                        })
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, TOP)
            .padding(.bottom, BOTTOM)
            .frame(maxWidth: .infinity, alignment: .leading)
            .coordinateSpace(name: "card")
        }
        .scrollDisabledWhenFits()
        .dynamicTypeSize(model.card.big ? .xxLarge : .large)
        .controlSize(.large)
        .onPreferenceChange(BottomsKey.self) { bottoms in
            let blocks = model.card.blocks
            let last = bottoms.keys.max().flatMap { bottoms[$0] } ?? 0
            // Down to the search bar where there is one, otherwise the title.
            let index = blocks.firstIndex(where: \.isSearch) ?? blocks.firstIndex(where: \.isTop)
            let top = index.flatMap { bottoms[$0] } ?? 0
            let sizes = PanelSizes(compact: top > 0 ? top + BOTTOM : 0, full: last + BOTTOM)
            if sizes != model.sizes { model.sizes = sizes }
        }
    }
}

private extension View {
    @ViewBuilder func scrollDisabledWhenFits() -> some View {
        if #available(iOS 16.4, *) { self.scrollBounceBehavior(.basedOnSize) } else { self }
    }
}

struct BlockView: View {
    let block: PanelBlock
    @ObservedObject var model: PanelModel

    var body: some View {
        switch block {
        case let .title(text, detail, close):
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(text).font(.title2.bold()).fixedSize(horizontal: false, vertical: true)
                    if let detail { Text(detail).font(.subheadline).foregroundStyle(.secondary) }
                }
                Spacer(minLength: 0)
                if let close {
                    Button { model.tap(close) } label: {
                        Image(systemName: "xmark.circle.fill").font(.system(size: 30)).symbolRenderingMode(.hierarchical).foregroundStyle(.secondary)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text("Close"))
                }
            }
        case let .text(text, tone, pieces):
            if let pieces, tone != "warning" {
                marked(pieces).font(tone == "secondary" ? .subheadline : .body).foregroundStyle(tone == "secondary" ? .secondary : .primary)
                    .fixedSize(horizontal: false, vertical: true)
            } else if tone == "warning" {
                Label { Text(text) } icon: { Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange) }
                    .font(.subheadline.weight(.semibold))
            } else {
                Text(text).font(tone == "secondary" ? .subheadline : .body).foregroundStyle(tone == "secondary" ? .secondary : .primary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        case let .search(go, menu):
            HStack(spacing: 10) {
                Button { model.tap(go.id) } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                        Text(go.label).foregroundStyle(.secondary)
                        Spacer(minLength: 0)
                    }
                    .font(.body.weight(.medium))
                    .padding(.horizontal, 12)
                    .frame(minHeight: model.card.big ? 60 : 46)
                    .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
                .buttonStyle(.plain)
                if let menu {
                    Button { model.tap(menu.id) } label: {
                        Image(systemName: menu.symbol ?? "ellipsis").font(.body.weight(.semibold))
                            .frame(width: model.card.big ? 60 : 46, height: model.card.big ? 60 : 46)
                            .background(Color(.tertiarySystemFill), in: Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text(menu.label))
                }
            }
        case let .shortcuts(items):
            HStack(alignment: .top, spacing: 4) {
                ForEach(items) { item in
                    MenuOrButton(id: item.id, menu: item.menu, model: model) {
                        VStack(spacing: 6) {
                            ZStack {
                                Circle().fill(item.colour.map(Color.init(hex:)) ?? Color(.systemBlue))
                                Image(systemName: item.symbol ?? "circle").font(.system(size: 21, weight: .semibold)).foregroundStyle(.white)
                            }
                            .frame(width: model.card.big ? 64 : 52, height: model.card.big ? 64 : 52)
                            Text(item.label).font(.footnote).foregroundStyle(Color(.secondaryLabel)).lineLimit(1).minimumScaleFactor(0.75)
                        }
                        .frame(maxWidth: .infinity)
                        .contentShape(Rectangle())
                    }
                }
            }
        case let .buttons(items):
            HStack(spacing: 10) {
                ForEach(items) { item in
                    if item.icon == true {
                        // Only its symbol, in a circle, as the menu button beside "Where to?".
                        Button { model.tap(item.id) } label: {
                            Image(systemName: item.symbol ?? "ellipsis").font(.body.weight(.semibold))
                                .frame(width: model.card.big ? 60 : 48, height: model.card.big ? 60 : 48)
                                .background(Color(.tertiarySystemFill), in: Circle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text(item.label))
                    } else {
                    MenuOrButton(id: item.id, menu: item.menu, model: model) {
                        Label {
                            Text(item.label).lineLimit(1).minimumScaleFactor(0.8)
                        } icon: {
                            if let symbol = item.symbol { Image(systemName: symbol) }
                        }
                        .font(.body.weight(.semibold))
                        .frame(maxWidth: .infinity, minHeight: model.card.big ? 60 : 48)
                        .foregroundStyle(item.style == "primary" ? Color.white : Color.accentColor)
                        .background(item.style == "primary" ? Color.accentColor : item.style == "tinted" ? Color.accentColor.opacity(0.15) : Color(.tertiarySystemFill),
                                    in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    }
                    }
                }
            }
        case let .figures(items):
            HStack(alignment: .firstTextBaseline, spacing: 22) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    VStack(alignment: .leading, spacing: 1) {
                        Text(item.value).font(.title3.bold()).monospacedDigit()
                        Text(item.label).font(.caption).foregroundStyle(.secondary)
                    }
                }
                Spacer(minLength: 0)
            }
        case let .list(items, pieces):
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                    Label { (pieces?[index].map(marked) ?? Text(item)).fixedSize(horizontal: false, vertical: true) } icon: { Image(systemName: "circle.fill").font(.system(size: 6)).foregroundStyle(.secondary) }
                        .font(.subheadline)
                }
            }
        case let .toggle(id, label, on):
            Toggle(label, isOn: Binding(get: { on }, set: { model.change(id, $0 ? 1 : 0) }))
                .font(.body.weight(.medium))
        case let .slider(id, label, min, max, step, value):
            SliderBlock(id: id, label: label, range: min...Swift.max(min + step, max), step: step, value: value, model: model)
        case let .chart(chart):
            ChartBlock(chart: chart, model: model)
        case .unknown:
            EmptyView()
        }
    }
}

/// Height along the way, the same scale for every run. A finger sliding along it picks a point.
struct ChartBlock: View {
    let chart: PanelChart
    @ObservedObject var model: PanelModel

    private struct Point: Identifiable {
        let id: Int
        let along: Double
        let height: Double
    }

    var body: some View {
        let points = chart.points.enumerated().map { Point(id: $0.offset, along: $0.element.first ?? 0, height: $0.element.last ?? 0) }
        let colour = Color(hex: chart.colour)
        let steep = chart.steep.flatMap { $0.count == 2 ? $0[0]...$0[1] : nil }
        VStack(spacing: 6) {
            Chart {
                ForEach(points) { point in
                    AreaMark(x: .value("Along", point.along), yStart: .value("Floor", chart.floor), yEnd: .value("Height", point.height))
                        .foregroundStyle(LinearGradient(colors: [colour.opacity(0.28), colour.opacity(0.04)], startPoint: .top, endPoint: .bottom))
                    LineMark(x: .value("Along", point.along), y: .value("Height", point.height), series: .value("Part", "whole"))
                        .foregroundStyle(colour)
                        .lineStyle(StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
                }
                if let steep {
                    ForEach(points.filter { steep.contains($0.along) }) { point in
                        LineMark(x: .value("Along", point.along), y: .value("Height", point.height), series: .value("Part", "steep"))
                            .foregroundStyle(colour)
                            .lineStyle(StrokeStyle(lineWidth: 7, lineCap: .round, lineJoin: .round))
                    }
                }
                if let skier = chart.skier, let near = points.min(by: { abs($0.along - skier) < abs($1.along - skier) }) {
                    PointMark(x: .value("Along", near.along), y: .value("Height", near.height))
                        .symbolSize(160)
                        .foregroundStyle(Color(.systemBlue))
                }
                if let picked = chart.picked, points.indices.contains(picked) {
                    RuleMark(x: .value("Along", points[picked].along)).foregroundStyle(Color(.secondaryLabel)).lineStyle(StrokeStyle(lineWidth: 1.5))
                    PointMark(x: .value("Along", points[picked].along), y: .value("Height", points[picked].height))
                        .symbolSize(200)
                        .foregroundStyle(colour)
                }
            }
            .chartXScale(domain: (points.first?.along ?? 0)...max((points.last?.along ?? 1), (points.first?.along ?? 0) + 1))
            .chartYScale(domain: chart.floor...max(chart.ceiling, chart.floor + 1))
            .chartXAxis(.hidden)
            .chartYAxis(.hidden)
            .chartOverlay { proxy in
                GeometryReader { geometry in
                    Rectangle().fill(.clear).contentShape(Rectangle())
                        .gesture(DragGesture(minimumDistance: 0).onChanged { drag in
                            let x = drag.location.x - geometry[proxy.plotAreaFrame].origin.x
                            guard let along: Double = proxy.value(atX: x),
                                  let nearest = points.min(by: { abs($0.along - along) < abs($1.along - along) }),
                                  nearest.id != chart.picked
                            else { return }
                            model.change(chart.id, Double(nearest.id))
                        })
                }
            }
            .frame(height: 130)
            .padding(10)
            .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            HStack {
                Text(chart.start)
                Spacer()
                Text(chart.read).fontWeight(.semibold).foregroundStyle(.primary)
                Spacer()
                Text(chart.end)
            }
            .font(.footnote)
            .foregroundStyle(.secondary)
            .monospacedDigit()
        }
    }
}

/// A slider that follows the finger straight away, and tells the page as it goes.
struct SliderBlock: View {
    let id: String
    let label: String
    let range: ClosedRange<Double>
    let step: Double
    let value: Double
    @ObservedObject var model: PanelModel
    @State private var moving: Double?

    var body: some View {
        Slider(value: Binding(get: { moving ?? value }, set: { new in
            moving = new
            model.change(id, new)
        }), in: range, step: step) { editing in
            if !editing { moving = nil }
        }
        .accessibilityLabel(Text(label))
    }
}

/// A button, or, where it has a menu, a button that opens it in a small bubble beside it.
struct MenuOrButton<Face: View>: View {
    let id: String
    let menu: [PanelMenuItem]?
    @ObservedObject var model: PanelModel
    @ViewBuilder let face: () -> Face
    @State private var open = false

    var body: some View {
        Button {
            if menu == nil { model.tap(id) } else { open = true }
        } label: { face() }
            .buttonStyle(.plain)
            .popover(isPresented: $open, arrowEdge: .bottom) {
                MenuList(items: menu ?? [], pick: { picked in
                    open = false
                    model.tap(picked)
                })
                .compactPopover()
            }
    }
}

struct MenuList: View {
    let items: [PanelMenuItem]
    let pick: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(items) { item in
                Button { pick(item.id) } label: {
                    HStack(spacing: 12) {
                        if let colour = item.colour {
                            Circle().fill(Color(hex: colour)).frame(width: 24, height: 24)
                        } else if let symbol = item.symbol {
                            Image(systemName: symbol).frame(width: 24)
                        }
                        Text(item.label).font(.body.weight(item.on == true ? .semibold : .regular))
                        Spacer(minLength: 16)
                        if item.on == true { Image(systemName: "checkmark").font(.body.weight(.semibold)).foregroundStyle(Color.accentColor) }
                    }
                    .opacity(item.dim == true ? 0.4 : 1)
                    .padding(.horizontal, 16)
                    .frame(minHeight: 48)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                if item.id != items.last?.id { Divider().padding(.leading, 16) }
            }
        }
        .frame(minWidth: 230)
        .padding(.vertical, 6)
    }
}

private extension View {
    /// A bubble beside the button, rather than a panel from the bottom, where the phone can.
    @ViewBuilder func compactPopover() -> some View {
        if #available(iOS 16.4, *) { self.presentationCompactAdaptation(.popover) } else { self }
    }
}
