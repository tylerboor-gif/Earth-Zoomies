import UIKit
import WebKit

/// Shows the game full screen and does for it what a web page cannot: taps you can feel, the share sheet,
/// the keychain, and a fresh start when iOS closes the page for using too much memory.
final class GameViewController: UIViewController {
    private lazy var server = GameServer(folder: Bundle.main.bundleURL.appendingPathComponent("game"))
    private var web: WKWebView?
    private var closures = 0
    private var graphicsLost = false
    private let light = UIImpactFeedbackGenerator(style: .light)
    private let heavy = UIImpactFeedbackGenerator(style: .heavy)

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    // The first swipe from an edge belongs to the game: thumbs rest there.
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 7 / 255, green: 11 / 255, blue: 18 / 255, alpha: 1)
        open()
    }

    /// Back from the home screen or another app.
    func wake() {
        guard web != nil else { return }
        do { try server.start() } catch { explain(error) }
    }

    private func open() {
        do { try server.start() } catch { return explain(error) }
        web?.removeFromSuperview()

        let settings = WKWebViewConfiguration()
        settings.allowsInlineMediaPlayback = true
        settings.mediaTypesRequiringUserActionForPlayback = []
        settings.userContentController.addUserScript(WKUserScript(source: introduction, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        // Held weakly: the web view would otherwise keep this screen alive for ever.
        settings.userContentController.addScriptMessageHandler(Messages(self), contentWorld: .page, name: "zoomies")

        let web = WKWebView(frame: view.bounds, configuration: settings)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        web.navigationDelegate = self
        web.uiDelegate = self
        #if DEBUG
        if #available(iOS 16.4, *) { web.isInspectable = true }
        #endif
        view.addSubview(web)
        self.web = web
        web.load(URLRequest(url: server.address))
        #if DEBUG
        rehearse()
        #endif
    }

    #if DEBUG
    /// For simulate.sh, where no thumb can press Play: starts the first drop and tells the log how it goes.
    private func rehearse() {
        guard let wait = ProcessInfo.processInfo.environment["PLAY_AFTER"].flatMap(Double.init) else { return }
        let errors = "window.oops ??= (addEventListener('error', e => oops.push(e.message)), addEventListener('unhandledrejection', e => oops.push(String(e.reason))), addEventListener('webglcontextlost', e => oops.unshift('GRAPHICS LOST ' + e.statusMessage + ' ' + (e.target.id || e.target.className) + ' at ' + Math.round(performance.now() / 1000) + ' s ' + document.body.dataset.state), true), addEventListener('visibilitychange', () => oops.push('hidden ' + document.hidden)), []); "
        let state = errors + "[document.body.dataset.state, document.querySelector('#load-status').textContent, document.querySelector('#flight-mode').textContent, document.querySelector('#altitude').textContent, document.querySelector('.frame-rate')?.textContent, document.querySelector('.cesium-widget-errorPanel-message')?.innerText.slice(0, 300) ?? '', [...oops.slice(0, 3), '#', oops.slice(-2)].join('; ').replaceAll('\\n', ' ').slice(0, 500)].join(' | ')"
        Timer.scheduledTimer(withTimeInterval: 10, repeats: true) { [weak self] _ in
            self?.web?.evaluateJavaScript(state) { found, error in
                NSLog("GAME %@ closures %d", "\(found ?? error ?? "nothing")", self?.closures ?? -1)
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in
            self?.web?.evaluateJavaScript("document.querySelector('#frame-rate').click(); document.querySelector('#play').click()")
        }
    }
    #endif

    /// What the game may want to know about the phone before it starts.
    private var introduction: String {
        let about: [String: Any] = [
            "platform": "ios",
            "memory": Int((Double(ProcessInfo.processInfo.physicalMemory) / 1_073_741_824).rounded()),
            "closures": closures,
            "graphicsLost": graphicsLost,
        ]
        let data = (try? JSONSerialization.data(withJSONObject: about)) ?? Data("{}".utf8)
        return "window.EarthZoomiesApp = \(String(decoding: data, as: UTF8.self))"
    }

    fileprivate func receive(_ name: String, _ value: Any?) -> (Any?, String?) {
        switch name {
        case "tap": (value as? String == "heavy" ? heavy : light).impactOccurred()
        case "playing": UIApplication.shared.isIdleTimerDisabled = value as? Bool ?? false
        case "share": share(value as? [String: String] ?? [:])
        case "graphics-lost": startOver(value as? String ?? "")
        case "key-load": return (KeyVault.load(), nil)
        case "key-save": return KeyVault.save(value as? String ?? "") ? (true, nil) : (nil, "The key could not be saved.")
        case "key-remove": return KeyVault.remove() ? (true, nil) : (nil, "The key could not be removed.")
        default: return (nil, "Unknown request")
        }
        return (true, nil)
    }

    /// iOS took the graphics away. The game can not go on, but it can start again and ask for less.
    private func startOver(_ reason: String) {
        guard closures < 3 else { return }
        closures += 1
        graphicsLost = true
        #if DEBUG
        NSLog("GAME graphics lost: %@", reason)
        #endif
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in self?.open() }
    }

    private func share(_ file: [String: String]) {
        guard let name = file["name"], let text = file["text"] else { return }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent((name as NSString).lastPathComponent)
        guard (try? text.write(to: url, atomically: true, encoding: .utf8)) != nil else { return }
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        present(sheet, animated: true)
    }

    private func explain(_ error: Error) {
        let alert = UIAlertController(title: "Earth Zoomies could not start", message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Try again", style: .default) { [weak self] _ in self?.open() })
        DispatchQueue.main.async { self.present(alert, animated: true) }
    }

    private func isOurs(_ url: URL) -> Bool {
        url.host == server.address.host && url.port == server.address.port || ["about", "blob", "data"].contains(url.scheme ?? "")
    }
}

extension GameViewController: WKNavigationDelegate, WKUIDelegate {
    // Map credits and Google's pages open in Safari, never over the game.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, action.targetFrame?.isMainFrame ?? true, !isOurs(url) else { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        if action.navigationType == .linkActivated { UIApplication.shared.open(url) }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, !isOurs(url) { UIApplication.shared.open(url) }
        return nil
    }

    /// iOS closes a page that uses too much memory, but gives no reason. Start again, and tell the game so that it asks
    /// for less. A page that went while the app was out of sight says nothing about the game.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        graphicsLost = false
        if UIApplication.shared.applicationState != .background { closures += 1 }
        open()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        explain(error)
    }
}

private final class Messages: NSObject, WKScriptMessageHandlerWithReply {
    private weak var game: GameViewController?

    init(_ game: GameViewController) {
        self.game = game
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let body = message.body as? [String: Any], let name = body["name"] as? String, let game else {
            return replyHandler(nil, "Unknown request")
        }
        let (answer, problem) = game.receive(name, body["value"])
        replyHandler(answer, problem)
    }
}
