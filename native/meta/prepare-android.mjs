// Android is generated/ignored in this repository. Reapply only our narrow additions.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
if (process.env.CAPACITOR_PLATFORM_NAME && process.env.CAPACITOR_PLATFORM_NAME !== 'android') process.exit(0);
const root = resolve(process.argv[2] || 'android/app');
const dir = 'src/main/java/com/FayaFlex/App';
function patch(file, edits) {
  const path = resolve(root, file);
  let text = readFileSync(path, 'utf8');
  for (const [anchor, replacement] of edits) {
    if (text.includes(replacement)) continue;
    if (text.split(anchor).length !== 2) throw Error(`Check ${file}: expected one ${anchor}`);
    text = text.replace(anchor, () => replacement);
  }
  writeFileSync(path, text);
}
patch('build.gradle', [
  ['defaultConfig {', `defaultConfig {
        def metaToken = System.getenv('META_CLIENT_TOKEN')?.trim() ?: ''
        if (metaToken && !(metaToken ==~ /[a-zA-Z0-9_-]{16,128}/)) throw new GradleException('Invalid Meta client token format')
        if (!metaToken) logger.warn('Meta measurement disabled: missing client token')
        resValue 'string', 'fx_meta_token', metaToken
        resValue 'string', 'fx_meta_id', '2985151091854161'`],
  ['dependencies {', `dependencies {
    implementation 'com.facebook.android:facebook-core:18.0.3'`],
]);
patch('src/main/AndroidManifest.xml', [
  ['<manifest xmlns:android=', '<manifest xmlns:tools="http://schemas.android.com/tools" xmlns:android='],
  ['<application\n', `${['com.google.android.gms.permission.AD_ID', ...['ATTRIBUTION','AD_ID','CUSTOM_AUDIENCE','TOPICS'].map(v=>'android.permission.ACCESS_ADSERVICES_'+v)].map(name=>`<uses-permission android:name="${name}" tools:node="remove" />`).join('\n    ')}
    <application\n`],
  ['<activity\n            android:configChanges=', `<provider android:name="com.facebook.internal.FacebookInitProvider" tools:node="remove" />
        <meta-data android:name="com.facebook.sdk.ApplicationId" android:value="@string/fx_meta_id" />
        <meta-data android:name="com.facebook.sdk.ClientToken" android:value="@string/fx_meta_token" />
        <meta-data android:name="com.facebook.sdk.AutoInitEnabled" android:value="false" />
        <meta-data android:name="com.facebook.sdk.AutoLogAppEventsEnabled" android:value="false" />
        <meta-data android:name="com.facebook.sdk.AdvertiserIDCollectionEnabled" android:value="false" />
        <activity\n            android:configChanges=`],
]);
patch(`${dir}/MainActivity.java`, [['super.onCreate(savedInstanceState);',`registerPlugin(MetaMeasurementPlugin.class);
        super.onCreate(savedInstanceState);`]]);
copyFileSync(new URL('./MetaMeasurementPlugin.java',import.meta.url),resolve(root,dir,'MetaMeasurementPlugin.java'));
