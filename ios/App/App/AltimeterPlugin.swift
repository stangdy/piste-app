import Capacitor
import CoreMotion

/// The barometer: reports metres climbed since it started, far more precisely than GPS.
/// Read by app/platform/native.ts.
@objc(AltimeterPlugin)
public class AltimeterPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AltimeterPlugin"
    public let jsName = "Altimeter"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "requestPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
    ]

    private let altimeter = CMAltimeter()

    /// Asks for Motion & Fitness, which the barometer needs, by taking one reading. Called from set-up.
    @objc func requestPermission(_ call: CAPPluginCall) {
        guard CMAltimeter.isRelativeAltitudeAvailable() else {
            call.unavailable("This phone has no barometer.")
            return
        }
        switch CMAltimeter.authorizationStatus() {
        case .authorized: return call.resolve(["granted": true])
        case .denied, .restricted: return call.resolve(["granted": false])
        default: break
        }
        var answered = false
        altimeter.startRelativeAltitudeUpdates(to: .main) { [weak self] data, error in
            guard !answered else { return }
            answered = true
            self?.altimeter.stopRelativeAltitudeUpdates()
            call.resolve(["granted": data != nil && error == nil])
        }
    }

    /// Starts reporting, but only once allowed: it never asks by itself.
    @objc func start(_ call: CAPPluginCall) {
        guard CMAltimeter.isRelativeAltitudeAvailable() else {
            call.unavailable("This phone has no barometer.")
            return
        }
        guard CMAltimeter.authorizationStatus() == .authorized else {
            call.unavailable("Motion & Fitness isn't allowed.")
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
