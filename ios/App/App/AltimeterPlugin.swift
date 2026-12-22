import Capacitor
import CoreMotion

/// The barometer: reports metres climbed since it started, far more precisely than GPS.
/// Read by app/platform/native.ts.
@objc(AltimeterPlugin)
public class AltimeterPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AltimeterPlugin"
    public let jsName = "Altimeter"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
    ]

    private let altimeter = CMAltimeter()

    @objc func start(_ call: CAPPluginCall) {
        guard CMAltimeter.isRelativeAltitudeAvailable() else {
            call.unavailable("This phone has no barometer.")
            return
        }
        altimeter.startRelativeAltitudeUpdates(to: .main) { [weak self] data, _ in
            guard let data else { return }
            self?.notifyListeners("change", data: ["metres": data.relativeAltitude.doubleValue])
        }
        call.resolve()
    }

    @objc func stop(_ call: CAPPluginCall) {
        altimeter.stopRelativeAltitudeUpdates()
        call.resolve()
    }
}
