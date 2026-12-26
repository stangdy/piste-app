import Capacitor
import UIKit
import WebKit

/// The app's web view, with the app's own plugins added.
class MainViewController: CAPBridgeViewController {
    /// Map tiles come from the app itself (TileSchemeHandler), so the map's workers fetch them directly.
    override open func webViewConfiguration(for instanceConfiguration: InstanceConfiguration) -> WKWebViewConfiguration {
        let configuration = super.webViewConfiguration(for: instanceConfiguration)
        configuration.setURLSchemeHandler(TileSchemeHandler(), forURLScheme: TileSchemeHandler.scheme)
        return configuration
    }

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(AltimeterPlugin())
        bridge?.registerPluginInstance(HeadingPlugin())
        bridge?.registerPluginInstance(LiveActivityPlugin())
        bridge?.registerPluginInstance(SearchSheetPlugin())
        bridge?.registerPluginInstance(PdfPagePlugin())
        let cards = CardPanelPlugin()
        bridge?.registerPluginInstance(cards)
        // At once, so it is there from the very first frame, before the page has drawn anything.
        let opening = OpeningView(frame: view.bounds)
        opening.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(opening)
        // Loading again, for whatever reason: the opening comes back at once, with nothing of the phone's over it.
        reloading = webView?.observe(\.isLoading, options: [.old, .new]) { [weak self, weak cards] web, change in
            guard change.oldValue == false, change.newValue == true else { return }
            DispatchQueue.main.async {
                guard let self, self.loaded, !OpeningView.showing else { return }
                cards?.clear()
                OpeningView.show(over: self.view)
            }
        }
        finishing = webView?.observe(\.isLoading, options: [.new]) { [weak self] _, change in
            if change.newValue == false { DispatchQueue.main.async { self?.loaded = true } }
        }
    }

    /// The page has loaded once, so the next load is a reload.
    private var loaded = false
    private var reloading: NSKeyValueObservation?
    private var finishing: NSKeyValueObservation?

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        OpeningView.current?.play()
    }
}

// MARK: - The opening

