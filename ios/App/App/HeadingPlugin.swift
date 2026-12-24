import Capacitor
import CoreLocation

/// Which way the phone points, from its own compass. The page's needs a tap before it may be read, each time the app
/// opens; this needs none, and nothing more to be allowed. Read by app/platform/native.ts.
@objc(HeadingPlugin)
public class HeadingPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "HeadingPlugin"
    public let jsName = "Heading"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
    ]

    /// Made on the main thread, which is where it reports.
    private var manager: CLLocationManager?

    @objc func available(_ call: CAPPluginCall) {
        call.resolve(["available": CLLocationManager.headingAvailable()])
    }

    @objc func start(_ call: CAPPluginCall) {
        guard CLLocationManager.headingAvailable() else { return call.unavailable("This phone has no compass.") }
        DispatchQueue.main.async {
            let manager = self.manager ?? CLLocationManager()
            manager.delegate = self
            manager.headingFilter = 1
            self.manager = manager
            self.turn()
            manager.startUpdatingHeading()
            call.resolve()
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.manager?.stopUpdatingHeading()
            call.resolve()
        }
    }

    /// Measured from the top of the screen, whichever way the phone is held.
    private func turn() {
        switch bridge?.viewController?.view.window?.windowScene?.interfaceOrientation {
        case .landscapeLeft: manager?.headingOrientation = .landscapeRight
        case .landscapeRight: manager?.headingOrientation = .landscapeLeft
        case .portraitUpsideDown: manager?.headingOrientation = .portraitUpsideDown
        default: manager?.headingOrientation = .portrait
        }
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateHeading heading: CLHeading) {
        // Below zero, it doesn't know yet.
        guard heading.headingAccuracy >= 0 else { return }
        turn()
        // True north where the phone knows where it is, otherwise the compass's own.
        notifyListeners("change", data: ["degrees": heading.trueHeading >= 0 ? heading.trueHeading : heading.magneticHeading])
    }
}
