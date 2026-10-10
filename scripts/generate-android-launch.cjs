const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

// Android's splash API expects a 288dp canvas with artwork inside 192dp.
// Keep this separate from generate-splash.cjs, which also changes iOS assets.
async function main() {
  const root = path.join(__dirname, '..');
  const source = path.join(root, 'attached_assets', 'FayaFlex_AppIcon_v2_Flame_1772396089031.png');
  const resources = path.join(root, 'android/app/src/main/res');
  const stylesPath = path.join(resources, 'values/styles.xml');
  const colorsPath = path.join(resources, 'values/colors.xml');
  let styles = fs.readFileSync(stylesPath, 'utf8');
  let colors = fs.readFileSync(colorsPath, 'utf8');
  const launchTheme = /<style\b[^>]*name="AppTheme\.NoActionBarLaunch"[^>]*>[\s\S]*?<\/style>/;
  if (!launchTheme.test(styles) || !colors.includes('</resources>')) {
    throw new Error('Expected Android launch theme/resources not found. No files changed.');
  }
  styles = styles.replace(launchTheme, block => {
    for (const [name, value] of [
      ['windowSplashScreenBackground', '@color/fayaflexSplashGreen'],
      ['windowSplashScreenAnimatedIcon', '@drawable/fayaflex_splash_logo'],
    ]) {
      const item = new RegExp(`<item\\s+name="${name}"[^>]*>[\\s\\S]*?<\\/item>`);
      const replacement = `<item name="${name}">${value}</item>`;
      block = item.test(block) ? block.replace(item, replacement) : block.replace('</style>', `    ${replacement}\n    </style>`);
    }
    return block;
  });
  const green = '<color name="fayaflexSplashGreen">#08AE7D</color>';
  const existingColor = /<color\s+name="fayaflexSplashGreen"[^>]*>[\s\S]*?<\/color>/;
  colors = existingColor.test(colors)
    ? colors.replace(existingColor, green)
    : colors.replace('</resources>', `    ${green}\n</resources>`);
  const destination = path.join(resources, 'drawable-mdpi');
  fs.mkdirSync(destination, { recursive: true });
  await sharp(source)
    .resize(192, 192)
    .extend({ top: 48, bottom: 48, left: 48, right: 48, background: '#00000000' })
    .png()
    .toFile(path.join(destination, 'fayaflex_splash_logo.png'));
  fs.mkdirSync(path.join(resources, 'drawable'), { recursive: true });
  fs.writeFileSync(path.join(resources, 'drawable/fayaflex_launch.xml'), `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:drawable="@color/fayaflexSplashGreen" />
    <item>
        <bitmap android:src="@drawable/fayaflex_splash_logo" android:gravity="center" />
    </item>
</layer-list>
`);
  fs.writeFileSync(stylesPath, styles);
  fs.writeFileSync(colorsPath, colors);
  console.log('Android FX splash configured with green #08AE7D. iOS is unchanged.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
