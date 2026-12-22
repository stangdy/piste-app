import Capacitor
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
        bridge?.registerPluginInstance(LiveActivityPlugin())
        bridge?.registerPluginInstance(SearchSheetPlugin())
        bridge?.registerPluginInstance(CardPanelPlugin())
    }
}
