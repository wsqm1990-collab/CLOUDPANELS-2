import test from 'node:test';
import assert from 'node:assert/strict';
import { addShareFile } from '../native/share-file-swift.mjs';
import { addKeepAwake } from '../native/keep-awake-swift.mjs';

const TEMPLATE = `import UIKit
import Capacitor

@main
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }
}
`;

test('the iPad app delegate starts the send-a-file handler at launch, once', () => {
  const patched = addShareFile(TEMPLATE);
  assert.match(patched, /^import MessageUI\nimport WebKit\nimport UIKit\n/);
  assert.match(patched, /-> Bool \{\n {8}CloudPanelsShareFile\.shared\.start\(\)\n/);
  assert.match(patched, /@MainActor\nfinal class CloudPanelsShareFile: NSObject, WKScriptMessageHandler, @preconcurrency MFMailComposeViewControllerDelegate/);
  assert.match(patched, /constants: the share sheet may ask for them from any thread\.\nfinal class CloudPanelsSharedFile: NSObject, UIActivityItemSource/, 'the share item is not tied to the main thread');
  assert.match(patched, /userContentController\.add\(self, name: "shareFile"\)/);
  // Mail when it is set up (file, subject, text, address), the share sheet otherwise (shown as a popover on the iPad).
  assert.match(patched, /MFMailComposeViewController\.canSendMail\(\)/);
  assert.match(patched, /mail\.addAttachmentData\(data, mimeType: mime, fileName: name\)/);
  assert.match(patched, /mail\.setToRecipients\(recipients\)/);
  assert.match(patched, /controller\.dismiss\(animated: true\)/);
  assert.match(patched, /UIActivityViewController\(activityItems:/);
  assert.match(patched, /popover\.sourceView = presenter\.view/);
  assert.equal(addShareFile(patched), patched, 'patching twice changes nothing');
  assert.equal((patched.match(/\{/g) || []).length, (patched.match(/\}/g) || []).length, 'Swift braces stay balanced');
});

test('with the keep-awake handler too: both start, each import once', () => {
  const both = addShareFile(addKeepAwake(TEMPLATE));
  assert.equal(both.split('CloudPanelsKeepAwake.shared.start()').length, 2);
  assert.equal(both.split('CloudPanelsShareFile.shared.start()').length, 2);
  assert.equal(both.match(/^import WebKit$/gm).length, 1);
  assert.equal(both.match(/^import MessageUI$/gm).length, 1);
  assert.ok(both.includes('return true'));
  assert.equal((both.match(/\{/g) || []).length, (both.match(/\}/g) || []).length);
});

test('a template without the launch method is reported instead of silently skipped', () => {
  assert.throws(() => addShareFile('import UIKit\nclass AppDelegate {}\n'), /didFinishLaunchingWithOptions/);
});