/// The opening, drawn by the phone itself: the app's icon becoming the Ma Piste logo, as `#veil` does on the web
/// (app/index.html and app/style.css, which these shapes and timings copy). On the web the letters could only appear
/// once the busy page let them, so on iPhones they all came at once; drawn here they never wait. It lifts away when
/// the page says the map (or the first-time set-up) is ready, by CardPanelPlugin's `opened`.
final class OpeningView: UIView {
    struct Shape {
        let d: String
        let fill: UIColor?
        let stroke: UIColor?
        let width: CGFloat
    }
    /// The mountains of M and A, their snow and the red run.
    static let mountains: [Shape] = [
        Shape(d: "M20,160L70,62L100,112L132,44L184,160L156,160L132,104L100,160L70,108L48,160Z", fill: UIColor(red: 0x0b / 255, green: 0x25 / 255, blue: 0x45 / 255, alpha: 1), stroke: nil, width: 0),
        Shape(d: "M70,62L59,84L66,80L71,88L76,80L82,84Z", fill: UIColor(red: 0xcf / 255, green: 0xe0 / 255, blue: 0xf1 / 255, alpha: 1), stroke: nil, width: 0),
        Shape(d: "M132,44L120,68L127,64L133,72L139,64L145,68Z", fill: UIColor(red: 0xcf / 255, green: 0xe0 / 255, blue: 0xf1 / 255, alpha: 1), stroke: nil, width: 0),
        Shape(d: "M176,160L244,14L312,160L284,160L244,72L204,160Z", fill: UIColor(red: 0x2f / 255, green: 0x5d / 255, blue: 0x8a / 255, alpha: 1), stroke: nil, width: 0),
        Shape(d: "M244,14L230,44L238,40L245,50L252,40L259,44Z", fill: UIColor(red: 0xcf / 255, green: 0xe0 / 255, blue: 0xf1 / 255, alpha: 1), stroke: nil, width: 0),
        Shape(d: "M206,124 C224,112 250,136 284,120", fill: nil, stroke: UIColor(red: 0xe0 / 255, green: 0x3a / 255, blue: 0x3a / 255, alpha: 1), width: 12),
    ]
    /// P, I, S, T and E, which come in one by one.
    static let letters: [Shape] = [
        Shape(d: "M349.5,140.8L349.5,160.0L329.5,160.0L329.5,100.5L355.1,100.5Q359.6,100.5 364.0,101.5Q368.4,102.5 371.8,104.8Q375.2,107.1 377.3,110.9Q379.4,114.7 379.4,120.5Q379.4,126.1 377.4,129.9Q375.3,133.8 371.9,136.2Q368.5,138.7 364.1,139.8Q359.7,140.8 355.1,140.8ZM349.5,116.1L349.5,125.6L353.7,125.6Q355.9,125.6 357.8,124.5Q359.7,123.4 359.7,120.7Q359.7,119.3 359.2,118.4Q358.7,117.5 357.8,117.0Q356.9,116.5 355.8,116.3Q354.7,116.1 353.7,116.1Z", fill: UIColor(red: 0x0b / 255, green: 0x25 / 255, blue: 0x45 / 255, alpha: 1), stroke: nil, width: 0),
        Shape(d: "M390.0,100.5L410.2,100.5L410.2,160.0L390.0,160.0Z", fill: UIColor(red: 0x0b / 255, green: 0x25 / 255, blue: 0x45 / 255, alpha: 1), stroke: nil, width: 0),
        Shape(d: "M443.7,161.7Q440.1,161.7 436.6,161.1Q433.2,160.4 429.9,159.2Q426.7,158.0 423.8,156.3Q421.0,154.7 418.7,152.7L430.9,139.4Q433.0,141.7 436.5,143.5Q440.0,145.2 443.7,145.2Q445.3,145.2 446.7,144.6Q448.1,144.0 448.1,142.4Q448.1,141.6 447.6,141.0Q447.2,140.4 446.0,139.8Q444.8,139.2 442.8,138.4Q440.7,137.7 437.6,136.6Q434.6,135.6 431.8,134.3Q429.0,132.9 426.9,130.9Q424.8,128.8 423.5,126.0Q422.2,123.2 422.2,119.3Q422.2,113.7 424.5,109.9Q426.8,106.0 430.3,103.5Q433.9,101.0 438.4,99.9Q442.8,98.8 447.2,98.8Q453.1,98.8 459.2,101.1Q465.2,103.4 469.9,107.7L457.4,120.4Q455.4,117.8 452.5,116.5Q449.5,115.2 447.2,115.2Q445.0,115.2 443.7,115.9Q442.3,116.5 442.3,117.9Q442.3,119.3 443.7,119.9Q445.1,120.6 448.2,121.6Q451.4,122.6 454.9,124.0Q458.4,125.3 461.4,127.4Q464.4,129.6 466.3,132.7Q468.3,135.8 468.3,140.4Q468.3,145.8 466.1,149.8Q464.0,153.8 460.5,156.4Q457.0,159.1 452.6,160.4Q448.3,161.7 443.7,161.7Z", fill: UIColor(red: 0x0b / 255, green: 0x25 / 255, blue: 0x45 / 255, alpha: 1), stroke: nil, width: 0),
        Shape(d: "M508.7,160.0L488.7,160.0L488.7,117.4L474.1,117.4L474.1,100.5L523.3,100.5L523.3,117.4L508.7,117.4Z", fill: UIColor(red: 0x0b / 255, green: 0x25 / 255, blue: 0x45 / 255, alpha: 1), stroke: nil, width: 0),
        Shape(d: "M532.5,100.5L573.4,100.5L573.4,117.2L551.3,117.2L551.3,122.3L572.0,122.3L572.0,137.8L551.3,137.8L551.3,143.4L574.8,143.4L574.8,160.0L532.5,160.0Z", fill: UIColor(red: 0x0b / 255, green: 0x25 / 255, blue: 0x45 / 255, alpha: 1), stroke: nil, width: 0),
    ]
    /// The one showing, if any.
    static weak var current: OpeningView?
    static var showing: Bool { current?.superview != nil && current?.lifting == false }

    /// The logo's drawing area (the SVG viewBox), and its width on screen. Points.
    private static let box = CGRect(x: 14, y: 8, width: 572, height: 158)
    private static let width: CGFloat = 300
    private static var height: CGFloat { width * box.height / box.width }
    /// cubic-bezier(0.2, 0.8, 0.2, 1), the web's --ease.
    private static func ease(_ duration: TimeInterval, _ changes: @escaping () -> Void) -> UIViewPropertyAnimator {
        UIViewPropertyAnimator(duration: duration, controlPoint1: CGPoint(x: 0.2, y: 0.8), controlPoint2: CGPoint(x: 0.2, y: 1), animations: changes)
    }

