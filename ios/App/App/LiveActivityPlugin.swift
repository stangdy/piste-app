import ActivityKit
import Capacitor

/// Starts, updates and ends the navigation shown on the lock screen and in the Dynamic Island.
/// Called by app/platform/native.ts.
@objc(LiveActivityPlugin)
public class LiveActivityPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LiveActivityPlugin"
    public let jsName = "LiveActivity"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
    ]

    @objc func show(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { return call.unavailable("Needs iOS 16.2.") }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return call.unavailable("Turned off in Settings.") }
        let state = NavigationActivity.ContentState(
            way: call.getString("way") ?? "straight",
            far: call.getString("far") ?? "",
            now: call.getString("now") ?? "",
            next: call.getString("next") ?? "",
            arrival: call.getString("arrival") ?? "",
            minutes: call.getInt("minutes") ?? 0
        )
        let destination = call.getString("destination") ?? ""
        let content = ActivityContent(state: state, staleDate: Date().addingTimeInterval(10 * 60))
        Task {
            if let current = Activity<NavigationActivity>.activities.first, current.attributes.destination == destination {
                await current.update(content)
            } else {
                for old in Activity<NavigationActivity>.activities { await old.end(nil, dismissalPolicy: .immediate) }
                do {
                    _ = try Activity.request(attributes: NavigationActivity(destination: destination), content: content)
                } catch {
                    return call.reject(error.localizedDescription)
                }
            }
            call.resolve()
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { return call.resolve() }
        Task {
            for activity in Activity<NavigationActivity>.activities { await activity.end(nil, dismissalPolicy: .immediate) }
            call.resolve()
        }
    }
}
