// Adds to the iPad app's AppDelegate.swift (Capacitor's template) a helper that
// tells the web app when the app stops being in front (the app switcher, Control
// Center, a call) and when it is back: "cloudpanels-inactive" and
// "cloudpanels-active" events on window. A page in a web view is not told this
// itself, so the diagnostics' black box (app.js) could not tell a close from the
// app switcher from a freeze.
export function addAppState(source) {
  if (source.includes('CloudPanelsAppState')) return source;
  const launch = /(didFinishLaunchingWithOptions[^{]*\{)/;
  if (!launch.test(source)) throw new Error('AppDelegate.swift: application(_:didFinishLaunchingWithOptions:) was not found.');
  let result = source.replace(launch, '$1\n        CloudPanelsAppState.shared.start()');
  if (!/^import WebKit$/m.test(result)) result = `import WebKit\n${result}`;
  return result + SWIFT;
}

const SWIFT = `
// CloudPanels: tells the web app when the app leaves the front and when it is back.
@MainActor
final class CloudPanelsAppState: NSObject {
    static let shared = CloudPanelsAppState()

    func start() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(inactive), name: UIApplication.willResignActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(inactive), name: UIScene.willDeactivateNotification, object: nil)
        center.addObserver(self, selector: #selector(active), name: UIApplication.didBecomeActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(active), name: UIScene.didActivateNotification, object: nil)
    }

    @objc private func inactive() { tell("cloudpanels-inactive") }
    @objc private func active() { tell("cloudpanels-active") }

    private func tell(_ name: String) {
        for scene in UIApplication.shared.connectedScenes {
            guard let windowScene = scene as? UIWindowScene else { continue }
            for window in windowScene.windows {
                guard let webView = CloudPanelsAppState.webView(in: window.rootViewController) else { continue }
                webView.evaluateJavaScript("window.dispatchEvent(new Event('\\(name)'))", completionHandler: nil)
                return
            }
        }
    }

    private static func webView(in controller: UIViewController?) -> WKWebView? {
        guard let controller = controller else { return nil }
        if let bridge = controller as? CAPBridgeViewController { return bridge.bridge?.webView }
        for child in controller.children {
            if let found = webView(in: child) { return found }
        }
        return webView(in: controller.presentedViewController)
    }
}
`;