    private let gradient = CAGradientLayer()
    private let tile = UIView()
    private let lift = UIView()
    private let logo = UIView()
    private var letterViews: [UIView] = []
    private var played = false
    private var lifting = false

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        gradient.colors = [UIColor(red: 0x5a / 255, green: 0xa0 / 255, blue: 0xe6 / 255, alpha: 1).cgColor, UIColor(red: 0xd4 / 255, green: 0xe7 / 255, blue: 0xf9 / 255, alpha: 1).cgColor]
        layer.addSublayer(gradient)
        tile.backgroundColor = .white
        tile.alpha = 0
        addSubview(tile)
        lift.bounds = CGRect(x: 0, y: 0, width: Self.width, height: Self.height)
        addSubview(lift)
        logo.frame = lift.bounds
        lift.addSubview(logo)
        logo.layer.addSublayer(Self.drawing(Self.mountains))
        for letter in Self.letters {
            let view = UIView(frame: logo.bounds)
            view.layer.addSublayer(Self.drawing([letter]))
            view.alpha = 0
            logo.addSubview(view)
            letterViews.append(view)
        }
        Self.current = self
    }

    required init?(coder: NSCoder) { fatalError("not from a storyboard") }

    override func layoutSubviews() {
        super.layoutSubviews()
        gradient.frame = bounds
        tile.frame = bounds
        // As the web's: centred, a little below the middle.
        lift.center = CGPoint(x: bounds.midX, y: bounds.midY - 41 + Self.height / 2)
    }

    /// Shapes in the logo's drawing, scaled to the logo on screen.
    private static func drawing(_ shapes: [Shape]) -> CALayer {
        let group = CALayer()
        let scale = width / box.width
        var place = CGAffineTransform(scaleX: scale, y: scale).translatedBy(x: -box.minX, y: -box.minY)
        for shape in shapes {
            let layer = CAShapeLayer()
            layer.path = path(shape.d).copy(using: &place)
            layer.fillColor = shape.fill?.cgColor
            layer.strokeColor = shape.stroke?.cgColor
            layer.lineWidth = shape.width * scale
            layer.lineCap = .round
            group.addSublayer(layer)
        }
        return group
    }

    /// An SVG path of absolute M, L, Q, C and Z, which is all the logo uses.
    static func path(_ d: String) -> CGPath {
        let path = CGMutablePath()
        let pattern = try! NSRegularExpression(pattern: "[MLQCZ]|-?[0-9]*\\.?[0-9]+")
        let tokens = pattern.matches(in: d, range: NSRange(d.startIndex..., in: d)).map { String(d[Range($0.range, in: d)!]) }
        var i = 0
        var command = "M"
        func number() -> CGFloat { defer { i += 1 }; return CGFloat(Double(tokens[i])!) }
        func point() -> CGPoint { CGPoint(x: number(), y: number()) }
        while i < tokens.count {
            if let first = tokens[i].first, first.isLetter {
                command = tokens[i]
                i += 1
                if command == "Z" { path.closeSubpath(); continue }
            }
            switch command {
            case "M": path.move(to: point()); command = "L"
            case "L": path.addLine(to: point())
            case "Q": let control = point(); path.addQuadCurve(to: point(), control: control)
            case "C": let one = point(), two = point(); path.addCurve(to: point(), control1: one, control2: two)
            default: i += 1
            }
        }
        return path
    }

    /// The logo starts as the icon's M and A, bigger and further right, about this point of the logo (the web's
    /// `transform-origin: 79.7px 41.4px; transform: translateX(70.3px) scale(0.65)`).
    private static var asIcon: CGAffineTransform {
        let (origin, size) = (CGPoint(x: 79.7, y: 41.4), 0.65 as CGFloat)
        let middle = CGPoint(x: width / 2, y: height / 2)
        return CGAffineTransform(a: size, b: 0, c: 0, d: size, tx: origin.x + 70.3 + size * (middle.x - origin.x) - middle.x, ty: origin.y + size * (middle.y - origin.y) - middle.y)
    }

    /// Plays once, from the first moment it is on screen.
    func play() {
        guard !played else { return }
        played = true
        let still = UIAccessibility.isReduceMotionEnabled
        UIView.animate(withDuration: 0.75, delay: 0.3, options: .curveEaseInOut) { self.tile.alpha = 1 }
        if !still {
            logo.transform = Self.asIcon
            Self.ease(0.7) { self.logo.transform = .identity }.startAnimation(afterDelay: 0.5)
        }
        for (n, letter) in letterViews.enumerated() {
            if !still { letter.transform = CGAffineTransform(translationX: 0, y: 6) }
            Self.ease(0.42) {
                letter.alpha = 1
                letter.transform = .identity
            }.startAnimation(afterDelay: 0.8 + 0.07 * Double(n))
        }
        // Whatever happens on the page, never longer than the web's own cover.
        DispatchQueue.main.asyncAfter(deadline: .now() + 9) { [weak self] in self?.liftAway() }
    }

    /// Rises and fades, showing the map.
    func liftAway() {
        guard !lifting else { return }
        lifting = true
        // Over the buttons that come in as it goes.
        superview?.bringSubviewToFront(self)
        Self.ease(0.45) {
            self.lift.transform = CGAffineTransform(translationX: 0, y: -40).scaledBy(x: 0.92, y: 0.92)
            self.lift.alpha = 0
        }.startAnimation()
        UIView.animate(withDuration: 0.5, delay: 0.05, options: .curveEaseOut, animations: { self.alpha = 0 }) { _ in self.removeFromSuperview() }
    }

    /// Shows a new opening over this view, unless one is already showing.
    static func show(over parent: UIView) {
        if showing { return }
        current?.removeFromSuperview()
        let opening = OpeningView(frame: parent.bounds)
        opening.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        parent.addSubview(opening)
        opening.play()
    }
}
