// Adds the "send a file" handler to the iPad app's AppDelegate.swift
// (Capacitor's template). The web app posts a file to a "shareFile" message
// handler (Settings → Diagnostics → Email report: the report as a PDF). When
// Mail is set up, Mail opens ready to send: the file attached, the subject,
// a short text and the address given; otherwise the share sheet opens (Gmail,
// Files, AirDrop…). Nothing is sent without the person tapping Send.
export function addShareFile(source) {
  if (source.includes('CloudPanelsShareFile')) return source;
  const launch = /(didFinishLaunchingWithOptions[^{]*\{)/;
  if (!launch.test(source)) throw new Error('AppDelegate.swift: application(_:didFinishLaunchingWithOptions:) was not found.');
  let result = source.replace(launch, '$1\n        CloudPanelsShareFile.shared.start()');
  for (const module of ['WebKit', 'MessageUI']) if (!new RegExp(`^import ${module}$`, 'm').test(result)) result = `import ${module}\n${result}`;
  return result + SWIFT;
}

const SWIFT = `
// CloudPanels: lets the web app hand a file to Mail, ready to send, or to the share sheet.
@MainActor
final class CloudPanelsShareFile: NSObject, WKScriptMessageHandler, @preconcurrency MFMailComposeViewControllerDelegate {
    static let shared = CloudPanelsShareFile()
    private var attached = false
    private var attempts = 0

    func start() {
        NotificationCenter.default.addObserver(self, selector: #selector(attach), name: UIApplication.didBecomeActiveNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(attach), name: UIScene.didActivateNotification, object: nil)
        retry()
    }

    // The web view exists only once the app's window is on screen.
    @objc private func retry() {
        attach()
        guard !attached, attempts < 60 else { return }
        attempts += 1
        perform(#selector(retry), with: nil, afterDelay: 0.5)
    }

    @objc private func attach() {
        guard !attached else { return }
        for scene in UIApplication.shared.connectedScenes {
            guard let windowScene = scene as? UIWindowScene else { continue }
            for window in windowScene.windows {
                guard let controller = CloudPanelsShareFile.bridgeController(in: window.rootViewController),
                      let webView = controller.bridge?.webView else { continue }
                webView.configuration.userContentController.add(self, name: "shareFile")
                attached = true
                return
            }
        }
    }

    private static func bridgeController(in controller: UIViewController?) -> CAPBridgeViewController? {
        guard let controller = controller else { return nil }
        if let bridge = controller as? CAPBridgeViewController { return bridge }
        for child in controller.children {
            if let found = bridgeController(in: child) { return found }
        }
        return bridgeController(in: controller.presentedViewController)
    }

    // What is on screen at the top, to show Mail or the share sheet over it.
    private static func topController() -> UIViewController? {
        for scene in UIApplication.shared.connectedScenes {
            guard let windowScene = scene as? UIWindowScene, windowScene.activationState == .foregroundActive || windowScene.activationState == .foregroundInactive else { continue }
            let windows = windowScene.windows
            guard let window = windows.first(where: { $0.isKeyWindow }) ?? windows.first else { continue }
            var top = window.rootViewController
            while let presented = top?.presentedViewController { top = presented }
            if let top = top { return top }
        }
        return nil
    }

    // A plain file name: no folders, nothing odd.
    private static func safeName(_ name: String) -> String {
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-_. "))
        let cleaned = String(name.unicodeScalars.map { allowed.contains($0) ? Character($0) : "-" }).trimmingCharacters(in: CharacterSet(charactersIn: ". "))
        return cleaned.isEmpty ? "CloudPanels.pdf" : String(cleaned.prefix(120))
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let encoded = body["data"] as? String,
              let data = Data(base64Encoded: encoded), !data.isEmpty, data.count <= 20_000_000,
              let presenter = CloudPanelsShareFile.topController() else { return }
        let name = CloudPanelsShareFile.safeName((body["name"] as? String) ?? "CloudPanels.pdf")
        let mime = (body["mime"] as? String) ?? "application/pdf"
        let subject = String(((body["subject"] as? String) ?? "").prefix(200))
        let text = String(((body["text"] as? String) ?? "").prefix(2000))
        let recipients = ((body["to"] as? [String]) ?? []).filter { $0.contains("@") && $0.count <= 254 }
        let wantsMail = (body["mail"] as? Bool) ?? true
        if wantsMail && MFMailComposeViewController.canSendMail() {
            let mail = MFMailComposeViewController()
            mail.mailComposeDelegate = self
            mail.setSubject(subject)
            mail.setToRecipients(recipients)
            mail.setMessageBody(text, isHTML: false)
            mail.addAttachmentData(data, mimeType: mime, fileName: name)
            presenter.present(mail, animated: true)
            return
        }
        // No Mail account on this iPad: the share sheet, with the file as a file.
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("CloudPanelsShare", isDirectory: true)
        try? FileManager.default.removeItem(at: folder)
        let url = folder.appendingPathComponent(name)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: url, options: .atomic)
        } catch { return }
        let sheet = UIActivityViewController(activityItems: [CloudPanelsSharedFile(url: url, subject: subject)], applicationActivities: nil)
        if let popover = sheet.popoverPresentationController {
            popover.sourceView = presenter.view
            popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
            popover.permittedArrowDirections = []
        }
        presenter.present(sheet, animated: true)
    }

    func mailComposeController(_ controller: MFMailComposeViewController, didFinishWith result: MFMailComposeResult, error: Error?) {
        controller.dismiss(animated: true)
    }
}

// The file for the share sheet, with its subject (for e-mail apps). Only
// constants: the share sheet may ask for them from any thread.
final class CloudPanelsSharedFile: NSObject, UIActivityItemSource {
    let url: URL
    let subject: String
    init(url: URL, subject: String) {
        self.url = url
        self.subject = subject
    }
    func activityViewControllerPlaceholderItem(_ activityViewController: UIActivityViewController) -> Any { url }
    func activityViewController(_ activityViewController: UIActivityViewController, itemForActivityType activityType: UIActivity.ActivityType?) -> Any? { url }
    func activityViewController(_ activityViewController: UIActivityViewController, subjectForActivityType activityType: UIActivity.ActivityType?) -> String { subject }
}
`;
