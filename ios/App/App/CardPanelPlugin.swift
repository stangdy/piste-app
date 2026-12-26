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
        CAPPluginMethod(name: "present", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "dismiss", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ask", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "controls", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "banner", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "notices", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "place", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "credit", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "copy", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "picture", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "device", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "opening", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "opened", returnType: CAPPluginReturnPromise),
    ]

    /// The next turn, along the top, while on the way.
    private let bannerModel = BannerModel()
    private var bannerHost: UIHostingController<BannerView>?
    private var bannerHeight: NSLayoutConstraint?

    /// The buttons floating on the map: drawn here, placed from the top, or just above the panel as it moves.
    private let controlsModel = ControlsModel()
    /// Short messages over the map, along the top.
    private let noticesModel = NoticesModel()
    /// The sheet to open once the one going has gone.
    private var comingSheet: PanelCard?
    private var noticesHost: UIHostingController<NoticesView>?
    private let creditModel = CreditModel()
    private var creditHost: UIHostingController<CreditView>?
    private let placeModel = PlaceModel()
    private var placeHost: UIHostingController<PlaceView>?
    private var placeTop: NSLayoutConstraint?
    private var placeRight: NSLayoutConstraint?
    private var noticesTop: NSLayoutConstraint?
    private var noticesRight: NSLayoutConstraint?
    private var controlsHost: UIHostingController<ControlsView>?
    private var controlsTop: NSLayoutConstraint?
    private var controlsRight: NSLayoutConstraint?

    /// The sheet over the panel, for a menu, as Apple Maps' sheets over its own.
    private let sheetModel = PanelModel()
    private var sheetHost: UIHostingController<PanelView>?
    private var sheetWatching: AnyCancellable?
    private var sheetName = ""
    /// The pages gone through to reach the one the sheet shows, the last first back to.
    private var pages: [PanelCard] = []
    static let fitted = UISheetPresentationController.Detent.Identifier("fitted")

    private let model = PanelModel()
    private var host: PanelHost?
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
    /// Past its full height, for a card with a list below it.
    static let pulled = UISheetPresentationController.Detent.Identifier("pulled")
    /// The one panel, for the search in it (SearchSheetPlugin.swift).
    static weak var shared: CardPanelPlugin?
    /// Its list is showing below it: the panel is pulled up, or was opened that way.
    private(set) var searching = false

    override public func load() {
        CardPanelPlugin.shared = self
        model.tap = { [weak self] id in self?.notifyListeners("tap", data: ["id": id]) }
        model.change = { [weak self] id, value in self?.notifyListeners("change", data: ["id": id, "value": value]) }
        model.input = { [weak self] id, value in self?.notifyListeners("input", data: ["id": id, "value": value]) }
        sheetModel.tap = model.tap
        sheetModel.change = model.change
        sheetModel.input = model.input
        sheetModel.shrink = { [weak self] by in self?.fitSheet(less: by) }
        sheetWatching = sheetModel.$sizes.removeDuplicates().sink { [weak self] _ in
            DispatchQueue.main.async { self?.fitSheet() }
        }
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
            // Another run's card, too, though it has the same name.
            let fresh = (card.about ?? card.name) != self.lastName
            self.lastName = card.about ?? card.name
            // Something was chosen: the list goes with the card it was in.
            if card.pull == nil, self.searching {
                self.searching = false
                self.showList(false)
                SearchSheetPlugin.shared?.putAway()
            }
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

    @objc func notices(_ call: CAPPluginCall) {
        guard let data = try? JSONSerialization.data(withJSONObject: call.options ?? [:]),
              let state = try? JSONDecoder().decode(NoticesState.self, from: data)
        else { return call.reject("Not notices") }
        DispatchQueue.main.async {
            defer { call.resolve() }
            if self.noticesHost == nil { self.addNotices() }
            guard let host = self.noticesHost else { return }
            let items = state.hidden ? [] : state.items
            self.noticesTop?.constant = CGFloat(state.top)
            self.noticesRight?.constant = -CGFloat(state.right)
            // Only what is shown takes touches: the map under an empty strip stays in use.
            host.view.isUserInteractionEnabled = !items.isEmpty
            withAnimation(.spring(response: 0.42, dampingFraction: 0.82)) {
                self.noticesModel.items = items
                host.view.superview?.layoutIfNeeded()
            }
        }
    }

    @objc func place(_ call: CAPPluginCall) {
        guard let data = try? JSONSerialization.data(withJSONObject: call.options ?? [:]),
              let state = try? JSONDecoder().decode(PlaceState.self, from: data)
        else { return call.reject("Not a place") }
        DispatchQueue.main.async {
            defer { call.resolve() }
            if self.placeHost == nil {
                guard !state.hidden else { return }
                self.addPlace()
            }
            guard let host = self.placeHost else { return }
            let coming = !state.hidden && self.placeModel.state.hidden
            // Going, it keeps its words and its place while it fades.
            if !state.hidden {
                self.placeTop?.constant = CGFloat(state.top)
                self.placeRight?.constant = -CGFloat(state.right)
            }
            let change = { self.placeModel.state = state.hidden ? self.placeModel.state.gone : state }
            if coming { change() } else { withAnimation(.easeInOut(duration: 0.25)) { change() } }
            host.view.isUserInteractionEnabled = !state.hidden
            UIView.animate(withDuration: 0.25) { host.view.alpha = state.hidden ? 0 : 1 }
        }
    }

    @objc func credit(_ call: CAPPluginCall) {
        guard let data = try? JSONSerialization.data(withJSONObject: call.options ?? [:]),
              let state = try? JSONDecoder().decode(CreditState.self, from: data)
        else { return call.reject("Not a credit") }
        DispatchQueue.main.async {
            defer { call.resolve() }
            if self.creditHost == nil { self.addCredit() }
            if !state.hidden { self.creditModel.state = state } else { self.creditModel.state.hidden = true }
            UIView.animate(withDuration: 0.2) { self.placeCredit() }
        }
    }

    private func addCredit() {
        guard let parent = bridge?.viewController else { return }
        let host = UIHostingController(rootView: CreditView(model: creditModel))
        host.view.backgroundColor = .clear
        host.view.alpha = 0
        // Only to be read: the map under it stays in use.
        host.view.isUserInteractionEnabled = false
        host.sizingOptions = .intrinsicContentSize
        host.view.translatesAutoresizingMaskIntoConstraints = false
        parent.addChild(host)
        parent.view.addSubview(host.view)
        host.didMove(toParent: parent)
        NSLayoutConstraint.activate([
            host.view.leadingAnchor.constraint(equalTo: parent.view.safeAreaLayoutGuide.leadingAnchor, constant: 14),
            host.view.trailingAnchor.constraint(lessThanOrEqualTo: parent.view.trailingAnchor, constant: -14),
            // Just above the top of the screen, and slid down from there to the panel: sliding needs no new layout.
            host.view.bottomAnchor.constraint(equalTo: parent.view.topAnchor, constant: -8),
        ])
        creditHost = host
    }

    /// Just above the panel, wherever it is now. Gone once the panel is nearly at the top, with no map left to credit.
    private func placeCredit() {
        guard let view = creditHost?.view, lastTop > 0 else { return }
        view.transform = CGAffineTransform(translationX: 0, y: lastTop)
        view.alpha = creditModel.state.hidden ? 0 : max(0, min(1, (lastTop - 110) / 60))
    }

    private func addPlace() {
        guard let parent = bridge?.viewController else { return }
        let host = UIHostingController(rootView: PlaceView(model: placeModel, tap: { [weak self] id in self?.notifyListeners("tap", data: ["id": id]) }))
        host.view.backgroundColor = .clear
        host.view.alpha = 0
        host.sizingOptions = .intrinsicContentSize
        host.view.translatesAutoresizingMaskIntoConstraints = false
        parent.addChild(host)
        // Under the messages, which come down over it.
        if let notices = noticesHost?.view { parent.view.insertSubview(host.view, belowSubview: notices) } else { parent.view.addSubview(host.view) }
        host.didMove(toParent: parent)
        let top = host.view.topAnchor.constraint(equalTo: parent.view.topAnchor, constant: 60)
        // No wider than its words, so the map beside it stays in use.
        let right = host.view.trailingAnchor.constraint(lessThanOrEqualTo: parent.view.trailingAnchor, constant: -68)
        NSLayoutConstraint.activate([top, right, host.view.leadingAnchor.constraint(equalTo: parent.view.safeAreaLayoutGuide.leadingAnchor, constant: 12)])
        placeTop = top
        placeRight = right
        placeHost = host
    }

    private func addNotices() {
        guard let parent = bridge?.viewController else { return }
        let host = UIHostingController(rootView: NoticesView(
            model: noticesModel,
            tap: { [weak self] id in self?.notifyListeners("tap", data: ["id": id]) },
            change: { [weak self] id, value in self?.notifyListeners("change", data: ["id": id, "value": value]) }
        ))
        host.view.backgroundColor = .clear
        host.sizingOptions = .intrinsicContentSize
        host.view.translatesAutoresizingMaskIntoConstraints = false
        parent.addChild(host)
        parent.view.addSubview(host.view)
        host.didMove(toParent: parent)
        let top = host.view.topAnchor.constraint(equalTo: parent.view.topAnchor, constant: 60)
        let right = host.view.trailingAnchor.constraint(equalTo: parent.view.trailingAnchor, constant: -12)
        NSLayoutConstraint.activate([
            top,
            right,
            host.view.leadingAnchor.constraint(equalTo: parent.view.safeAreaLayoutGuide.leadingAnchor, constant: 12),
        ])
        noticesTop = top
        noticesRight = right
        noticesHost = host
    }

    /// The phone's own share sheet, over whatever is showing.
    @objc func share(_ call: CAPPluginCall) {
        guard let text = call.getString("url"), let url = URL(string: text) else { return call.reject("No link") }
        DispatchQueue.main.async {
            var top = self.bridge?.viewController
            while let next = top?.presentedViewController, !next.isBeingDismissed { top = next }
            guard let top else { return call.reject("Nothing to show it over") }
            // The link alone, so Messages shows it as a card; its name travels in the link.
            let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            // On an iPad it opens as a bubble, which needs a place to point at.
            sheet.popoverPresentationController?.sourceView = top.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.maxY - 80, width: 1, height: 1)
            sheet.completionWithItemsHandler = { _, completed, _, _ in call.resolve(["shared": completed]) }
            top.present(sheet, animated: true)
        }
    }

    /// The page has started: shows the opening if it isn't already (after the page reloads, say). MainViewController.swift.
    @objc func opening(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let parent = self.bridge?.viewController?.view, !OpeningView.showing {
                self.clear()
                OpeningView.show(over: parent)
            }
            call.resolve()
        }
    }

    /// The map, or the first-time set-up, is ready: the opening lifts away.
    @objc func opened(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            OpeningView.current?.liftAway()
            call.resolve()
        }
    }

    /// The exact model, as iPhone18,1, and version of iOS: the page only hears "iPhone", and an old version.
    @objc func device(_ call: CAPPluginCall) {
        var system = utsname()
        uname(&system)
        let machine = withUnsafeBytes(of: &system.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
        let model = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"].map { "\($0) simulator" } ?? machine
        DispatchQueue.main.async { call.resolve(["model": model, "system": UIDevice.current.systemVersion]) }
    }

    /// A picture of the map as it is, with the buttons over it but no sheet, small enough to send with a report.
    @objc func picture(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let view = self.bridge?.viewController?.view, view.bounds.width > 0 else { return call.reject("Nothing to show") }
            let size = CGSize(width: 500, height: 500 * view.bounds.height / view.bounds.width)
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            let image = UIGraphicsImageRenderer(size: size, format: format).image { _ in
                view.drawHierarchy(in: CGRect(origin: .zero, size: size), afterScreenUpdates: false)
            }
            guard let data = image.jpegData(compressionQuality: 0.6) else { return call.reject("No picture") }
            call.resolve(["picture": "data:image/jpeg;base64," + data.base64EncodedString()])
        }
    }

    @objc func copy(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIPasteboard.general.string = call.getString("text") ?? ""
            call.resolve()
        }
    }

    /// Everything the phone draws for the page goes: the page is starting again, and shows its own once its map is ready.
    /// The page can't always ask for it, as when the phone stops it to free memory and starts it afresh.
    func clear() {
        bridge?.viewController?.dismiss(animated: true)
        link?.invalidate()
        link = nil
        host = nil
        lastName = ""
        sheetHost = nil
        sheetName = ""
        comingSheet = nil
        searching = false
        SearchSheetPlugin.shared?.model.keyboard = false
        bannerModel.open = false
        noticesModel.items = []
        noticesHost?.view.isUserInteractionEnabled = false
        UIView.animate(withDuration: 0.2) {
            self.controlsHost?.view.alpha = 0
            self.bannerHost?.view.alpha = 0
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

    @objc func controls(_ call: CAPPluginCall) {
        guard let data = try? JSONSerialization.data(withJSONObject: call.options ?? [:]),
              let state = try? JSONDecoder().decode(ControlsState.self, from: data)
        else { return call.reject("Not controls") }
        DispatchQueue.main.async {
            defer { call.resolve() }
            let first = self.controlsHost == nil
            if first { self.addControls() }
            let moved = !first && (state.top != self.controlsModel.state.top || state.abovePanel != self.controlsModel.state.abovePanel)
            self.controlsModel.state = state
            // The view has a little room around the buttons, for the glass's edge.
            self.controlsRight?.constant = -CGFloat(state.right) + 4
            // Put in place before anything is animated, or they'd slide in from the corner they were made in.
            if first { self.placeControls(); self.controlsHost?.view.superview?.layoutIfNeeded() }
            if moved { UIView.animate(withDuration: 0.3) { self.placeControls(); self.controlsHost?.view.superview?.layoutIfNeeded() } }
            UIView.animate(withDuration: 0.2) { self.controlsHost?.view.alpha = state.hidden ? 0 : 1 }
        }
    }

    @objc func banner(_ call: CAPPluginCall) {
        guard let data = try? JSONSerialization.data(withJSONObject: call.options ?? [:]),
              let state = try? JSONDecoder().decode(BannerState.self, from: data)
        else { return call.reject("Not a banner") }
        DispatchQueue.main.async {
            defer { call.resolve() }
            if self.bannerHost == nil { self.addBanner() }
            guard let host = self.bannerHost else { return }
            let showing = !self.bannerModel.state.hidden
            withAnimation(.easeInOut(duration: 0.25)) { self.bannerModel.state = state }
            if state.hidden || state.steps.isEmpty { self.bannerModel.open = false }
            if state.hidden == showing {
                UIView.animate(withDuration: 0.3, delay: 0, usingSpringWithDamping: 0.85, initialSpringVelocity: 0) {
                    host.view.alpha = state.hidden ? 0 : 1
                    host.view.transform = state.hidden ? CGAffineTransform(translationX: 0, y: -30) : .identity
                }
            }
        }
    }

    /// As tall as what it shows, at the width it has.
    private func fitBanner(_ height: CGFloat) {
        guard let constraint = bannerHeight, abs(constraint.constant - height) >= 0.5 else { return }
        constraint.constant = height
    }

    private func addBanner() {
        guard let parent = bridge?.viewController else { return }
        bannerModel.fit = { [weak self] height in self?.fitBanner(height) }
        bannerModel.room = { [weak self] in
            guard let banner = self?.bannerHost?.view, let panel = self?.host?.view, panel.window != nil else { return .infinity }
            return panel.convert(CGPoint.zero, to: nil).y - banner.convert(CGPoint.zero, to: nil).y - 8
        }
        let host = UIHostingController(rootView: BannerView(model: bannerModel, tap: { [weak self] id in self?.notifyListeners("tap", data: ["id": id]) }))
        host.view.backgroundColor = .clear
        host.view.translatesAutoresizingMaskIntoConstraints = false
        host.view.alpha = 0
        parent.addChild(host)
        parent.view.addSubview(host.view)
        host.didMove(toParent: parent)
        let height = host.view.heightAnchor.constraint(equalToConstant: 100)
        NSLayoutConstraint.activate([
            host.view.topAnchor.constraint(equalTo: parent.view.safeAreaLayoutGuide.topAnchor, constant: 8),
            host.view.leadingAnchor.constraint(equalTo: parent.view.safeAreaLayoutGuide.leadingAnchor, constant: 12),
            host.view.trailingAnchor.constraint(equalTo: parent.view.safeAreaLayoutGuide.trailingAnchor, constant: -12),
            height,
        ])
        bannerHeight = height
        bannerHost = host
    }

    private func addControls() {
        guard let parent = bridge?.viewController else { return }
        // Unseen until they are in place and the page says to show them: they can be made while the opening is up.
        let host = UIHostingController(rootView: ControlsView(model: controlsModel, tap: { [weak self] id in self?.notifyListeners("tap", data: ["id": id]) }))
        host.view.backgroundColor = .clear
        host.view.alpha = 0
        host.sizingOptions = .intrinsicContentSize
        host.view.translatesAutoresizingMaskIntoConstraints = false
        parent.addChild(host)
        parent.view.addSubview(host.view)
        host.didMove(toParent: parent)
        let top = host.view.topAnchor.constraint(equalTo: parent.view.topAnchor)
        let right = host.view.trailingAnchor.constraint(equalTo: parent.view.trailingAnchor)
        NSLayoutConstraint.activate([top, right])
        controlsTop = top
        controlsRight = right
        controlsHost = host
    }

    /// From the top, or above the panel, wherever the panel is now.
    private func placeControls() {
        guard let view = controlsHost?.view else { return }
        let state = controlsModel.state
        if let above = state.abovePanel {
            let panelTop = lastTop > 0 ? lastTop : view.window?.bounds.height ?? UIScreen.main.bounds.height
            controlsTop?.constant = panelTop - CGFloat(above) - view.intrinsicContentSize.height + 4
        } else {
            controlsTop?.constant = CGFloat(state.top ?? 60) - 4
        }
    }

    @objc func present(_ call: CAPPluginCall) {
        guard let data = try? JSONSerialization.data(withJSONObject: call.options ?? [:]),
              let card = try? JSONDecoder().decode(PanelCard.self, from: data)
        else { return call.reject("Not a card") }
        DispatchQueue.main.async {
            defer { call.resolve() }
            // The same sheet, changed: drawn anew where it is.
            if let host = self.sheetHost, card.name == self.sheetName, host.presentingViewController != nil {
                withAnimation(.easeInOut(duration: 0.2)) { self.sheetModel.card = card }
                return
            }
            // Another one over one that's up, as the menu's Friends: the sheet changes into it where it is, as
            // Apple Maps does, rather than going and coming back, which would show the map's panel between.
            if let host = self.sheetHost, host.presentingViewController != nil, !host.isBeingDismissed, card.full != true, self.sheetModel.card.full != true {
                self.sheetName = card.name
                self.turnPage(to: card)
                withAnimation(.easeInOut(duration: 0.2)) {
                    self.sheetModel.card = card
                }
                host.sheetPresentationController?.animateChanges {
                    host.sheetPresentationController?.selectedDetentIdentifier = CardPanelPlugin.fitted
                }
                return
            }
            // Another one, with none up, or to or from the whole screen: the one up goes, and this one comes.
            self.sheetName = card.name
            // A change-over already under way opens with the latest; a second would flash up and away.
            if self.comingSheet != nil {
                self.comingSheet = card
                return
            }
            self.comingSheet = card
            let old = self.sheetHost
            self.sheetHost = nil
            let open = {
                guard let next = self.comingSheet else { return }
                self.comingSheet = nil
                self.sheetModel.sizes = PanelSizes()
                self.forgetPages()
                self.sheetModel.card = next
                self.presentSheet()
            }
            if let old, old.presentingViewController != nil {
                old.dismiss(animated: true, completion: open)
                self.growBack(with: old)
            } else { open() }
        }
    }

    /// A yes-or-no question, as the phone's own alert, over whatever is up.
    @objc func ask(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard var top = self.bridge?.viewController else { return call.resolve(["yes": false]) }
            while let above = top.presentedViewController, !above.isBeingDismissed { top = above }
            let alert = UIAlertController(title: call.getString("title"), message: call.getString("message"), preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: call.getString("no") ?? "Cancel", style: .cancel) { _ in call.resolve(["yes": false]) })
            let yes = UIAlertAction(title: call.getString("yes") ?? "OK", style: .default) { _ in call.resolve(["yes": true]) }
            alert.addAction(yes)
            alert.preferredAction = yes
            top.present(alert, animated: true)
        }
    }

    @objc func dismiss(_ call: CAPPluginCall) {
        let fade = call.getBool("fade") ?? false
        DispatchQueue.main.async {
            self.sheetName = ""
            self.comingSheet = nil
            self.pages = []
            // Fading: a picture of the screen as it is covers the change, then dissolves to show the panel's
            // new card where the sheet was, so nothing slides.
            if fade, let host = self.sheetHost, let window = host.view.window,
               let cover = window.snapshotView(afterScreenUpdates: false) {
                window.addSubview(cover)
                host.dismiss(animated: false)
                UIView.animate(withDuration: 0.3, delay: 0.08, options: .curveEaseInOut, animations: { cover.alpha = 0 }) { _ in
                    cover.removeFromSuperview()
                }
            } else {
                self.sheetHost?.dismiss(animated: true)
                self.growBack(with: self.sheetHost)
            }
            self.sheetHost = nil
            call.resolve()
        }
    }

    private func presentSheet() {
        guard var parent = bridge?.viewController else { return }
        while let above = parent.presentedViewController, !above.isBeingDismissed { parent = above }
        let host = UIHostingController(rootView: PanelView(model: sheetModel))
        host.overrideUserInterfaceStyle = .light
        // The first-time set-up: the whole screen, opaque, and not to be pulled away. Set before anything
        // asks for its presentation, which fixes the style.
        if sheetModel.card.full == true {
            host.view.backgroundColor = .systemBackground
            host.modalPresentationStyle = .fullScreen
            host.modalTransitionStyle = .crossDissolve
            sheetHost = host
            parent.present(host, animated: true)
            return
        }
        if #available(iOS 26, *) { host.view.backgroundColor = .clear } else { host.view.backgroundColor = .systemBackground }
        host.presentationController?.delegate = self
        if let sheet = host.sheetPresentationController {
            sheet.prefersGrabberVisible = true
            // On iOS 26 the system's own corners, which follow the screen's; before, a fixed curve.
            if #unavailable(iOS 26) { sheet.preferredCornerRadius = 22 }
            sheet.prefersScrollingExpandsWhenScrolledToEdge = true
            sheet.detents = [.large()]
        }
        let swipe = UIPanGestureRecognizer(target: self, action: #selector(swipedBack))
        swipe.delegate = self
        swipe.maximumNumberOfTouches = 1
        host.view.addGestureRecognizer(swipe)
        sheetHost = host
        fitSheet()
        parent.present(host, animated: true)
    }

    /// Another page in the same sheet: one with a way back goes on top of the last, and going back takes it off.
    private func turnPage(to card: PanelCard) {
        if pages.last?.name == card.name { pages.removeLast() } else if card.back != nil { pages.append(sheetModel.card) } else { pages = [] }
        sheetModel.swiped = 0
        sheetModel.under = card.back == nil ? nil : pages.last
    }

    private func forgetPages() {
        pages = []
        sheetModel.under = nil
        sheetModel.swiped = 0
    }

    /// Swiped to the right: the page goes with the finger, and off to the page before if they meant it.
    @objc private func swipedBack(_ swipe: UIPanGestureRecognizer) {
        guard let view = swipe.view, let before = sheetModel.under, let back = sheetModel.card.back else { return }
        let width = view.bounds.width
        switch swipe.state {
        case .began, .changed:
            sheetModel.swiped = max(0, min(width, swipe.translation(in: view).x))
        case .ended, .cancelled, .failed:
            let speed = swipe.velocity(in: view).x
            let going = swipe.state == .ended && sheetModel.swiped + speed * 0.2 > width / 2
            // As fast as the finger left it, within reason.
            let left = going ? width - sheetModel.swiped : sheetModel.swiped
            let time = min(0.3, max(0.12, Double(left / max(abs(speed), 600))))
            withAnimation(.easeOut(duration: time)) { sheetModel.swiped = going ? width : 0 }
            guard going else { return }
            let from = sheetModel.card.name
            DispatchQueue.main.asyncAfter(deadline: .now() + time) {
                // Closed, or changed, meanwhile.
                guard self.sheetName == from, self.sheetModel.card.name == from else { return }
                // It is there already, so it takes over without a fade; the page then catches up.
                self.sheetName = before.name
                var still = Transaction(animation: nil)
                still.disablesAnimations = true
                withTransaction(still) {
                    self.turnPage(to: before)
                    self.sheetModel.card = before
                }
                // Drawn before the sheet changes height, which would carry it along.
                UIView.performWithoutAnimation { view.setNeedsLayout(); view.layoutIfNeeded() }
                self.notifyListeners("tap", data: ["id": back])
            }
        default: break
        }
    }

    /// As tall as what it shows, up to the full screen; pulled up, it goes full.
    private func fitSheet(less: CGFloat = 0) {
        guard sheetModel.card.full != true, let sheet = sheetHost?.sheetPresentationController else { return }
        let full = sheetModel.sizes.full - less
        let gap = sheetHost?.view.window?.safeAreaInsets.bottom ?? bridge?.viewController?.view.window?.safeAreaInsets.bottom ?? 0
        sheet.animateChanges {
            sheet.detents = [.custom(identifier: CardPanelPlugin.fitted) { context in min(max(MIN_SHEET, full - gap + FOOT), context.maximumDetentValue) }, .large()]
            if sheet.selectedDetentIdentifier == nil { sheet.selectedDetentIdentifier = CardPanelPlugin.fitted }
            sheet.invalidateDetents()
        }
    }

    /// The panel, pulled all the way up, is drawn back a little while a sheet is over it. The phone would leave it
    /// there until the sheet had gone, then jump it forward; it comes forward as the sheet goes down, and back if it returns.
    private func growBack(with sheet: UIViewController?) {
        guard behind?.running != true, let sheet, let panel = host?.view else { return }
        behind = CardBehind(panel, under: sheet)
    }
    private var behind: CardBehind?

    /// Pulled down by a finger, it is about to go.
    public func presentationControllerWillDismiss(_ presentationController: UIPresentationController) {
        guard presentationController.presentedViewController === sheetHost else { return }
        growBack(with: sheetHost)
    }

    /// Swiped away: the page closes its dialog.
    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        guard presentationController.presentedViewController === sheetHost else { return }
        sheetHost = nil
        sheetName = ""
        notifyListeners("dismissed", data: [:])
    }

    private func present() {
        guard let parent = bridge?.viewController else { return }
        // Wait until the app is on screen, as it may not be at first.
        guard parent.view.window != nil, parent.presentedViewController == nil else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { if self.host == nil { self.present() } }
            return
        }
        let host = PanelHost(PanelView(model: model, search: SearchSheetPlugin.shared?.model), model: model)
        host.overrideUserInterfaceStyle = .light
        // From iOS 26 the sheet itself is Liquid Glass, see-through over the map as in Apple Maps; a colour here would cover it.
        if #available(iOS 26, *) { host.view.backgroundColor = .clear } else { host.view.backgroundColor = .systemBackground }
        host.isModalInPresentation = true
        if let sheet = host.sheetPresentationController {
            sheet.delegate = self
            sheet.prefersGrabberVisible = true
            if #unavailable(iOS 26) { sheet.preferredCornerRadius = 16 }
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
        // The phone adds the home bar's gap below a sheet's own height; the card's measure already runs to its foot.
        let gap = host?.view.window?.safeAreaInsets.bottom ?? bridge?.viewController?.view.window?.safeAreaInsets.bottom ?? 0
        let full = UISheetPresentationController.Detent.custom(identifier: CardPanelPlugin.full) { context in
            min(max(min(sizes.full, SHORTEST), sizes.full - gap + FOOT), context.maximumDetentValue)
        }
        var detents = [full]
        // Pulled up past its height, as Apple Maps' card: the search opens in its place.
        let pulls = model.card.pull != nil
        if pulls { detents.append(.custom(identifier: CardPanelPlugin.pulled) { context in context.maximumDetentValue }) }
        // A long card opens half way, as Apple Maps' do, leaving the map in view; pulled up, it shows the rest.
        let screen = host?.view.window?.bounds.height ?? UIScreen.main.bounds.height
        if sizes.full > screen * 0.55 {
            detents.insert(.custom(identifier: CardPanelPlugin.half) { context in min(screen * 0.45, context.maximumDetentValue) }, at: 0)
        }
        if sizes.compact > 0, sizes.compact < sizes.full - 24 {
            // Below its shortest the phone draws the card as a narrow pill and adds nothing for the home bar, so it asks
            // for all it needs; or the search bar sits on the pill's foot.
            let wide = sizes.compact - gap + FOOT
            detents.insert(.custom(identifier: CardPanelPlugin.compact) { _ in wide >= SHORTEST ? wide : min(sizes.compact, SHORTEST - 1) }, at: 0)
        }
        // Asked for a size it doesn't have: the nearest bigger one.
        var selecting = selecting
        if selecting == CardPanelPlugin.half, !detents.contains(where: { $0.identifier == CardPanelPlugin.half }) { selecting = CardPanelPlugin.full }
        sheet.animateChanges {
            sheet.detents = detents
            // The map behind stays in use at every size.
            sheet.largestUndimmedDetentIdentifier = pulls ? CardPanelPlugin.pulled : CardPanelPlugin.full
            if let selecting { sheet.selectedDetentIdentifier = selecting }
            else if !detents.contains(where: { $0.identifier == sheet.selectedDetentIdentifier }) { sheet.selectedDetentIdentifier = CardPanelPlugin.full }
            sheet.invalidateDetents()
        }
    }

    /// Pulled down to just its top, a card that can be closed closes, as Apple's do.
    public func sheetPresentationControllerDidChangeSelectedDetentIdentifier(_ sheet: UISheetPresentationController) {
        if sheet.selectedDetentIdentifier == CardPanelPlugin.pulled, let pull = model.card.pull {
            // By a finger, so without the keyboard. The page sends what the list shows now.
            if !searching {
                searching = true
                showList(true)
                SearchSheetPlugin.shared?.pulledOpen()
                notifyListeners("tap", data: ["id": pull])
            }
            return
        }
        if searching {
            searching = false
            showList(false)
            SearchSheetPlugin.shared?.putAway()
        }
        guard sheet.selectedDetentIdentifier == CardPanelPlugin.compact, let close = model.card.close else { return }
        notifyListeners("tap", data: ["id": close])
    }

    /// The list shows all the way up and all the way back down, rather than coming once the card is there.
    private func showList(_ on: Bool) {
        guard let list = SearchSheetPlugin.shared?.model else { return }
        if on { list.open = true } else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { if !self.searching { list.open = false } }
        }
    }

    /// The bar was tapped, or typed in: as pressing it on the page.
    func searchTapped() {
        guard let pull = model.card.pull else { return }
        notifyListeners("tap", data: ["id": pull])
    }

    /// The card with the search in it grows to show its list, or goes back to its own height. False if another card is up.
    @discardableResult
    func search(_ open: Bool) -> Bool {
        guard model.card.pull != nil, let sheet = host?.sheetPresentationController else { return false }
        let to = open ? CardPanelPlugin.pulled : CardPanelPlugin.full
        showList(open)
        // In its place before anything moves.
        if open { UIView.performWithoutAnimation { host?.view.layoutIfNeeded() } }
        if sheet.selectedDetentIdentifier != to { sheet.animateChanges { sheet.selectedDetentIdentifier = to } }
        searching = open
        return true
    }

    /// Where the panel's top is, as it moves, so the page can keep things above it.
    @objc private func report() {
        guard let view = host?.view, view.window != nil else { return }
        // Where it is on screen now, part-way through any slide.
        let top = (view.layer.presentation() ?? view.layer).convert(CGPoint.zero, to: nil).y
        let now = CACurrentMediaTime()
        defer {
            lastTop = top
            lastTime = now
            // Buttons kept above the panel move with it, in the same frame.
            if controlsModel.state.abovePanel != nil { placeControls() }
            placeCredit()
        }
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

/// Keeps the pulled-up card's size in step with the sheet over it, wherever a finger or the phone takes that.
final class CardBehind: NSObject {
    private let card: CALayer
    private let sheet: UIView
    /// Drawn back, as the phone has it under a sheet.
    private let small: CATransform3D
    /// The top of the sheet when it is fully up.
    private let rest: CGFloat
    private var link: CADisplayLink?
    var running: Bool { link != nil }

    /// Nothing, if the card isn't drawn back.
    init?(_ panel: UIView, under controller: UIViewController) {
        var next: UIView? = panel
        while let view = next, view.transform.isIdentity { next = view.superview }
        guard let card = next?.layer, let sheet = controller.view, let place = controller.presentationController else { return nil }
        self.card = card
        self.sheet = sheet
        small = card.transform
        rest = place.frameOfPresentedViewInContainerView.minY
        super.init()
        let link = CADisplayLink(target: self, selector: #selector(step))
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
        link.add(to: .main, forMode: .common)
        self.link = link
        // Left on until the phone has set the size itself, a frame or two after.
        controller.transitionCoordinator?.animate(alongsideTransition: nil) { context in
            DispatchQueue.main.asyncAfter(deadline: .now() + (context.isCancelled ? 0 : 0.1)) { [weak self] in self?.stop() }
        }
    }

    /// How far down the sheet has gone, as drawn at this moment: 0 fully up, 1 out of sight.
    private var gone: CGFloat {
        guard let window = sheet.window, let drawn = sheet.layer.presentation(), let screen = window.layer.presentation() else { return 1 }
        let top = drawn.convert(CGPoint.zero, to: screen).y
        return min(1, max(0, (top - rest) / max(1, window.bounds.height - rest)))
    }

    @objc private func step() {
        let part = gone
        func between(_ from: CGFloat, _ to: CGFloat) -> CGFloat { from + (to - from) * part }
        var now = CATransform3DIdentity
        now.m11 = between(small.m11, 1)
        now.m22 = between(small.m22, 1)
        now.m41 = between(small.m41, 0)
        now.m42 = between(small.m42, 0)
        // Drawn over whatever the phone sets meanwhile, which is the shrunken size again.
        let held = CABasicAnimation(keyPath: "transform")
        held.fromValue = now
        held.toValue = now
        held.duration = 3600
        card.add(held, forKey: "behind")
    }

    private func stop() {
        link?.invalidate()
        link = nil
        // The last point or so, where the sheet has come to rest a little lower than it was.
        let settle = CABasicAnimation(keyPath: "transform")
        settle.fromValue = (card.presentation() ?? card).transform
        settle.duration = 0.2
        settle.timingFunction = CAMediaTimingFunction(name: .easeOut)
        card.add(settle, forKey: "behind")
    }
}

struct PanelAction: Decodable, Hashable {
    let id: String
    let label: String
    let symbol: String?
    let colour: String?
    let badge: String?
    let badgeText: String?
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
    let face: String?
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

struct PanelRow: Decodable, Hashable, Identifiable {
    let id: String
    let label: String
    let detail: String?
    let symbol: String?
    let colour: String?
    let letter: String?
    let image: String?
    let on: Bool?
    let danger: Bool?
    let button: String?
    let done: Bool?
    let tag: String?
    let tagTone: String?
    let share: PanelAction?
    let remove: PanelAction?
}

struct PanelOption: Decodable, Hashable, Identifiable {
    let id: String
    let label: String
    let on: Bool
}

/// A colour along a slider's track, from 0 at the start to 1 at the end.
struct PanelStop: Decodable, Hashable {
    let at: Double
    let colour: String
}

struct PanelFigure: Decodable, Hashable {
    let value: String
    let label: String
}

/// Something to read: what it is, and what it says.
struct PanelFact: Decodable, Hashable {
    let label: String
    let text: String
    let symbol: String?
    let colour: String?
}

enum PanelBlock: Decodable, Hashable {
    case title(text: String, detail: String?, close: String?, back: String?, mark: PanelPiece?)
    case text(text: String, tone: String, pieces: [PanelPiece]?)
    case search(go: PanelAction, menu: PanelAction?)
    case shortcuts([PanelShortcut])
    case buttons([PanelButton])
    case figures([PanelFigure])
    case list([String], pieces: [[PanelPiece]?]?, details: [String?]?)
    case toggle(id: String, label: String, on: Bool)
    case slider(id: String, label: String, min: Double, max: Double, step: Double, value: Double, track: [PanelStop]?)
    case chart(PanelChart)
    case section(String)
    case facts([PanelFact])
    case rows([PanelRow], tiles: Bool)
    case ends([PanelRow], labels: [String], swap: PanelAction)
    case field(id: String, label: String, value: String, code: Bool, long: Bool, go: PanelButton?)
    case choice(label: String, options: [PanelOption], note: String?)
    case unknown

    private enum Keys: String, CodingKey { case type, text, detail, close, back, mark, tone, go, menu, items, id, label, on, min, max, step, value, pieces, tiles, code, long, options, note, details, track, labels, swap }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        switch try c.decode(String.self, forKey: .type) {
        case "title": self = .title(text: try c.decode(String.self, forKey: .text), detail: try c.decodeIfPresent(String.self, forKey: .detail), close: try c.decodeIfPresent(String.self, forKey: .close), back: try c.decodeIfPresent(String.self, forKey: .back), mark: try c.decodeIfPresent(PanelPiece.self, forKey: .mark))
        case "text": self = .text(text: try c.decode(String.self, forKey: .text), tone: try c.decode(String.self, forKey: .tone), pieces: try c.decodeIfPresent([PanelPiece].self, forKey: .pieces))
        case "search": self = .search(go: try c.decode(PanelAction.self, forKey: .go), menu: try c.decodeIfPresent(PanelAction.self, forKey: .menu))
        case "shortcuts": self = .shortcuts(try c.decode([PanelShortcut].self, forKey: .items))
        case "buttons": self = .buttons(try c.decode([PanelButton].self, forKey: .items))
        case "figures": self = .figures(try c.decode([PanelFigure].self, forKey: .items))
        case "list": self = .list(try c.decode([String].self, forKey: .items), pieces: try c.decodeIfPresent([[PanelPiece]?].self, forKey: .pieces), details: try c.decodeIfPresent([String?].self, forKey: .details))
        case "toggle": self = .toggle(id: try c.decode(String.self, forKey: .id), label: try c.decode(String.self, forKey: .label), on: try c.decode(Bool.self, forKey: .on))
        case "slider":
            self = .slider(id: try c.decode(String.self, forKey: .id), label: try c.decode(String.self, forKey: .label), min: try c.decode(Double.self, forKey: .min), max: try c.decode(Double.self, forKey: .max), step: try c.decode(Double.self, forKey: .step), value: try c.decode(Double.self, forKey: .value), track: try c.decodeIfPresent([PanelStop].self, forKey: .track))
        case "chart": self = .chart(try PanelChart(from: decoder))
        case "section": self = .section(try c.decode(String.self, forKey: .text))
        case "facts": self = .facts(try c.decode([PanelFact].self, forKey: .items))
        case "rows": self = .rows(try c.decode([PanelRow].self, forKey: .items), tiles: try c.decodeIfPresent(Bool.self, forKey: .tiles) ?? false)
        case "ends": self = .ends(try c.decode([PanelRow].self, forKey: .items), labels: try c.decode([String].self, forKey: .labels), swap: try c.decode(PanelAction.self, forKey: .swap))
        case "field":
            self = .field(id: try c.decode(String.self, forKey: .id), label: try c.decode(String.self, forKey: .label), value: try c.decode(String.self, forKey: .value), code: try c.decodeIfPresent(Bool.self, forKey: .code) ?? false, long: try c.decodeIfPresent(Bool.self, forKey: .long) ?? false, go: try c.decodeIfPresent(PanelButton.self, forKey: .go))
        case "choice":
            self = .choice(label: try c.decode(String.self, forKey: .label), options: try c.decode([PanelOption].self, forKey: .options), note: try c.decodeIfPresent(String.self, forKey: .note))
        default: self = .unknown
        }
    }

    var isSearch: Bool {
        if case .search = self { return true }
        return false
    }

    var isButtons: Bool {
        if case .buttons = self { return true }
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
    var full: Bool?
    var pull: String?
    /// What it is about, such as one run: a change of it is a new card.
    var about: String?
    /// The button to the page before, if there is one.
    var back: String? { blocks.lazy.compactMap { if case let .title(_, _, _, back, _) = $0 { return back } else { return nil } }.first }
    /// Whether any of its lines slide aside, to share or remove.
    var slides: Bool {
        blocks.contains { if case let .rows(items, _) = $0 { return items.contains { $0.share != nil || $0.remove != nil } } else { return false } }
    }
}

struct PanelSizes: Equatable {
    var compact: CGFloat = 0
    var full: CGFloat = 200
}

final class PanelModel: ObservableObject {
    @Published var card = PanelCard()
    @Published var sizes = PanelSizes()
    /// How much of the card shows, as it is pulled.
    @Published var height: CGFloat = 0
    var tap: (String) -> Void = { _ in }
    var change: (String, Double) -> Void = { _, _ in }
    var input: (String, String) -> Void = { _, _ in }
    /// The page before this one, if a swipe can go back to it, and how far this one has been swiped away from it.
    @Published var under: PanelCard?
    @Published var swiped: CGFloat = 0
    /// The card is about to be this much shorter: its sheet shrinks now, rather than once that has been measured.
    var shrink: (CGFloat) -> Void = { _ in }
}

// MARK: How every card is drawn

private struct BottomsKey: PreferenceKey {
    static var defaultValue: [Int: CGFloat] = [:]
    static func reduce(value: inout [Int: CGFloat], nextValue: () -> [Int: CGFloat]) { value.merge(nextValue()) { $1 } }
}

/// The least a sheet is tall, only so it never shrinks to nothing while it is measured: a short card is as tall
/// as what it shows, never padded out with empty space at the bottom.
/// Any shorter, though, and the phone draws the sheet as a narrow pill with its words cut off.
private let MIN_SHEET: CGFloat = 130

/// Holds the panel's card, as a window onto it. The card with the search bar is laid out once, as tall as it ever
/// gets: pulled up, more of it is uncovered, and nothing in it moves or is drawn anew. Any other card is as tall as the
/// sheet, so that it can scroll.
final class PanelHost: UIViewController {
    private let hosting: UIHostingController<PanelView>
    private let model: PanelModel
    private var watching: AnyCancellable?

    init(_ view: PanelView, model: PanelModel) {
        hosting = UIHostingController(rootView: view)
        self.model = model
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("not from a storyboard") }

    override func viewDidLoad() {
        super.viewDidLoad()
        hosting.view.backgroundColor = .clear
        addChild(hosting)
        view.addSubview(hosting.view)
        hosting.didMove(toParent: self)
        watching = model.$card.map { $0.pull != nil }.removeDuplicates().receive(on: DispatchQueue.main).sink { [weak self] _ in self?.place() }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        place()
    }

    private func place() {
        let home = model.card.pull != nil
        // It hangs past the foot of the screen, which isn't room it has lost. It makes room for the keyboard itself.
        // Another, showing all it has, needs no room kept for the home bar either, or it would scroll by that much.
        let whole = model.card.full != true && view.bounds.height >= model.sizes.full
        if #available(iOS 16.4, *) { hosting.safeAreaRegions = home ? [] : whole ? .keyboard : .all }
        var frame = view.bounds
        if home, let window = view.window { frame.size.height = max(frame.height, window.bounds.height - window.safeAreaInsets.top) }
        if hosting.view.frame != frame {
            // At once, even while the sheet is on its way: only the window onto it moves.
            UIView.performWithoutAnimation {
                hosting.view.frame = frame
                hosting.view.layoutIfNeeded()
            }
        }
        // As its contents are measured: at rest, the card with the search bar is just as high as they are.
        let height = view.bounds.height - FOOT
        if abs(model.height - height) >= 1 { DispatchQueue.main.async { self.model.height = height } }
    }
}

/// Space above the first block, for the grabber, and below the last.
private let TOP: CGFloat = 22
private let BOTTOM: CGFloat = 12
/// A card floats this far off the screen's foot.
private let FOOT: CGFloat = 8
/// Any shorter than this, and the phone draws the card narrower too, and cuts off its foot.
private let SHORTEST: CGFloat = 110

struct PanelView: View {
    @ObservedObject var model: PanelModel
    /// What the card with the search bar lists below itself.
    var search: SheetModel? = nil

    var body: some View {
        if model.card.full == true { FullScreenView(model: model) } else { panel }
    }

    /// The card whose long list has had a line removed: it stays one list however short it gets, as changing over
    /// part-way would show the removed line again for a moment.
    @State private var stays = ""
    /// Lines that slide, and too many for the screen. Counted, as the last card's size is still the measure while one changes.
    private var long: Bool {
        guard model.card.slides else { return false }
        if stays == model.card.name { return true }
        let height = model.card.blocks.reduce(CGFloat(60)) { sum, block in
            if case let .rows(items, _) = block { return sum + 14 + CGFloat(items.count) * (model.card.big ? 64 : 56) }
            return sum + 40
        }
        return height >= UIScreen.main.bounds.height - 100
    }

    private var panel: some View {
        ZStack {
            if let search, model.card.pull != nil {
                HomeCard(model: model, search: search).transition(.opacity)
            } else {
                // Kept, out of sight, behind a long list: it is what measures the card.
                if let under = model.under, model.swiped > 0 { PageBefore(card: under, swiped: model.swiped, model: model) }
                scrolling.opacity(long ? 0 : 1).allowsHitTesting(!long).accessibilityHidden(long).transition(.opacity)
                if long { LongList(model: model) { stays = model.card.name }.offset(x: model.swiped).id(model.card.name) }
            }
        }
        .onChange(of: model.card.name) { _ in stays = "" }
        .dynamicTypeSize(model.card.big ? .xxLarge : .large)
        .controlSize(.large)
    }

    private var scrolling: some View {
        // One card over the other while they change, rather than one under the other, which would slide. Each scrolls
        // by itself: a page opened from the foot of a long one starts at its own top.
        ZStack(alignment: .topLeading) {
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
            // Lines that slide start late and in jumps when the card could scroll too.
            .scrollDisabled(model.card.slides)
            // Inside what a new card replaces: the next one starts in its place, not from where this one was swiped to.
            .offset(x: model.swiped)
            // Another card fades in over the last, rather than its pieces sliding from where the last one's were. Another
            // run's is another card, though it has the same name: it too starts at its top.
            .id(model.card.about ?? model.card.name)
            .transition(.opacity)
        }
        .onPreferenceChange(BottomsKey.self) { bottoms in
            // On its way out, for the card with the search bar, which measures itself: this would be the last word.
            guard search == nil || model.card.pull == nil else { return }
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

/// The page before, uncovered from the left as the one over it is swiped away, and drifting into place, as when
/// going back anywhere on the phone. Only what is uncovered shows, as both are see-through.
private struct PageBefore: View {
    let card: PanelCard
    let swiped: CGFloat
    @ObservedObject var model: PanelModel

    var body: some View {
        GeometryReader { geometry in
            VStack(alignment: .leading, spacing: 14) {
                ForEach(Array(card.blocks.enumerated()), id: \.offset) { _, block in BlockView(block: block, model: model) }
            }
            .padding(.horizontal, 16)
            .padding(.top, TOP)
            .frame(width: geometry.size.width, alignment: .topLeading)
            .offset(x: -0.3 * max(0, geometry.size.width - swiped))
            .frame(width: geometry.size.width, height: geometry.size.height, alignment: .topLeading)
            .mask(alignment: .leading) { Rectangle().frame(width: min(swiped, geometry.size.width)) }
        }
        .ignoresSafeArea(edges: .bottom)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

private struct AboveKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// The card the app rests on: where they are, the search bar and the shortcuts, with everywhere they can go listed
/// below. The list is always there, past the foot of the card, so pulling the card up, or tapping the bar, only
/// shows more of the same card. The list does its own scrolling, as Mail's; what is above it stays.
private struct HomeCard: View {
    @ObservedObject var model: PanelModel
    @ObservedObject var search: SheetModel
    @FocusState private var typing: Bool

    /// Its height, as last measured at rest.
    @State private var mine: PanelSizes?
    /// It has come down to its own height since it took another card's place. Until then the sheet is taller than it
    /// because the last card was, not because anyone is pulling it up, so the list stays out of sight.
    @State private var settled = false
    /// How tall the keyboard is, for the last of the list to be scrolled clear of it.
    @State private var keyboard: CGFloat = 0
    /// How much of the card stays above the list.
    @State private var above: CGFloat = 0
    /// Looking something up: only the bar stays above what is found.
    private var looking: Bool { typing || !search.typed.isEmpty }

    var body: some View {
        GeometryReader { outer in
            // How much of the list has come into view, 0 to 1 over the first bit of the way.
            // Against its own height, never the card's that is taking its place.
            let rest = (mine ?? model.sizes).full
            let shown = search.open ? 1 : settled ? min(1, max(0, (model.height - rest) / 60)) : 0
            VStack(spacing: 0) {
                VStack(alignment: .leading, spacing: 14) {
                    ForEach(Array(model.card.blocks.enumerated()), id: \.offset) { index, block in
                        if case let .search(go, menu) = block {
                            SearchBar(go: go, menu: menu, looking: looking, model: model, search: search, typing: $typing)
                                .background(measure(index))
                        } else if !looking {
                            BlockView(block: block, model: model).background(measure(index))
                                // Gone before the bar slides over where it was; back once the bar has left.
                                .transition(.asymmetric(insertion: .opacity.animation(.easeIn(duration: 0.15).delay(0.12)), removal: .opacity.animation(.easeOut(duration: 0.08))))
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, TOP)
                .padding(.bottom, BOTTOM)
                .frame(maxWidth: .infinity, alignment: .leading)
                .coordinateSpace(name: "card")
                .background(GeometryReader { geometry in Color.clear.preference(key: AboveKey.self, value: geometry.size.height) })
                // Always in its place. At rest its first line would peek in under the shortcuts, so it can't be seen; but
                // never quite nothing, or the phone leaves it out, and brings it in from the top once it is wanted.
                SearchList(model: search, foot: typing ? keyboard : 34)
                    .frame(height: max(80, outer.size.height - above))
                    .opacity(max(0.004, shown))
                    .allowsHitTesting(shown == 1).accessibilityHidden(shown < 1)
            }
            .animation(.easeInOut(duration: 0.2), value: looking)
            .onPreferenceChange(AboveKey.self) { above = $0 }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillChangeFrameNotification)) { note in
                if let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect { keyboard = max(0, UIScreen.main.bounds.height - frame.minY) }
            }
            .onPreferenceChange(BottomsKey.self) { bottoms in
                // Grown, or looking something up, it isn't at its own height, which stays as it was.
                let blocks = model.card.blocks
                guard model.card.pull != nil, !looking, bottoms.count == blocks.count else { return }
                let bar = blocks.firstIndex(where: \.isSearch).flatMap { bottoms[$0] } ?? 0
                let last = bottoms.values.max() ?? 0
                let sizes = PanelSizes(compact: bar > 0 ? bar + BOTTOM : 0, full: last + BOTTOM)
                mine = sizes
                if sizes != model.sizes { model.sizes = sizes }
            }
            .onChange(of: model.height) { height in if !settled, let mine, height <= mine.full + 4 { settled = true } }
            .onChange(of: mine) { mine in if !settled, let mine, model.height <= mine.full + 4 { settled = true } }
            // Its height is its own to say, whatever another card measured on the way.
            .onChange(of: model.sizes) { sizes in if model.card.pull != nil, let mine, sizes != mine { model.sizes = mine } }
        }
        // As tall as the sheet, whatever is in it: the list takes what the rest leaves.
        .onChange(of: search.keyboard) { on in typing = on }
        .onChange(of: typing) { on in
            if search.keyboard != on { search.keyboard = on }
            if on { search.began() }
        }
    }

    private func measure(_ index: Int) -> some View {
        GeometryReader { geometry in Color.clear.preference(key: BottomsKey.self, value: [index: geometry.frame(in: .named("card")).maxY]) }
    }
}

/// "Where to?", typed into where it is, with the menu beside it, or a cross to put the list away.
private struct SearchBar: View {
    let go: PanelAction
    let menu: PanelAction?
    /// Typing, or something typed: only then does a cross take the menu's place. Pulled up, the menu stays.
    let looking: Bool
    @ObservedObject var model: PanelModel
    @ObservedObject var search: SheetModel
    @FocusState.Binding var typing: Bool

    var body: some View {
        let height: CGFloat = model.card.big ? 60 : 46
        HStack(spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField(typing && !search.content.placeholder.isEmpty ? search.content.placeholder : go.label, text: $search.typed)
                    .focused($typing)
                    .submitLabel(.search)
                    .autocorrectionDisabled()
                if !search.typed.isEmpty {
                    Button { search.typed = "" } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                        .buttonStyle(.plain)
                }
            }
            .font(.body.weight(.medium))
            .padding(.horizontal, 12)
            .frame(height: height)
            .background(Color(.tertiarySystemFill), in: Capsule())
            .contentShape(Capsule())
            .onTapGesture { typing = true }
            // Both in the same place always, one fading into the other, so neither is left behind when the bar moves.
            ZStack {
                circle("xmark", height) { search.cancel() }
                    .accessibilityLabel(Text(search.content.cancel))
                    .opacity(looking ? 1 : 0).allowsHitTesting(looking).accessibilityHidden(!looking)
                if let menu {
                    circle(menu.symbol ?? "ellipsis", height) { model.tap(menu.id) }
                        .accessibilityLabel(Text(menu.label)).accessibilityValue(Text(menu.badgeText ?? ""))
                        // A reminder in the menu, as maps not yet saved.
                        .overlay(alignment: .topTrailing) {
                            if let badge = menu.badge {
                                Reminder(colour: badge, text: menu.badgeText).accessibilityHidden(true)
                            }
                        }
                        .opacity(looking ? 0 : 1).allowsHitTesting(!looking).accessibilityHidden(looking)
                }
            }
        }
    }

    private func circle(_ symbol: String, _ size: CGFloat, _ tap: @escaping () -> Void) -> some View {
        Button(action: tap) {
            Image(systemName: symbol).font(.body.weight(.semibold)).frame(width: size, height: size).background(Color(.tertiarySystemFill), in: Circle())
        }
        .buttonStyle(.plain)
    }
}

/// A screen of its own, as the phone's own set-up: a small button back at the top, a big title, and the
/// button onwards kept at the bottom.
struct FullScreenView: View {
    @ObservedObject var model: PanelModel

    var body: some View {
        let blocks = model.card.blocks
        let titled = blocks.firstIndex(where: \.isTop) ?? 0
        let before = Array(blocks[..<titled])
        let last = blocks.last.flatMap { $0.isButtons ? $0 : nil }
        let middle = Array(blocks[titled..<(blocks.count - (last == nil ? 0 : 1))])
        VStack(spacing: 0) {
            HStack {
                ForEach(Array(before.enumerated()), id: \.offset) { _, block in BlockView(block: block, model: model).fixedSize() }
                Spacer()
            }
            .frame(minHeight: 44)
            .padding(.horizontal, 12)
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    ForEach(Array(middle.enumerated()), id: \.offset) { index, block in
                        if index == 0, case let .title(text, _, _, _, mark) = block {
                            ((mark.map { marked([$0]) } ?? Text("")) + Text(text)).font(.largeTitle.bold()).fixedSize(horizontal: false, vertical: true).padding(.top, 8)
                        } else {
                            BlockView(block: block, model: model)
                        }
                    }
                }
                .padding(.horizontal, 24)
                .padding(.bottom, 24)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollDisabledWhenFits()
            if let last {
                BlockView(block: last, model: model)
                    .padding(.horizontal, 24)
                    .padding(.top, 8)
                    .padding(.bottom, 12)
            }
        }
        .dynamicTypeSize(model.card.big ? .xxLarge : .large)
        .controlSize(.large)
    }
}

private extension View {
    @ViewBuilder func scrollDisabledWhenFits() -> some View {
        if #available(iOS 16.4, *) { self.scrollBounceBehavior(.basedOnSize) } else { self }
    }
}

/// On the corner of the menu button, for something in the menu that wants looking at: a dot, or how many are new.
struct Reminder: View {
    let colour: String
    let text: String?
    var body: some View {
        Group {
            if let text {
                Text(text).font(.caption.weight(.bold)).foregroundStyle(.white).padding(.horizontal, 5)
                    .frame(minWidth: 20, minHeight: 20)
                    .background(Color(hex: colour), in: Capsule())
                    .overlay(Capsule().strokeBorder(.white, lineWidth: 1.5))
                    .offset(x: 5, y: -5)
            } else {
                Circle().fill(Color(hex: colour)).frame(width: 12, height: 12)
                    .overlay(Circle().strokeBorder(.white, lineWidth: 2))
                    .offset(x: 1, y: -1)
            }
        }
        .transition(.scale.combined(with: .opacity))
    }
}

struct BlockView: View {
    let block: PanelBlock
    @ObservedObject var model: PanelModel

    /// A button with words, as wide as it may be.
    private func words(_ item: PanelButton) -> some View {
        MenuOrButton(id: item.id, menu: item.menu, model: model) {
            Label { Text(item.label).lineLimit(1).minimumScaleFactor(0.6) } icon: { if let symbol = item.symbol { Image(systemName: symbol) } }
                .font(.body.weight(.semibold))
                .padding(.horizontal, 4)
                .frame(maxWidth: .infinity, minHeight: model.card.big ? 60 : 48)
                .foregroundStyle(item.style == "primary" || item.style == "danger" ? Color.white : Color.accentColor)
                .background(item.style == "danger" ? Color(.systemRed) : item.style == "primary" ? Color.accentColor : item.style == "tinted" ? Color.accentColor.opacity(0.15) : Color(.tertiarySystemFill),
                            in: Capsule())
        }
    }

    var body: some View {
        switch block {
        case let .title(text, detail, close, back, mark):
            HStack(alignment: back == nil ? .top : .center, spacing: 12) {
                if let back {
                    Button { model.tap(back) } label: {
                        Image(systemName: "chevron.left.circle.fill").font(.system(size: 30)).symbolRenderingMode(.hierarchical).foregroundStyle(.secondary)
                            // Easier to hit than it looks.
                            .contentShape(Rectangle().inset(by: -10))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text("Back"))
                }
                VStack(alignment: .leading, spacing: 2) {
                    // The run's dot, or the lift's square, before its name: its colour is never in words.
                    ((mark.map { marked([$0]) } ?? Text("")) + Text(text)).font(.title2.bold()).fixedSize(horizontal: false, vertical: true)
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
                Text(text).font(tone == "small" ? .footnote : tone == "secondary" ? .subheadline : .body).foregroundStyle(tone == "body" ? .primary : .secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        case let .facts(items):
            VStack(spacing: 0) {
                ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                    if index > 0 { Divider().padding(.leading, item.symbol == nil ? 16 : 60) }
                    HStack(alignment: .top, spacing: 12) {
                        // As the lines of the list it was opened from.
                        if let symbol = item.symbol {
                            Image(systemName: symbol).font(.system(size: 15, weight: .semibold)).foregroundStyle(.white)
                                .frame(width: 32, height: 32)
                                .background(item.colour.map(Color.init(hex:)) ?? Color(.systemGray), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                        }
                        VStack(alignment: .leading, spacing: 3) {
                            Text(item.label).font(.headline)
                            Text(item.text).font(.body).foregroundStyle(Color(.label).opacity(0.75))
                        }
                        .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                    .accessibilityElement(children: .combine)
                }
            }
            .background(Color(.secondarySystemBackground).opacity(0.85), in: RoundedRectangle(cornerRadius: 22, style: .continuous))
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
                    .background(Color(.tertiarySystemFill), in: Capsule())
                }
                .buttonStyle(.plain)
                if let menu {
                    Button { model.tap(menu.id) } label: {
                        Image(systemName: menu.symbol ?? "ellipsis").font(.body.weight(.semibold))
                            .frame(width: model.card.big ? 60 : 46, height: model.card.big ? 60 : 46)
                            .background(Color(.tertiarySystemFill), in: Circle())
                            // A reminder in the menu, as maps not yet saved.
                            .overlay(alignment: .topTrailing) {
                                if let badge = menu.badge {
                                    Reminder(colour: badge, text: menu.badgeText).accessibilityHidden(true)
                                }
                            }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text(menu.label)).accessibilityValue(Text(menu.badgeText ?? ""))
                }
            }
        case let .shortcuts(items):
            HStack(alignment: .top, spacing: 4) {
                ForEach(items) { item in
                    MenuOrButton(id: item.id, menu: item.menu, model: model) {
                        VStack(spacing: 6) {
                            ZStack {
                                Circle().fill(item.colour.map(Color.init(hex:)) ?? Color(.systemBlue))
                                // As the search's own (SearchSheetPlugin.swift's Badge), so the two match.
                                Image(systemName: item.symbol ?? "circle").font(.system(size: (model.card.big ? 64 : 52) * 0.45, weight: .semibold)).foregroundStyle(.white)
                            }
                            .frame(width: model.card.big ? 64 : 52, height: model.card.big ? 64 : 52)
                            Text(item.label).font(.footnote).foregroundStyle(Color(.secondaryLabel)).lineLimit(1).minimumScaleFactor(0.75)
                        }
                        .frame(maxWidth: .infinity)
                        .contentShape(Rectangle())
                    }
                }
            }
        case let .buttons(items) where items.count > 3 && !items.contains { $0.icon == true || $0.face != nil }:
            // More than three with words don't fit side by side at a size anyone can read: two to a line.
            VStack(spacing: 10) {
                ForEach(Array(stride(from: 0, to: items.count, by: 2)), id: \.self) { from in
                    HStack(spacing: 10) { ForEach(items[from..<min(from + 2, items.count)]) { item in words(item) } }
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
                    } else if let face = item.face {
                        // A few words in a circle, the same size as the menu button, as a preview's speed.
                        MenuOrButton(id: item.id, menu: item.menu, model: model) {
                            Text(face).font(.body.weight(.bold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
                                .foregroundStyle(Color.accentColor)
                                .frame(width: model.card.big ? 60 : 48, height: model.card.big ? 60 : 48)
                                .background(Color(.tertiarySystemFill), in: Circle())
                        }
                        .accessibilityLabel(Text(item.label))
                    } else {
                        words(item)
                    }
                }
            }
        case let .figures(items) where items.count <= 3 && model.card.name != "line":
            // As Apple Maps' trip card: a few big figures, spread across and centred. Not on a run's or a
            // lift's card, whose figures are details, the same size whether there are three or four.
            HStack(alignment: .firstTextBaseline, spacing: 0) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    VStack(spacing: 0) {
                        Text(item.value).font(.system(size: model.card.big ? 40 : 34, weight: .semibold, design: .rounded)).monospacedDigit()
                        Text(item.label).font(.title3).foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
        case let .figures(items) where model.card.name == "line":
            // A run's or a lift's details: normal size, spread across and centred.
            HStack(alignment: .firstTextBaseline, spacing: 0) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    VStack(spacing: 1) {
                        Text(item.value).font(.title3.bold()).monospacedDigit()
                        Text(item.label).font(.caption).foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity)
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
        case let .list(items, pieces, details):
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                    HStack(alignment: .firstTextBaseline) {
                        Label { (pieces?[index].map(marked) ?? Text(item)).fixedSize(horizontal: false, vertical: true) } icon: { Image(systemName: "circle.fill").font(.system(size: 6)).foregroundStyle(.secondary) }
                        if let detail = details?[index] ?? nil {
                            Spacer(minLength: 8)
                            Text(detail).foregroundStyle(.secondary).monospacedDigit()
                        }
                    }
                    .font(.subheadline)
                }
            }
        case let .toggle(id, label, on):
            Toggle(label, isOn: Binding(get: { on }, set: { model.change(id, $0 ? 1 : 0) }))
                .font(.body.weight(.medium))
        case let .slider(id, label, min, max, step, value, track):
            if let track, !track.isEmpty {
                TrackSlider(id: id, label: label, range: min...Swift.max(min + step, max), step: step, value: value, track: track, change: model.change)
            } else {
                SliderBlock(id: id, label: label, range: min...Swift.max(min + step, max), step: step, value: value, model: model)
            }
        case let .chart(chart):
            ChartBlock(chart: chart, model: model)
        case let .section(text):
            Text(text).font(.title3.bold()).padding(.top, 6).fixedSize(horizontal: false, vertical: true)
        case let .rows(items, tiles):
            if tiles { TilesBlock(items: items, model: model) } else { RowsBlock(items: items, model: model) }
        case let .ends(items, labels, swap):
            EndsBlock(items: items, labels: labels, swap: swap, model: model)
        case let .field(id, label, value, code, long, go):
            HStack(spacing: 10) {
                FieldBlock(id: id, label: label, value: value, code: code, long: long, model: model)
                if let go {
                    Button { model.tap(go.id) } label: {
                        Text(go.label).font(.body.weight(.semibold)).padding(.horizontal, 22)
                            .frame(minHeight: model.card.big ? 60 : 48)
                            .foregroundStyle(go.style == "primary" ? Color.white : Color.accentColor)
                            .background(go.style == "primary" ? Color.accentColor : Color(.tertiarySystemFill), in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
        case let .choice(label, options, note):
            VStack(alignment: .leading, spacing: 8) {
                if !label.isEmpty { Text(label).font(.body.weight(.medium)) }
                Picker(label, selection: Binding(get: { options.first(where: \.on)?.id ?? "" }, set: { model.tap($0) })) {
                    ForEach(options) { option in Text(option.label).tag(option.id) }
                }
                .pickerStyle(.segmented)
                if let note { Text(note).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true) }
            }
        case .unknown:
            EmptyView()
        }
    }
}

/// Height along the way, drawn as steep as it is. A finger sliding along it picks a point.
/// The line and dot follow it straight away, drawn here; the page, told as it goes, answers with the words.
struct ChartBlock: View {
    let chart: PanelChart
    @ObservedObject var model: PanelModel
    /// Where the finger is, or was, along the way, until the page has caught up.
    @State private var touch: Double?
    @State private var told: Int?
    @GestureState private var dragging = false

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
            }
            .chartXScale(domain: (points.first?.along ?? 0)...max((points.last?.along ?? 1), (points.first?.along ?? 0) + 1))
            .chartYScale(domain: chart.floor...max(chart.ceiling, chart.floor + 1))
            .chartXAxis(.hidden)
            .chartYAxis(.hidden)
            .chartOverlay { proxy in
                GeometryReader { geometry in
                    let plot = geometry[proxy.plotAreaFrame]
                    let along = touch ?? chart.picked.flatMap { points.indices.contains($0) ? points[$0].along : nil }
                    if let along, let x = proxy.position(forX: along), let y = proxy.position(forY: height(at: along, in: points)) {
                        Rectangle().fill(Color(.secondaryLabel)).frame(width: 1.5, height: plot.height).position(x: plot.minX + x, y: plot.midY)
                        Circle().fill(colour).frame(width: 16, height: 16).position(x: plot.minX + x, y: plot.minY + y)
                    }
                    Rectangle().fill(.clear).contentShape(Rectangle())
                        .gesture(DragGesture(minimumDistance: 0).updating($dragging) { _, on, _ in on = true }.onChanged { drag in
                            guard let first = points.first, let last = points.last,
                                  let under: Double = proxy.value(atX: drag.location.x - plot.minX) else { return }
                            let along = min(max(under, first.along), last.along)
                            touch = along
                            guard let nearest = points.min(by: { abs($0.along - along) < abs($1.along - along) }), nearest.id != (told ?? chart.picked) else { return }
                            told = nearest.id
                            model.change(chart.id, Double(nearest.id))
                        })
                }
            }
            // CHART_SHAPE in core/line-details.ts: metres up and metres along are drawn the same size.
            .aspectRatio(1 / 0.42, contentMode: .fit)
            .padding(10)
            .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 22, style: .continuous))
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
        // The words change at once: fading from one height to the next, they blur while a finger moves.
        .transaction { $0.animation = nil }
        // Let go: the page's own point, once it has answered with the last one it was told.
        .onChange(of: dragging) { on in if !on, told == nil || told == chart.picked { settle() } }
        .onChange(of: chart.picked) { picked in if !dragging, picked == told { settle() } }
        // Another run in the same card.
        .onChange(of: chart.points) { _ in settle() }
    }

    private func settle() {
        touch = nil
        told = nil
    }

    /// The height between the points either side.
    private func height(at along: Double, in points: [Point]) -> Double {
        guard let after = points.firstIndex(where: { $0.along >= along }) else { return points.last?.height ?? 0 }
        guard after > 0 else { return points[0].height }
        let (a, b) = (points[after - 1], points[after])
        return a.height + (b.height - a.height) * (along - a.along) / max(b.along - a.along, 0.001)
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

/// A slider whose track shows something along it, such as when a run is in the sun: bands of colour, sharp
/// where they change, with a white thumb like the phone's own.
struct TrackSlider: View {
    let id: String
    let label: String
    let range: ClosedRange<Double>
    let step: Double
    let value: Double
    let track: [PanelStop]
    let change: (String, Double) -> Void
    @State private var moving: Double?

    private let thumb = CGSize(width: 38, height: 24)

    /// Each colour holds until the next begins.
    private var gradient: Gradient {
        // No bands given: a plain track, as the phone's own.
        if track.isEmpty { return Gradient(colors: [Color(.systemFill), Color(.systemFill)]) }
        var stops: [Gradient.Stop] = []
        for (i, stop) in track.enumerated() {
            let colour = Color(hex: stop.colour)
            stops.append(.init(color: colour, location: stop.at))
            let end = i + 1 < track.count ? track[i + 1].at : 1
            stops.append(.init(color: colour, location: end))
        }
        return Gradient(stops: stops)
    }

    var body: some View {
        GeometryReader { geometry in
            let width = geometry.size.width - thumb.width
            let shown = moving ?? value
            let share = (shown - range.lowerBound) / (range.upperBound - range.lowerBound)
            ZStack(alignment: .leading) {
                Capsule()
                    .fill(LinearGradient(gradient: gradient, startPoint: .leading, endPoint: .trailing))
                    .frame(height: 10)
                    .padding(.horizontal, thumb.width / 2)
                Capsule()
                    .fill(.white)
                    .frame(width: thumb.width, height: thumb.height)
                    .shadow(color: .black.opacity(0.3), radius: 3, y: 1)
                    .scaleEffect(moving == nil ? 1 : 1.2)
                    .animation(.spring(response: 0.25), value: moving == nil)
                    .offset(x: width * Swift.min(1, Swift.max(0, share)))
            }
            .frame(maxHeight: .infinity)
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0).onChanged { drag in
                let at = Swift.min(1, Swift.max(0, (drag.location.x - thumb.width / 2) / Swift.max(1, width)))
                let raw = range.lowerBound + at * (range.upperBound - range.lowerBound)
                let new = Swift.min(range.upperBound, range.lowerBound + ((raw - range.lowerBound) / step).rounded() * step)
                if new != moving {
                    moving = new
                    change(id, new)
                }
            }.onEnded { _ in moving = nil })
        }
        .frame(height: 44)
        .accessibilityElement()
        .accessibilityLabel(Text(label))
        .accessibilityAdjustableAction { direction in
            let new = Swift.min(range.upperBound, Swift.max(range.lowerBound, value + (direction == .increment ? step : -step)))
            change(id, new)
        }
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

// MARK: Lists, pictures and text boxes, for the sheets

/// A picture the page sent as a `data:` address.
func pictureFrom(_ address: String?) -> UIImage? {
    guard let address, let comma = address.firstIndex(of: ","), address[..<comma].hasSuffix(";base64") else { return nil }
    return Data(base64Encoded: String(address[address.index(after: comma)...])).flatMap(UIImage.init(data:))
}

/// Where a route starts and ends, as in Apple Maps: two lines joined by dots, each tapped to change it, and a button to swap them.
struct EndsBlock: View {
    let items: [PanelRow]
    let labels: [String]
    let swap: PanelAction
    @ObservedObject var model: PanelModel

    var body: some View {
        let height: CGFloat = model.card.big ? 64 : 48
        HStack(spacing: 0) {
            VStack(spacing: 0) {
                ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                    if index > 0 { Divider().padding(.leading, 56) }
                    Button { model.tap(item.id) } label: {
                        HStack(spacing: 12) {
                            Image(systemName: item.symbol ?? "mappin").font(.system(size: 13, weight: .semibold)).foregroundStyle(.white)
                                .frame(width: 28, height: 28)
                                .background(item.colour.map(Color.init(hex:)) ?? Color(.systemGray), in: Circle())
                            Text(item.label).font(.body.weight(.medium)).foregroundStyle(.primary).lineLimit(1).minimumScaleFactor(0.75)
                                .contentTransition(.opacity)
                            Spacer(minLength: 0)
                        }
                        .padding(.leading, 16)
                        .frame(height: height)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(RowStyle())
                    .accessibilityLabel(Text(index < labels.count ? labels[index] : item.label))
                }
            }
            .overlay(alignment: .leading) {
                VStack(spacing: 3) { ForEach(0..<3, id: \.self) { _ in Circle().fill(Color(.tertiaryLabel)).frame(width: 3, height: 3) } }
                    .padding(.leading, 28.5)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            Button { model.tap(swap.id) } label: {
                Image(systemName: swap.symbol ?? "arrow.up.arrow.down").font(.system(size: 16, weight: .semibold)).foregroundStyle(Color.accentColor)
                    .frame(width: model.card.big ? 60 : 44, height: model.card.big ? 60 : 44)
                    .background(Color(.tertiarySystemFill), in: Circle())
            }
            .buttonStyle(.plain)
            .padding(.horizontal, 12)
            .accessibilityLabel(Text(swap.label))
        }
        .background(Color(.secondarySystemBackground).opacity(0.85), in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }
}

/// Lines to tap, grouped in a rounded box as in the phone's settings. Calls for help are big red buttons instead.
struct RowsBlock: View {
    let items: [PanelRow]
    @ObservedObject var model: PanelModel
    /// Lines slid away to remove them: gone at once, before the page has sent the card without them.
    @State private var gone: Set<String> = []

    var body: some View {
        if items.contains(where: { $0.share != nil || $0.remove != nil }) {
            slidable
        } else if items.allSatisfy({ $0.danger == true }) {
            VStack(spacing: 10) {
                ForEach(items) { item in
                    Button { model.tap(item.id) } label: {
                        VStack(spacing: 2) {
                            Label(item.label, systemImage: "phone.fill").font(.title3.bold())
                            if let detail = item.detail { Text(detail).font(.subheadline.weight(.medium)).opacity(0.9) }
                        }
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity, minHeight: model.card.big ? 76 : 64)
                        .background(Color(.systemRed), in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                    }
                    .buttonStyle(.plain)
                }
            }
        } else {
            VStack(spacing: 0) {
                ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                    if index > 0 { Divider().padding(.leading, lead(item)) }
                    Button { model.tap(item.id) } label: { line(item) }.buttonStyle(RowStyle())
                }
            }
            .background(Color(.secondarySystemBackground).opacity(0.85), in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        }
    }

    /// The phone's own list, for its own slide to share or remove, as in Mail. It is as tall as its lines, and the
    /// card around it does the scrolling.
    private var slidable: some View {
        let left = items.filter { !gone.contains($0.id) }
        let height: CGFloat = model.card.big ? 64 : 56
        return List {
            ForEach(left) { item in
                SlidingRow(item: item, among: left, height: height, model: model, gone: $gone)
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .scrollDisabled(true)
        .environment(\.defaultMinListRowHeight, height)
        .frame(height: height * CGFloat(left.count))
        .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    func lead(_ item: PanelRow) -> CGFloat { item.symbol != nil || item.letter != nil || item.image != nil || item.colour != nil ? 60 : 16 }

    func line(_ item: PanelRow) -> some View {
        HStack(spacing: 12) {
            if let picture = pictureFrom(item.image) {
                Image(uiImage: picture).resizable().scaledToFill().frame(width: 44, height: 32).clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
            } else if let symbol = item.symbol {
                Image(systemName: symbol).font(.system(size: 15, weight: .semibold)).foregroundStyle(.white)
                    .frame(width: 32, height: 32)
                    .background(item.colour.map(Color.init(hex:)) ?? Color(.systemGray), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            } else if let letter = item.letter {
                Text(letter).font(.headline).foregroundStyle(.white).frame(width: 32, height: 32).background(Color(.systemIndigo), in: Circle())
            } else if let colour = item.colour {
                Circle().fill(Color(hex: colour)).frame(width: 26, height: 26).overlay(Circle().strokeBorder(.white.opacity(0.6), lineWidth: 1.5))
            }
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 8) {
                    // With more under it, one line is enough: a report's words can be long, and are read in full on its own card.
                    Text(item.label).font(.body).foregroundStyle(.primary).lineLimit(item.detail == nil ? nil : 1)
                    if let tag = item.tag {
                        Text(tag).font(.caption.weight(.semibold)).lineLimit(1).fixedSize()
                            .foregroundStyle(item.tagTone == "news" ? .white : item.tagTone == "waiting" ? Color(red: 0.54, green: 0.32, blue: 0) : Color(red: 0.14, green: 0.54, blue: 0.24))
                            .padding(.horizontal, 8).padding(.vertical, 3)
                            .background(item.tagTone == "news" ? Color(.systemRed) : item.tagTone == "waiting" ? Color(.systemOrange).opacity(0.2) : Color(.systemGreen).opacity(0.16), in: Capsule())
                    }
                }
                if let detail = item.detail { Text(detail).font(.subheadline).foregroundStyle(.secondary) }
            }
            Spacer(minLength: 0)
            if let words = item.button {
                // As an App Store Get button: filled to ask, a tick once done.
                Label { Text(words) } icon: { if item.done == true { Image(systemName: "checkmark") } }
                    .labelStyle(.titleAndIcon)
                    .font(.subheadline.weight(.semibold))
                    .lineLimit(1).fixedSize()
                    .foregroundStyle(item.done == true ? Color.green : Color.accentColor)
                    .padding(.horizontal, 14)
                    .frame(minHeight: 34)
                    .background((item.done == true ? Color.green : Color.accentColor).opacity(0.14), in: Capsule())
            } else {
                Image(systemName: item.on == true ? "checkmark" : "chevron.right")
                    .font(.system(size: item.on == true ? 16 : 13, weight: .semibold))
                    .foregroundStyle(item.on == true ? Color.accentColor : Color(.tertiaryLabel))
            }
        }
        .padding(.horizontal, 16)
        .frame(minHeight: model.card.big ? 64 : 52)
        .contentShape(Rectangle())
    }
}

/// A line of a list that slides aside, as in Mail: right to share, left to remove.
private struct SlidingRow: View {
    let item: PanelRow
    let among: [PanelRow]
    let height: CGFloat
    let model: PanelModel
    @Binding var gone: Set<String>
    var removing: () -> Void = {}

    var body: some View {
        let block = RowsBlock(items: [item], model: model)
        // Not greyed when touched, as RowStyle does: a slow slide would look like a press first.
        Button { model.tap(item.id) } label: { block.line(item).lineLimit(1).frame(height: height) }.buttonStyle(.plain)
            .listRowInsets(EdgeInsets())
            .listRowBackground(Color(.secondarySystemBackground).opacity(0.85))
            .alignmentGuide(.listRowSeparatorLeading) { _ in block.lead(item) }
            .listRowSeparator(item.id == among.first?.id ? .hidden : .visible, edges: .top)
            .listRowSeparator(item.id == among.last?.id ? .hidden : .visible, edges: .bottom)
            .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                if let remove = item.remove {
                    Button(role: .destructive) {
                        removing()
                        // The card and the list close up as one, so the lines below stay where they are.
                        model.shrink(height)
                        // As quick as the sheet, or what is below the list dips and comes back.
                        withAnimation(.spring(response: 0.28, dampingFraction: 1)) { _ = gone.insert(item.id) }
                        // The page hears once it has settled: the card it sends back would interrupt.
                        // With nothing left, its heading goes too, so at once.
                        DispatchQueue.main.asyncAfter(deadline: .now() + (among.count > 1 ? 0.5 : 0)) { model.tap(remove.id) }
                    } label: { Label(remove.label, systemImage: "trash.fill") }
                }
            }
            .swipeActions(edge: .leading, allowsFullSwipe: true) {
                if let share = item.share {
                    Button { model.tap(share.id) } label: { Label(share.label, systemImage: "square.and.arrow.up") }.tint(.accentColor)
                }
            }
    }
}

/// A card of sliding lines too long for the screen: its title stays, and one list does all the scrolling, as Mail's
/// does. In a card that scrolled around the list, both would want the finger, and a slow slide would start late.
private struct LongList: View {
    @ObservedObject var model: PanelModel
    let removing: () -> Void
    @State private var gone: Set<String> = []

    var body: some View {
        let height: CGFloat = model.card.big ? 64 : 56
        let blocks = model.card.blocks
        VStack(spacing: 0) {
            if let title = blocks.first(where: \.isTop) {
                BlockView(block: title, model: model).padding(.horizontal, 16).padding(.top, TOP).padding(.bottom, 4)
            }
            List {
                ForEach(Array(blocks.enumerated()), id: \.offset) { index, block in
                    if case let .rows(items, _) = block {
                        let left = items.filter { !gone.contains($0.id) }
                        Section {
                            ForEach(left) { SlidingRow(item: $0, among: left, height: height, model: model, gone: $gone, removing: removing) }
                        } header: {
                            if index > 0, case let .section(text) = blocks[index - 1] {
                                Text(text).font(.title3.bold()).foregroundStyle(.primary).textCase(nil)
                                    .listRowInsets(EdgeInsets(top: 10, leading: 0, bottom: 10, trailing: 0))
                            }
                        }
                    } else if case .text = block {
                        BlockView(block: block, model: model).listRowBackground(Color.clear).listRowInsets(EdgeInsets()).listRowSeparator(.hidden)
                    }
                }
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .environment(\.defaultMinListRowHeight, height)
        }
    }
}

private struct RowStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.background(configuration.isPressed ? Color(.systemFill) : Color.clear)
    }
}

/// Pictures to choose from, side by side, as the maps in Apple Maps' map chooser.
struct TilesBlock: View {
    let items: [PanelRow]
    @ObservedObject var model: PanelModel

    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 3), spacing: 12) {
            ForEach(items) { item in
                Button { model.tap(item.id) } label: {
                    VStack(spacing: 6) {
                        // A box of its own size, with the picture filling it, so a wide picture can't widen the grid.
                        Color(.systemTeal).opacity(0.3)
                            .frame(maxWidth: .infinity)
                            .frame(height: 72)
                            .overlay {
                                if let picture = pictureFrom(item.image) { Image(uiImage: picture).resizable().scaledToFill() }
                                else { Image(systemName: "map.fill").font(.title).foregroundStyle(Color(.systemTeal)) }
                            }
                            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(item.on == true ? Color.accentColor : Color.clear, lineWidth: 3))
                        Text(item.label).font(.footnote.weight(item.on == true ? .semibold : .regular))
                            .foregroundStyle(item.on == true ? Color.accentColor : Color.primary)
                            .lineLimit(2).multilineTextAlignment(.center)
                    }
                }
                .buttonStyle(.plain)
            }
        }
    }
}

/// A box to type in. What is typed goes to the page as it is typed; what the page puts there shows unless they're typing.
struct FieldBlock: View {
    let id: String
    let label: String
    let value: String
    let code: Bool
    /// A few lines, for telling something, rather than one.
    var long = false
    @ObservedObject var model: PanelModel
    @State private var text = ""
    /// What the page was last told, or last said. Not `value`, which lags behind quick typing: autocorrect changing a
    /// word and back would match the older one, and the page would keep the word in between.
    @State private var told = ""
    @FocusState private var typing: Bool

    var body: some View {
        TextField(label, text: $text, axis: long ? .vertical : .horizontal)
            .lineLimit(long ? 4...8 : 1...1)
            .focused($typing)
            .textInputAutocapitalization(code ? .characters : long ? .sentences : .words)
            .autocorrectionDisabled(code)
            .font(.body)
            .padding(.horizontal, 14)
            .padding(.vertical, long ? 12 : 0)
            .frame(minHeight: model.card.big ? 60 : 48)
            .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: long ? 20 : 30, style: .continuous))
            .onAppear { (told, text) = (value, value) }
            .onChange(of: value) { new in if !typing { (told, text) = (new, new) } }
            .onChange(of: text) { new in
                guard new != told else { return }
                told = new
                model.input(id, new)
            }
    }
}

// MARK: The buttons floating on the map

struct ControlsButton: Decodable, Hashable, Identifiable {
    let id: String
    let label: String
    let symbol: String?
    let text: String?
    let on: Bool
}

struct ControlsCompass: Decodable, Hashable {
    let id: String
    let label: String
    let north: Double
    let on: Bool
}

struct ControlsState: Decodable, Equatable {
    var buttons: [ControlsButton] = []
    var compass: ControlsCompass?
    var top: Double?
    var abovePanel: Double?
    var right: Double = 12
    var big = false
    var hidden = true
}

final class ControlsModel: ObservableObject {
    @Published var state = ControlsState()
}

private extension View {
    /// Liquid Glass from iOS 26, frosted before.
    @ViewBuilder func glass<S: Shape>(_ shape: S) -> some View {
        if #available(iOS 26, *) { self.glassEffect(.regular.interactive(), in: shape) }
        else { self.background(.regularMaterial, in: shape).shadow(color: .black.opacity(0.15), radius: 6, y: 2) }
    }
}

struct NoticeAction: Decodable, Equatable {
    let id: String
    let label: String
}

struct NoticeItem: Decodable, Equatable, Identifiable {
    let id: String
    let text: String
    let symbol: String
    var tone: String?
    var actions: [NoticeAction]?
    var close: NoticeAction?
    var slider: NoticeSlider?
}

/// A slider under a message's words: the sun's time of day, say.
struct NoticeSlider: Decodable, Equatable {
    let id: String
    let label: String
    let min: Double
    let max: Double
    let step: Double
    let value: Double
    var track: [PanelStop]?
}

struct NoticesState: Decodable {
    var items: [NoticeItem]
    var top: Double
    var right: Double
    var hidden: Bool
}

final class NoticesModel: ObservableObject {
    @Published var items: [NoticeItem] = []
}

struct CreditState: Decodable {
    var text = ""
    var label = ""
    var hidden = true
}

final class CreditModel: ObservableObject {
    @Published var state = CreditState()
}

/// Who made the map, in small print on a sliver of glass.
struct CreditView: View {
    @ObservedObject var model: CreditModel

    var body: some View {
        Text(model.state.text)
            .font(.system(size: 10, weight: .medium))
            .foregroundStyle(.secondary)
            .lineLimit(1)
            .padding(.horizontal, 9)
            .padding(.vertical, 4)
            .background(.thinMaterial, in: Capsule())
            .accessibilityLabel(Text(model.state.label))
    }
}

struct PlaceState: Decodable {
    var id = ""
    var close: NoticeAction?
    var words: [PanelPiece] = []
    var top: Double = 0
    var right: Double = 68
    var big = false
    var hidden = true
    var gone: PlaceState { var same = self; same.hidden = true; return same }
}

final class PlaceModel: ObservableObject {
    @Published var state = PlaceState()
}

/// Where they are, over the map: the location arrow, then the run or lift with its colour. A tap opens it.
struct PlaceView: View {
    @ObservedObject var model: PlaceModel
    let tap: (String) -> Void

    var body: some View {
        let state = model.state
        Button { tap(state.id) } label: {
            HStack(spacing: 8) {
                Image(systemName: "location.fill").font(.system(size: state.big ? 17 : 14, weight: .semibold)).foregroundStyle(Color.accentColor)
                marked(state.words).font(.system(size: state.big ? 18 : 15, weight: .semibold)).foregroundStyle(.primary).lineLimit(1).minimumScaleFactor(0.7)
            }
            .padding(.leading, 13)
            .frame(minHeight: state.big ? 68 : 40)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(.trailing, state.big ? 66 : 38)
        .overlay(alignment: .trailing) {
            if let close = state.close {
                Button { tap(close.id) } label: {
                    Image(systemName: "xmark").font(.system(size: state.big ? 15 : 11, weight: .bold)).foregroundStyle(.secondary)
                        .frame(width: state.big ? 40 : 26, height: state.big ? 40 : 26)
                        .background(Color(.tertiarySystemFill), in: Circle())
                        // Easier to hit than it looks.
                        .contentShape(Rectangle().inset(by: state.big ? -14 : -7))
                }
                .buttonStyle(.plain)
                .padding(.trailing, state.big ? 14 : 7)
                .accessibilityLabel(Text(close.label))
            }
        }
        .glass(Capsule())
    }
}

/// Short messages over the map, as the phone shows its own: frosted capsules that drop in from the top, each
/// with a coloured picture of what it is about.
struct NoticesView: View {
    @ObservedObject var model: NoticesModel
    let tap: (String) -> Void
    let change: (String, Double) -> Void

    private func colour(_ item: NoticeItem) -> Color {
        if item.tone == "warning" || item.symbol.hasPrefix("exclamationmark") { return .orange }
        if item.symbol.hasPrefix("checkmark") { return .green }
        if item.symbol.hasPrefix("wifi.slash") { return .secondary }
        if item.symbol.hasPrefix("mountain") { return .indigo }
        if item.symbol.hasPrefix("sun") { return .orange }
        return .accentColor
    }

    var body: some View {
        VStack(spacing: 8) {
            ForEach(model.items) { item in
              VStack(spacing: 4) {
                HStack(spacing: 12) {
                    Image(systemName: item.symbol)
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(colour(item))
                        .frame(width: 26)
                    Text(item.text)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    ForEach(item.actions ?? [], id: \.id) { action in
                        Button { tap(action.id) } label: {
                            Text(action.label)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.white)
                                .padding(.horizontal, 16)
                                .padding(.vertical, 8)
                                .background(Color.accentColor, in: Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                    if let close = item.close {
                        Button { tap(close.id) } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 13, weight: .bold))
                                .foregroundStyle(.secondary)
                                .frame(width: 30, height: 30)
                                .background(Color(.tertiarySystemFill), in: Circle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text(close.label))
                    }
                }
                if let slider = item.slider {
                    TrackSlider(id: slider.id, label: slider.label, range: slider.min...Swift.max(slider.min + slider.step, slider.max), step: slider.step, value: slider.value, track: slider.track ?? [], change: change)
                }
              }
                .padding(.leading, 16)
                .padding(.trailing, item.close == nil && item.actions == nil ? 18 : 10)
                .padding(.vertical, 12)
                .frame(minHeight: 52)
                .glass(RoundedRectangle(cornerRadius: 26, style: .continuous))
                .accessibilityElement(children: .contain)
                .transition(.move(edge: .top).combined(with: .opacity).combined(with: .scale(scale: 0.92, anchor: .top)))
            }
        }
        .padding(.vertical, 2)
    }
}

/// A stack of buttons and a compass, as down the right of Apple Maps.
struct ControlsView: View {
    @ObservedObject var model: ControlsModel
    let tap: (String) -> Void

    var body: some View {
        let state = model.state
        let size: CGFloat = state.big ? 60 : 48
        VStack(spacing: 12) {
            if state.abovePanel != nil {
                // On the way, as Apple Maps: each button a circle of its own.
                ForEach(state.buttons) { button in
                    Button { tap(button.id) } label: {
                        Group {
                            if let symbol = button.symbol { Image(systemName: symbol).font(.system(size: state.big ? 26 : 22, weight: .medium)) }
                            else { Text(button.text ?? "").font(.system(size: state.big ? 20 : 17, weight: .bold)) }
                        }
                        .foregroundStyle(button.on ? Color.white : Color.primary)
                        .frame(width: size + 8, height: size + 8)
                        .background(button.on ? Color.accentColor : Color.clear, in: Circle())
                        .contentShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .glass(Circle())
                    .accessibilityLabel(Text(button.label))
                }
            } else if !state.buttons.isEmpty {
                VStack(spacing: 0) {
                    ForEach(Array(state.buttons.enumerated()), id: \.element.id) { index, button in
                        if index > 0 { Divider().frame(width: size * 0.6) }
                        Button { tap(button.id) } label: {
                            Group {
                                if let symbol = button.symbol { Image(systemName: symbol).font(.system(size: state.big ? 24 : 19, weight: .medium)) }
                                else { Text(button.text ?? "").font(.system(size: state.big ? 19 : 16, weight: .bold)) }
                            }
                            .foregroundStyle(button.on && button.symbol == nil ? Color.white : Color.accentColor)
                            .frame(width: size, height: size)
                            .background(button.on && button.symbol == nil ? Color.accentColor : Color.clear)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text(button.label))
                    }
                }
                .clipShape(Capsule())
                .glass(Capsule())
            }
            if let compass = state.compass {
                Button { tap(compass.id) } label: { CompassDial(north: compass.north, on: compass.on).frame(width: size, height: size) }
                    .buttonStyle(.plain)
                    .glass(Circle())
                    .accessibilityLabel(Text(compass.label))
            }
        }
        .padding(4)
    }
}

/// Apple Maps' compass: ticks and a red pointer that turn with the map, around an N that stays upright.
struct CompassDial: View {
    let north: Double
    let on: Bool

    var body: some View {
        GeometryReader { geometry in
            let side = min(geometry.size.width, geometry.size.height)
            ZStack {
                if on { Circle().fill(Color.accentColor) }
                ZStack {
                    ForEach(1..<24, id: \.self) { tick in
                        Capsule()
                            .fill(on ? Color.white.opacity(0.8) : Color.secondary)
                            .frame(width: 1.2, height: tick % 6 == 0 ? side * 0.09 : side * 0.055)
                            .offset(y: -side * 0.39)
                            .rotationEffect(.degrees(Double(tick) * 15))
                    }
                    Triangle().fill(Color.red).frame(width: side * 0.2, height: side * 0.19).offset(y: -side * 0.38)
                }
                .rotationEffect(.degrees(north))
                Text("N").font(.system(size: side * 0.3, weight: .bold)).foregroundStyle(on ? Color.white : Color.primary)
            }
            .frame(width: side, height: side)
        }
    }
}

private struct Triangle: Shape {
    func path(in rect: CGRect) -> Path {
        Path { path in
            path.move(to: CGPoint(x: rect.midX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
            path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY))
            path.closeSubpath()
        }
    }
}

// MARK: The next turn, along the top

struct BannerState: Decodable, Equatable {
    var id = "banner"
    var way = "straight"
    var far = ""
    var now: [PanelPiece] = []
    var next: [PanelPiece] = []
    var steps: [BannerStep] = []
    var hidden = true
    var big = false
}

struct BannerStep: Decodable, Equatable {
    let way: String
    let far: String
    let now: [PanelPiece]
}

final class BannerModel: ObservableObject {
    @Published var state = BannerState()
    /// Pulled down, it lists the steps after this one.
    @Published var open = false
    /// How tall the view needs to be: only as tall as what shows, so that the map beneath can be touched.
    var fit: (CGFloat) -> Void = { _ in }
    /// How far down it may reach before the card at the foot. Asked for as a finger takes hold.
    var room: () -> CGFloat = { .infinity }
}

private func turnSymbol(_ way: String) -> String {
    switch way {
    case "left": return "arrow.turn.up.left"
    case "right": return "arrow.turn.up.right"
    case "lift": return "cablecar.fill"
    case "arrived": return "flag.checkered"
    default: return "arrow.up"
    }
}

/// How tall the pieces of the banner are, each by its name.
private struct HeightsKey: PreferenceKey {
    static var defaultValue: [String: CGFloat] = [:]
    static func reduce(value: inout [String: CGFloat], nextValue: () -> [String: CGFloat]) { value.merge(nextValue()) { $1 } }
}

private extension View {
    func measured(_ name: String) -> some View {
        background(GeometryReader { geometry in Color.clear.preference(key: HeightsKey.self, value: [name: geometry.size.height]) })
    }
}

/// The first piece stays put; the others come out from under it as `progress` goes from 0 to 1, each to its place below the last.
private struct Fan: Layout {
    var progress: CGFloat
    static let gap: CGFloat = 10
    var animatableData: CGFloat {
        get { progress }
        set { progress = newValue }
    }

    private func heights(_ width: CGFloat?, _ subviews: Subviews) -> [CGFloat] { subviews.map { $0.sizeThatFits(ProposedViewSize(width: width, height: nil)).height } }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let tall = heights(proposal.width, subviews)
        let rest = tall.dropFirst().reduce(0) { $0 + $1 + Fan.gap }
        return CGSize(width: proposal.width ?? 0, height: (tall.first ?? 0) + rest * max(0, progress))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let tall = heights(bounds.width, subviews)
        var down: CGFloat = 0
        for (index, view) in subviews.enumerated() {
            // Tucked away, its foot is level with the first one's.
            let tucked = index == 0 ? 0 : (tall.first ?? 0) - tall[index]
            let y = tucked + (down - tucked) * progress
            view.place(at: CGPoint(x: bounds.midX, y: bounds.minY + y), anchor: .top, proposal: ProposedViewSize(width: bounds.width, height: tall[index]))
            down += tall[index] + Fan.gap
        }
    }
}

/// Takes up less and less of its height as `progress` goes from 0 to 1.
private struct Folding: Layout {
    var progress: CGFloat
    var animatableData: CGFloat {
        get { progress }
        set { progress = newValue }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let size = subviews.first?.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil)) ?? .zero
        return CGSize(width: proposal.width ?? size.width, height: size.height * (1 - min(1, max(0, progress))))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: CGPoint(x: bounds.midX, y: bounds.minY), anchor: .top, proposal: ProposedViewSize(width: bounds.width, height: nil))
    }
}

/// As Apple Maps' turn banner: a big arrow, how far, what to do, and what's after. Pulled down, the steps after it
/// come out from under it with the finger, each a card of its own. Tapped, it shows every step.
struct BannerView: View {
    @ObservedObject var model: BannerModel
    let tap: (String) -> Void

    /// How far out the steps are while a finger has hold of them, 0 to 1; nil once it lets go.
    @State private var held: CGFloat?
    /// How far out they were when it took hold.
    @State private var from: CGFloat = 0
    @State private var heights: [String: CGFloat] = [:]
    /// The steps there is room for above the card at the foot.
    @State private var most = 5
    private var steps: [BannerStep] { Array(model.state.steps.prefix(most)) }

    private var progress: CGFloat { held ?? (model.open ? 1 : 0) }
    private var canOpen: Bool { !model.state.steps.isEmpty }
    /// How far its foot travels from shut to open: the steps' height, less what folds away.
    private var travel: CGFloat {
        let steps = heights.filter { $0.key.hasPrefix("step") || $0.key == "up" }.values.reduce(0) { $0 + $1 + Fan.gap }
        return max(1, steps - (heights["fold"] ?? 0))
    }

    /// Counted by the tallest of them, which is most often all of them. Never none.
    private var fitting: Int {
        let each = (heights.filter { $0.key.hasPrefix("step") }.values.max() ?? 90) + Fan.gap
        let room = model.room() - (heights["top"] ?? 100) - (heights["up"] ?? 54) - Fan.gap
        return room.isFinite ? max(1, min(5, Int(room / each))) : 5
    }

    /// Past either end it gives a little, and less the further it is pulled, as the phone's own cards do.
    private func eased(_ value: CGFloat) -> CGFloat {
        let slack: CGFloat = 60 / travel
        if value > 1 { return 1 + slack * (1 - exp(-(value - 1) / slack * 0.5)) }
        if value < 0 { return 0 }
        return value
    }

    /// `speed` is the finger's as it let go, in points a second, so that the card carries on at it.
    private func settle(open: Bool, speed: CGFloat = 0) {
        let left = (open ? 1 : 0) - progress
        let start = abs(left) > 0.01 ? Double(speed / travel / left) : 0
        withAnimation(.interpolatingSpring(mass: 1, stiffness: 240, damping: 27, initialVelocity: min(20, max(-20, start)))) {
            held = nil
            model.open = open && canOpen
        }
        fit()
    }

    /// Room for all of it while it is open or on the move; once shut, no more than the banner.
    private func fit() {
        let shut = heights["top"].map { $0 + (heights["fold"] ?? 0) } ?? 100
        if held != nil || model.open { return model.fit(shut + travel + 60) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { if held == nil, !model.open { model.fit(shut) } }
    }

    private var pull: some Gesture {
        DragGesture(minimumDistance: 8, coordinateSpace: .global)
            .onChanged { drag in
                guard canOpen else { return }
                if held == nil {
                    if !model.open { most = fitting }
                    from = model.open ? 1 : 0
                    held = from
                    fit()
                }
                held = eased(from + drag.translation.height / travel)
            }
            .onEnded { drag in
                guard held != nil else { return }
                let speed = drag.predictedEndTranslation.height - drag.translation.height
                // Where it would come to rest by itself decides, as with the phone's own cards.
                settle(open: from + drag.predictedEndTranslation.height / travel > 0.5, speed: speed * 4)
            }
    }

    var body: some View {
        let progress = progress
        Fan(progress: progress) {
            top.zIndex(10)
            ForEach(Array(steps.enumerated()), id: \.offset) { index, step in
                stepCard(step).measured("step \(index)")
                    .scaleEffect(0.94 + 0.06 * min(1, progress), anchor: .bottom)
                    .opacity(min(1, progress * 4))
                    .zIndex(Double(-index))
            }
            up.measured("up").opacity(min(1, max(0, progress * 2 - 1))).zIndex(-20)
        }
        .environment(\.colorScheme, .dark)
        .highPriorityGesture(pull)
        .onPreferenceChange(HeightsKey.self) { found in
            guard found != heights else { return }
            heights = found
            fit()
        }
        .onChange(of: model.open) { _ in fit() }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }

    private func stepCard(_ step: BannerStep) -> some View {
        let big = model.state.big
        return HStack(spacing: 18) {
            Image(systemName: turnSymbol(step.way)).font(.system(size: big ? 44 : 38, weight: .semibold)).frame(width: 60)
            VStack(alignment: .leading, spacing: 0) {
                if !step.far.isEmpty { Text(step.far).font(.system(size: big ? 34 : 28, weight: .bold)).monospacedDigit() }
                marked(step.now).font(.system(size: big ? 26 : 22, weight: .medium)).foregroundStyle(.white.opacity(0.7)).lineLimit(2).minimumScaleFactor(0.75)
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 22)
        .padding(.vertical, 16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .modifier(DarkGlass())
        .contentShape(Rectangle())
        .onTapGesture { settle(open: false) }
        .allowsHitTesting(model.open)
        .accessibilityHidden(!model.open)
    }

    private var up: some View {
        Button { settle(open: false) } label: {
            Image(systemName: "chevron.up").font(.system(size: 22, weight: .bold)).foregroundStyle(.white.opacity(0.7))
                .frame(width: 84, height: 54)
                .modifier(DarkGlass(radius: 27))
        }
        .buttonStyle(.plain)
        .allowsHitTesting(model.open)
        .accessibilityLabel(Text("Hide steps"))
        .accessibilityHidden(!model.open)
    }

    private var top: some View {
        let state = model.state
        return Button { if model.open { settle(open: false) } else { tap(state.id) } } label: {
            // As Apple Maps: what to do now, big, then a lighter band with what's after, and a grabber.
            VStack(spacing: 0) {
                HStack(spacing: 18) {
                    Image(systemName: turnSymbol(state.way))
                        .font(.system(size: state.big ? 50 : 44, weight: .semibold))
                        .frame(width: 60)
                        .replacingSymbol()
                    VStack(alignment: .leading, spacing: 0) {
                        if !state.far.isEmpty { Text(state.far).font(.system(size: state.big ? 40 : 34, weight: .bold)).monospacedDigit() }
                        marked(state.now).font(.system(size: state.big ? 28 : 24, weight: .bold)).lineLimit(2).minimumScaleFactor(0.75)
                    }
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 22)
                .padding(.vertical, 18)
                .measured("top")
                // The steps say what's after, once they are out.
                Folding(progress: progress) { after.measured("fold") }
                    .opacity(1 - min(1, max(0, progress * 1.6)))
                    .clipped()
            }
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, alignment: .leading)
            .modifier(DarkGlass())
        }
        .buttonStyle(.plain)
    }

    private var after: some View {
        let state = model.state
        return VStack(spacing: 0) {
            if !state.next.isEmpty {
                HStack(spacing: 18) {
                    Image(systemName: "arrow.turn.down.right").font(.system(size: 20, weight: .medium)).frame(width: 60)
                    marked(state.next).font(.system(size: state.big ? 24 : 21, weight: .medium)).lineLimit(1).minimumScaleFactor(0.8)
                    Spacer(minLength: 0)
                }
                .opacity(0.75)
                .padding(.horizontal, 22)
                .padding(.top, 14)
                .padding(.bottom, 8)
            }
            Capsule().fill(Color.white.opacity(0.3)).frame(width: 36, height: 5).padding(.vertical, 7).frame(maxWidth: .infinity)
        }
        .background(state.next.isEmpty ? Color.clear : Color.white.opacity(0.07))
    }
}

private extension View {
    /// The arrow changes over smoothly, from iOS 17.
    @ViewBuilder func replacingSymbol() -> some View {
        if #available(iOS 17, *) { self.contentTransition(.symbolEffect(.replace)) } else { self }
    }
}

private struct DarkGlass: ViewModifier {
    var radius: CGFloat = 34
    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        if #available(iOS 26, *) {
            content.glassEffect(.regular.tint(Color(red: 0.08, green: 0.16, blue: 0.24).opacity(0.85)), in: shape)
        } else {
            content.background(Color(red: 0.11, green: 0.18, blue: 0.26).opacity(0.95), in: shape).shadow(color: .black.opacity(0.3), radius: 13, y: 8)
        }
    }
}

// MARK: Swiping back

extension CardPanelPlugin: UIGestureRecognizerDelegate {
    /// Only sideways, to the right, and only where there is a page to go back to: anything else is for the card.
    public func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
        guard let swipe = gesture as? UIPanGestureRecognizer, sheetModel.under != nil, sheetModel.card.back != nil else { return false }
        // Where lines slide aside themselves, only from the edge of the screen.
        if sheetModel.card.slides, swipe.location(in: swipe.view).x - swipe.translation(in: swipe.view).x > 30 { return false }
        let speed = swipe.velocity(in: swipe.view)
        return speed.x > 0 && speed.x > abs(speed.y) * 1.5
    }

    /// Not from a switch, which is slid itself.
    public func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool { !(touch.view is UIControl) }

    /// Scrolling and pulling the sheet wait to see that it isn't a swipe, so the two never compete for a finger.
    public func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
        sheetModel.under != nil && other is UIPanGestureRecognizer
    }
}
