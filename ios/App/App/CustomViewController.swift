import UIKit
import Capacitor
import WebKit

class CustomViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(WebDavHttpPlugin())
        bridge?.registerPluginInstance(StoreReviewPlugin())
        bridge?.registerPluginInstance(ShareInboxPlugin())
        bridge?.registerPluginInstance(AppLockPlugin())
        bridge?.registerPluginInstance(HapticFeedbackPlugin())
        let account = NativeAccountPlugin()
        bridge?.registerPluginInstance(account)
        // Only the bundled main frame can claim the Keychain reader, before plugins start.
        // A new document gets a new closure even if WebKit kept the native bridge alive.
        let script = """
        if (location.protocol === 'capacitor:' && location.host === 'localhost') {
          const capability = '\(account.restoreCapability)';
          let available = true;
          Object.defineProperty(window, 'consumeIosAccountRestore', {value: () => {
            if (!available) return;
            available = false;
            const call = window.Capacitor.nativePromise.bind(window.Capacitor);
            return async () => (await call('NativeAccount', 'command', {
              method: 'restore-session', input: { capability }
            })).session;
          }});
        }
        """
        webView?.configuration.userContentController.addUserScript(
            WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }
}
