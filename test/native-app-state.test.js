import test from 'node:test';
import assert from 'node:assert/strict';
import { addAppState } from '../native/app-state-swift.mjs';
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

test('the iPad app tells the web app when it leaves the front and comes back', () => {
  const patched = addAppState(TEMPLATE);
  assert.match(patched, /^import WebKit\nimport UIKit\n/);
  assert.match(patched, /-> Bool \{\n {8}CloudPanelsAppState\.shared\.start\(\)\n/);
  assert.match(patched, /UIApplication\.willResignActiveNotification/);
  assert.match(patched, /UIScene\.willDeactivateNotification/);
  assert.match(patched, /UIApplication\.didBecomeActiveNotification/);
  assert.match(patched, /tell\("cloudpanels-inactive"\)/);
  assert.match(patched, /tell\("cloudpanels-active"\)/);
  assert.ok(patched.includes(`webView.evaluateJavaScript("window.dispatchEvent(new Event('\\(name)'))", completionHandler: nil)`), 'the event, named in Swift');
  assert.equal(addAppState(patched), patched, 'patching twice changes nothing');
  assert.equal((patched.match(/\{/g) || []).length, (patched.match(/\}/g) || []).length, 'Swift braces stay balanced');
  assert.throws(() => addAppState('import UIKit\nclass AppDelegate {}\n'), /didFinishLaunchingWithOptions/);
});

test('all three additions together: each starts once, each import once', () => {
  const all = addAppState(addShareFile(addKeepAwake(TEMPLATE)));
  for (const helper of ['CloudPanelsKeepAwake', 'CloudPanelsShareFile', 'CloudPanelsAppState']) assert.equal(all.split(`${helper}.shared.start()`).length, 2, helper);
  assert.equal(all.match(/^import WebKit$/gm).length, 1);
  assert.equal(all.match(/^import MessageUI$/gm).length, 1);
  assert.equal((all.match(/\{/g) || []).length, (all.match(/\}/g) || []).length);
});
