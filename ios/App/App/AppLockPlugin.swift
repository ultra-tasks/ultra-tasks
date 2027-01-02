import Capacitor
import LocalAuthentication
import UIKit

/// The system half of the app lock (`app-lock.service.ts`): confirms the person and
/// keeps the tasks out of the app switcher. It neither reads nor protects stored data.
@objc(AppLockPlugin)
public class AppLockPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppLockPlugin"
    public let jsName = "AppLock"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getSupport", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "verify", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setPreviewHidden", returnType: CAPPluginReturnPromise)
    ]
    private var context: LAContext?
    private var isPreviewHidden = false
    private var cover: UIView?

    override public func load() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(didEnterBackground),
                           name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(willEnterForeground),
                           name: UIApplication.willEnterForegroundNotification, object: nil)
    }

    @objc func getSupport(_ call: CAPPluginCall) {
        let context = LAContext()
        let isReady = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        // Known only after the call above.
        let method: String
        switch context.biometryType {
        case .faceID: method = "faceId"
        case .touchID: method = "touchId"
        default: method = "biometrics"
        }
        call.resolve(["support": ["method": method, "isReady": isReady]])
    }

    /// Face ID or Touch ID, with the device passcode as the way in when they don't work.
    @objc func verify(_ call: CAPPluginCall) {
        guard let reason = call.getString("reason"), !reason.isEmpty else {
            call.reject("reason is required")
            return
        }
        DispatchQueue.main.async {
            // A prompt that got lost makes way for the new one.
            self.context?.invalidate()
            let context = LAContext()
            self.context = context
            context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { success, error in
                call.resolve(["result": success ? "verified" : Self.result(of: error)])
            }
        }
    }

    private static func result(of error: Error?) -> String {
        switch (error as? LAError)?.code {
        case .passcodeNotSet:
            return "unavailable"
        case .authenticationFailed, .userCancel, .userFallback, .systemCancel, .appCancel,
             .invalidContext, .biometryLockout, .notInteractive:
            return "canceled"
        default:
            return "error"
        }
    }

    @objc func setPreviewHidden(_ call: CAPPluginCall) {
        let isHidden = call.getBool("isHidden") ?? false
        DispatchQueue.main.async {
            self.isPreviewHidden = isHidden
            call.resolve()
        }
    }

    // iOS takes the app switcher's picture right after this, before the page can redraw.
    @objc private func didEnterBackground() {
        guard isPreviewHidden, cover == nil, let window = bridge?.viewController?.view.window else { return }
        let cover = UIView(frame: window.bounds)
        cover.backgroundColor = .systemBackground
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        window.addSubview(cover)
        self.cover = cover
    }

    @objc private func willEnterForeground() {
        guard let cover = cover else { return }
        self.cover = nil
        // The page needs a moment to draw its own lock screen.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { cover.removeFromSuperview() }
    }
}
