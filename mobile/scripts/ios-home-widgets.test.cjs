const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = p => fs.readFileSync(path.resolve(__dirname,'..',p),'utf8');

test('four native widget kinds, public catalog only, no prices or authentication tokens', () => {
  const swift = read('widgets/CaliskanWidgets.swift');
  for(const kind of ['arrivals','flash','offers','orders']) assert.ok(swift.includes('catalogConfiguration(.'+kind+')'));
  assert.ok(swift.includes('/api/b2b/products?compact=1'));
  assert.ok(swift.includes('/api/public/homepage'));
  assert.ok(swift.includes('httpShouldSetCookies = false'));
  assert.ok(swift.includes('.privacySensitive()'));
  assert.ok(swift.includes('addingTimeInterval(60 * 60)'));
  assert.ok(!swift.includes('access_token'));
  assert.ok(!swift.includes('["price"]'));
});

test('summaries include paid orders only, exclude failed or cancelled orders', () => {
  const source = read('lib/ios-home-widgets.ts');
  const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
  const exports = {};
  const requireStub = name => {
    if(name==='react-native') return {Platform:{OS:'web'},NativeModules:{}};
    if(name==='@react-native-async-storage/async-storage') return {};
    if(name==='./api') return {rmaApi:{}};
    throw Error(name);
  };
  new Function('require','exports',js)(requireStub,exports);
  const items = [
    {status:'preparing',payment_status:'paid'},
    {status:'processing',payment_status:'success'},
    {status:'shipped',payment_status:'bank_confirmed'},
    {status:'delivered',payment_status:'paid'},
    {status:'completed',payment_status:'completed'},
    {status:'preparing',payment_status:'pending'},
    {status:'cancelled',payment_status:'paid'},
    {status:'payment_failed',payment_status:'failure'},
    {status:'paid'},
  ];
  assert.deepEqual(exports.summarizeWidgetOrders(items),{preparing:3,shipped:1,delivered:2});
});

test('native embedding, authorization guard and account reset',()=>{
  const script=read('scripts/install-ios-widgets.rb');
  assert.ok(script.includes('host.add_dependency(target)'));
  assert.ok(script.includes('com.apple.security.application-groups'));
  assert.ok(script.includes('APPLICATION_EXTENSION_API_ONLY'));
  const config=read('widgets/Info.plist');
  assert.ok(config.includes('com.apple.widgetkit-extension'));
  const route=read('app/widget-entry.tsx');
  assert.ok(route.includes('session.user.mustChangePassword'));
  const auth=read('contexts/AuthContext.tsx');
  assert.ok(auth.includes('await clearOrderWidget()'));
  assert.ok(read('app/settings.tsx').includes('Sipariş özetini göster'));
});
