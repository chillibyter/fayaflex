const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const out = __dirname;
const root = path.resolve(out, '../..');
const image = fs.readFileSync(path.join(root, 'attached_assets/generated_images/fayaflex-october-social-hero.png')).toString('base64');
const logo = fs.readFileSync(path.join(root, 'client/public/fayaflex-logo.png')).toString('base64');
const bold = fs.readFileSync('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf').toString('base64');
const regular = fs.readFileSync('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf').toString('base64');
const mono = fs.readFileSync('/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf').toString('base64');
const challenge = 'https://ultimatefitnesschallenge.com/global-challenges/146c2824-b499-4d5c-bcb0-dde9a6d785db';
const site = 'https://ultimatefitnesschallenge.com';
const apple = 'https://apps.apple.com/us/app/fayaflex/id6757204288';
const google = 'https://play.google.com/store/apps/details?id=com.FayaFlex.App';
const img = `data:image/png;base64,${image}`;
const icon = `data:image/png;base64,${logo}`;

const fontCSS = `@font-face{font-family:FFDisplay;src:url(data:font/ttf;base64,${bold}) format('truetype');font-weight:800}
@font-face{font-family:FFText;src:url(data:font/ttf;base64,${regular}) format('truetype')}
@font-face{font-family:FFMono;src:url(data:font/ttf;base64,${mono}) format('truetype')}
`;
const baseCSS = `*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden}body{font-family:FFText,sans-serif;background:#0b2219;color:#f4f8f2;-webkit-font-smoothing:antialiased}.art{position:relative;overflow:hidden;width:100%;height:100%;isolation:isolate;background:#0b2219}.photo{position:absolute;background-image:url("${img}");background-size:cover;background-position:center}.brand{display:flex;align-items:center;gap:13px}.brand img{width:52px;height:52px;object-fit:cover;border-radius:11px}.brand-name{font-family:FFDisplay;font-size:25px;letter-spacing:-1.4px;line-height:1}.brand-tag{font-family:FFMono;font-size:9px;letter-spacing:1.1px;color:#78e9b4;margin-top:6px}.label{font-family:FFMono;font-size:14px;letter-spacing:1.45px;font-weight:400;text-transform:uppercase;color:#7ce8ac}.title{font-family:FFDisplay;font-weight:800;letter-spacing:-.085em;line-height:.99;margin:0}.title em{font-style:normal;color:#77e7aa}.date{font-family:FFMono;font-size:16px;letter-spacing:.25px}.rule{height:1px;background:rgba(220,255,224,.28)}.prizes{font-family:FFDisplay;font-weight:800;letter-spacing:-.055em}.condition{font-family:FFText;line-height:1.35;color:#e4f4e6}.condition strong{color:#fff;font-family:FFDisplay}.slice{position:absolute;background:#ffb62e;transform:skewX(-19deg)}.bottom-code{font-family:FFMono;font-size:11px;letter-spacing:1.7px;color:#87bfa3}.number{font-family:FFMono;color:#ffb62e;letter-spacing:1px}.topline{position:absolute;height:5px;background:#ffb62e;left:0;right:0;top:0}`;

const formats = {
  facebook: {
    w:1200,h:630,
    content:`<div class="art fb">
      <div class="photo"></div><div class="shade"></div><div class="topline"></div>
      <div class="brand"><img src="${icon}" alt=""><div><div class="brand-name">FayaFlex</div><div class="brand-tag">TRACK. COMPETE. ACHIEVE.</div></div></div>
      <div class="copy"><div class="label">OCTOBER / 14-DAY CHALLENGE</div><h1 class="title">Team up.<br><em>Or go solo.</em></h1><div class="date">01—14 OCT 2026 <span>/</span> ENTER BY 06 OCT · SAST</div></div>
      <div class="footer"><div class="prize-grid"><div><small>TEAM PRIZE</small><div class="prizes">R2,000</div></div><div class="vert"></div><div><small>INDIVIDUAL PRIZE</small><div class="prizes">R1,000</div></div></div><div class="condition">Prizes unlock with <strong>at least 20 active members</strong><br>during the 14 days.</div></div>
      <div class="issue">THE OCTOBER EDITION&nbsp; / &nbsp;FAYAFLEX</div>
    </div>`,
    css:`.fb .photo{left:572px;top:0;width:628px;height:490px;background-position:55% 47%}.fb .shade{position:absolute;inset:0 0 140px;background:linear-gradient(90deg,#0b2219 0%,#0b2219 41%,rgba(11,34,25,.82) 50%,transparent 72%)}.fb .brand{position:absolute;top:35px;left:55px}.fb .copy{position:absolute;top:152px;left:55px}.fb .title{font-size:70px;margin:27px 0 30px}.fb .date{font-size:14px;color:#e5f4e8}.fb .date span{color:#ffb62e;padding:0 6px}.fb .footer{position:absolute;bottom:0;width:100%;height:140px;background:#15803d;border-top:5px solid #ffb62e;display:flex;align-items:center;padding:17px 55px;gap:48px}.fb .prize-grid{display:flex;gap:31px;align-items:center;min-width:555px}.fb .prize-grid small{font-family:FFMono;font-size:10px;letter-spacing:1.3px;color:#c6ffda}.fb .prizes{font-size:46px;line-height:1.1;margin-top:6px}.fb .vert{height:75px;width:1px;background:#8cdbaa}.fb .condition{font-size:17px;max-width:445px}.fb .issue{position:absolute;top:457px;right:36px;font-family:FFMono;font-size:10px;letter-spacing:1.3px;color:#fff;padding:8px 11px;background:rgba(11,34,25,.8)}` 
  },
  instagram: {
    w:1080,h:1350,
    content:`<div class="art ig"><div class="topline"></div>
      <div class="head"><div class="brand"><img src="${icon}" alt=""><div><div class="brand-name">FayaFlex</div><div class="brand-tag">TRACK. COMPETE. ACHIEVE.</div></div></div><div class="edition">OCTOBER<br>2026 / 01</div></div>
      <div class="intro"><div class="label">OCTOBER 14-DAY CHALLENGE</div><h1 class="title">Team up.<br><em>Or go solo.</em></h1></div>
      <div class="photo"></div><div class="photo-gradient"></div><div class="image-caption">01—14 OCTOBER <span>·</span> ENTER BY 06 OCT SAST</div>
      <div class="footer"><div class="footer-label">THE CHALLENGE IS ON <span>↗</span></div><div class="prize-row"><div><small>TEAM PRIZE</small><div class="prizes">R2,000</div></div><div class="plus">/</div><div><small>INDIVIDUAL PRIZE</small><div class="prizes">R1,000</div></div></div><div class="rule"></div><div class="condition">Prizes unlock with <strong>at least 20 active members</strong><br>during the 14 days.</div><div class="bottom-code">JOIN YOUR TEAM. OR JOIN AS AN INDIVIDUAL.</div></div>
    </div>`,
    css:`.ig{background:#0b2219}.ig .head{position:absolute;top:39px;left:62px;right:62px;display:flex;justify-content:space-between;align-items:center}.ig .brand img{width:60px;height:60px}.ig .brand-name{font-size:28px}.ig .edition{font-family:FFMono;text-align:right;font-size:11px;line-height:1.65;letter-spacing:1.3px;color:#8cc5a6}.ig .intro{position:absolute;top:137px;left:62px}.ig .intro .label{font-size:14px}.ig .title{font-size:91px;margin-top:24px}.ig .photo{top:390px;left:0;right:0;height:590px;background-position:center 12%}.ig .photo-gradient{position:absolute;top:710px;left:0;right:0;height:270px;background:linear-gradient(transparent,rgba(11,34,25,.85))}.ig .image-caption{position:absolute;top:925px;left:62px;font-family:FFMono;font-size:17px;letter-spacing:.3px}.ig .image-caption span{color:#ffb62e}.ig .footer{position:absolute;top:980px;bottom:0;left:0;right:0;background:#15803d;border-top:5px solid #ffb62e;padding:25px 62px}.ig .footer-label{font-family:FFMono;letter-spacing:1.5px;font-size:12px;color:#c4f9d4;display:flex;justify-content:space-between}.ig .footer-label span{font-size:21px;line-height:0}.ig .prize-row{display:flex;gap:40px;align-items:end;margin:18px 0 16px}.ig .prize-row small{font-family:FFMono;letter-spacing:1.1px;font-size:11px;color:#c6ffda}.ig .prizes{font-size:65px;line-height:1.1;margin-top:3px}.ig .plus{font-family:FFMono;font-size:27px;color:#a8edc0;padding-bottom:13px}.ig .condition{font-size:20px;margin-top:14px}.ig .bottom-code{margin-top:13px;font-size:11px;color:#c5f2d4}`
  },
  twitter: {
    w:1200,h:675,
    content:`<div class="art x"><div class="photo"></div><div class="shade"></div><div class="topline"></div>
      <div class="brand"><img src="${icon}" alt=""><div><div class="brand-name">FayaFlex</div><div class="brand-tag">TRACK. COMPETE. ACHIEVE.</div></div></div>
      <div class="main"><div class="label">OCTOBER 14-DAY CHALLENGE</div><h1 class="title">Team up.<br><em>Or go solo.</em></h1><div class="date">01—14 OCT 2026</div><div class="enter">ENTER BY 06 OCT · SAST</div></div>
      <div class="foot"><div class="amounts"><div><small>TEAM PRIZE</small><strong>R2,000</strong></div><div><small>INDIVIDUAL PRIZE</small><strong>R1,000</strong></div></div><div class="condition">Prizes unlock with <strong>at least 20 active members</strong><br>during the 14 days.</div></div>
      <div class="index">FF / OCT. 2026</div>
    </div>`,
    css:`.x .photo{top:0;right:0;width:650px;height:530px;background-position:center 48%}.x .shade{position:absolute;top:0;left:0;right:0;height:530px;background:linear-gradient(90deg,#0b2219 0%,#0b2219 40%,rgba(11,34,25,.91) 47%,transparent 72%)}.x .brand{position:absolute;top:32px;left:54px}.x .main{position:absolute;top:146px;left:54px}.x .title{font-size:78px;margin:25px 0 27px}.x .date{font-size:20px;color:#fff}.x .enter{font-family:FFMono;font-size:12px;color:#7ce8ac;margin-top:12px;letter-spacing:1px}.x .foot{position:absolute;bottom:0;left:0;right:0;height:145px;background:#15803d;border-top:5px solid #ffb62e;padding:23px 54px;display:flex;align-items:center;gap:60px}.x .amounts{display:flex;gap:42px}.x .amounts>div{display:flex;flex-direction:column;gap:5px}.x .amounts small{font-family:FFMono;font-size:10px;letter-spacing:1.3px;color:#c6ffda}.x .amounts strong{font-family:FFDisplay;font-size:43px;letter-spacing:-.055em}.x .condition{font-size:17px}.x .index{position:absolute;right:29px;top:493px;font-family:FFMono;font-size:10px;letter-spacing:1.2px;padding:7px 10px;background:#0b2219}`
  },
  'instagram-story': {
    w:1080,h:1920,
    content:`<div class="art story"><div class="photo"></div><div class="wash"></div><div class="topline"></div><div class="rail">FAYAFLEX / OCTOBER 2026 <span>01—14</span></div>
      <div class="core"><div class="brand"><img src="${icon}" alt=""><div><div class="brand-name">FayaFlex</div><div class="brand-tag">TRACK. COMPETE. ACHIEVE.</div></div></div>
      <div class="intro"><div class="label">OCTOBER 14-DAY CHALLENGE</div><h1 class="title">Team up.<br><em>Or go solo.</em></h1></div>
      <div class="info"><div class="date">01—14 OCT 2026</div><div class="deadline">ENTER BY 06 OCT · SAST</div></div>
      <div class="reward"><div class="reward-top">TWO WAYS IN. ONE CHALLENGE.</div><div class="reward-numbers"><div><small>TEAM PRIZE</small><strong>R2,000</strong></div><div><small>INDIVIDUAL PRIZE</small><strong>R1,000</strong></div></div><div class="condition">Prizes unlock with <strong>at least 20 active members</strong><br>during the 14 days.</div></div>
      <div class="sticker"><div class="sticker-title">JOIN THE CHALLENGE</div><div class="sticker-help">SPACE FOR NATIVE LINK STICKER</div></div></div>
      <div class="after">BRING YOUR PEOPLE. OR BRING YOURSELF.</div>
    </div>`,
    css:`.story .photo{inset:0;background-position:56% 43%;background-size:auto 1370px;background-repeat:no-repeat;background-color:#0b2219}.story .wash{position:absolute;inset:0;background:linear-gradient(180deg,#0b2219 0%,rgba(11,34,25,.95) 17%,rgba(11,34,25,.47) 36%,rgba(11,34,25,.15) 48%,rgba(11,34,25,.84) 58%,#0b2219 70%,#0b2219 100%)}.story .rail{position:absolute;top:95px;left:64px;right:64px;display:flex;justify-content:space-between;font-family:FFMono;font-size:13px;letter-spacing:1.3px;color:#c6e9d0;border-bottom:1px solid #6b9b7d;padding-bottom:18px}.story .core{position:absolute;top:270px;left:64px;right:64px;height:1266px}.story .brand img{width:68px;height:68px}.story .brand-name{font-size:31px}.story .brand-tag{font-size:11px}.story .intro{position:absolute;top:150px}.story .label{font-size:17px;color:#a6f5c6}.story .title{font-size:104px;margin-top:25px;text-shadow:0 4px 18px rgba(11,34,25,.35)}.story .info{position:absolute;top:656px;display:flex;align-items:center;gap:19px}.story .date{font-size:18px;color:#fff}.story .deadline{font-family:FFMono;font-size:13px;letter-spacing:.25px;border-left:2px solid #ffb62e;padding-left:19px;color:#e5f5e7}.story .reward{position:absolute;top:770px;left:0;right:0;background:#15803d;border-top:5px solid #ffb62e;padding:23px 35px 20px}.story .reward-top{font-family:FFMono;color:#c7f7d3;font-size:12px;letter-spacing:1.2px}.story .reward-numbers{display:flex;gap:59px;margin-top:14px}.story .reward-numbers>div{display:flex;flex-direction:column}.story .reward-numbers small{font-family:FFMono;font-size:11px;color:#d1ffdc;letter-spacing:1px}.story .reward-numbers strong{font-family:FFDisplay;font-size:61px;letter-spacing:-.06em;line-height:1.15}.story .condition{font-size:18px;margin-top:11px}.story .sticker{position:absolute;top:1111px;left:150px;right:150px;height:114px;border:2px dashed #81e5aa;border-radius:15px;display:flex;align-items:center;justify-content:center;flex-direction:column;background:rgba(11,34,25,.8)}.story .sticker-title{font-family:FFDisplay;font-size:26px;letter-spacing:-.025em}.story .sticker-help{font-family:FFMono;font-size:9px;letter-spacing:1px;color:#b9eac9;margin-top:7px}.story .after{position:absolute;bottom:190px;left:64px;font-family:FFMono;letter-spacing:1.7px;color:#87bfa3;font-size:12px}`
  }
};

function documentFor(key, spec) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=${spec.w},initial-scale=1"><title>FayaFlex October Challenge — ${key}</title><style>${fontCSS}${baseCSS}${spec.css}</style></head><body style="width:${spec.w}px;height:${spec.h}px">${spec.content}</body></html>`;
}

const facebook = `Team up. Or go solo. The FayaFlex October 14-Day Challenge runs 1–14 October 2026. Enter by the end of 6 October (SAST).

There is a R2,000 team prize and a R1,000 individual prize. Prizes unlock only if there are at least 20 active members during the 14 days. These are conditional prizes, not guaranteed winnings.

To enter in the app: Challenges > Global challenges > October 14-Day Challenge. Select your team, or choose “Individual only”, then tap “Enter challenge”. Each teammate must enter and select the team; team entrants also compete individually.

Invite a friend, build your team, or show up for yourself. Logging workouts manually? Manual entries are audited for accuracy, so upload supporting evidence such as a workout screenshot.

Join the challenge: ${challenge}
Get FayaFlex: App Store ${apple} | Google Play ${google}

Alt text: Three friends run together outdoors at dusk beside FayaFlex’s green October Challenge graphic. Text says “Team up. Or go solo.” It shows 1–14 October 2026, entry by 6 October SAST, and conditional R2,000 team and R1,000 individual prizes unlocked with at least 20 active members during the 14 days.`;
const instagram = `Your October plans just got more interesting.

Team up. Or go solo. FayaFlex’s October 14-Day Challenge is on from 1–14 October 2026. Enter by the end of 6 October (SAST).

R2,000 team prize. R1,000 individual prize. Both prizes unlock only if at least 20 members are active during the 14 days; the amounts are not guaranteed winnings.

Find it in the app: Challenges > Global challenges > October 14-Day Challenge. Choose your team or “Individual only” and tap “Enter challenge”. Every teammate needs to enter and select the team. Team entrants also compete individually.

Invite your friends to join FayaFlex, enter the challenge and move with you. Manual workout entries are audited; upload supporting evidence, such as a workout screenshot.

Link in bio to join.
Download the app: App Store ${apple} | Google Play ${google}

Alt text: Editorial green FayaFlex graphic with three friends running together and the headline “Team up. Or go solo.” It lists 1–14 October, entry by 6 October SAST, and conditional team and individual prize amounts, requiring at least 20 active members during the 14 days.`;
const twitter = `Team up. Or go solo. FayaFlex’s 1–14 Oct challenge is open. Enter by 6 Oct SAST. R2,000 team / R1,000 individual prizes unlock with at least 20 active members during the 14 days. Join: ${challenge}`;
const twitterReply = `How to enter: Challenges > Global challenges > October 14-Day Challenge. Choose your team or “Individual only”; tap “Enter challenge”. Each teammate enters; team entrants also compete individually. Invite friends. Manual entries are audited; upload supporting evidence. Prizes are conditional.`;
const story = `Story overlay copy (already in the graphic): Team up. Or go solo. 1–14 Oct 2026. Enter by 6 Oct SAST. R2,000 team / R1,000 individual prizes unlock with at least 20 active members during the 14 days.

Publishing instruction: Add Instagram’s native LINK sticker over the outlined “JOIN THE CHALLENGE” space. Sticker destination: ${challenge}. The PNG itself is not tappable. Do not post without setting the sticker.

Optional story caption: Pick your team, or go solo. Find the October 14-Day Challenge in FayaFlex under Challenges > Global challenges.

Alt text: Vertical FayaFlex story showing three runners and October 14-Day Challenge dates, conditional team and individual prizes, and an outlined space labeled “Join the challenge” reserved for a native Instagram Link sticker.`;
const instagramInstruction = `Before posting Instagram feed: Set the account bio link to ${challenge}. The caption says “Link in bio to join”; the PNG itself is not clickable.`;
const md = `# FayaFlex · October 14-Day Challenge social kit

**Campaign:** 1–14 October 2026. **Entry closes:** end of 6 October, SAST. **Prize condition:** at least 20 active members during the 14 days.

## Facebook · 1200 × 630

${facebook.replace(/\n/g, '\n\n')}

## Instagram feed · 1080 × 1350

${instagram.replace(/\n/g, '\n\n')}

Posting instruction (not part of caption): ${instagramInstruction}

## X / Twitter · 1200 × 675

First post (${twitter.length} raw characters; URL counts as 23 weighted characters):

${twitter}

Reply:

${twitterReply}

Alt text: Wide dark-green FayaFlex challenge graphic with three friends running outdoors; the headline invites team or solo entry. Conditional R2,000 team and R1,000 individual prizes require at least 20 active members during the 14 days.

## Instagram Story · 1080 × 1920

${story.replace(/\n/g, '\n\n')}

---

Official challenge: ${challenge}

FayaFlex origin: ${site}

App Store: ${apple}

Google Play: ${google}

No social posts have been published or scheduled.`;
fs.writeFileSync(path.join(out, 'captions.md'), md);
fs.writeFileSync(path.join(out, 'captions.txt'), md.replace(/^# (.+)$/gm, '$1').replace(/^## (.+)$/gm, '\n$1\n').replace(/\*\*/g, '').replace(/^---$/gm, '────────────────────────'));

for (const [key, spec] of Object.entries(formats)) fs.writeFileSync(path.join(out, `${key}.html`), documentFor(key, spec));

async function render() {
  const browser = await chromium.launch({headless:true});
  const findings = [];
  for (const [key, spec] of Object.entries(formats)) {
    const page = await browser.newPage({viewport:{width:spec.w,height:spec.h},deviceScaleFactor:1});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('file://' + path.join(out, `${key}.html`));
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path:path.join(out, `${key}.png`)});
    const audit = await page.evaluate(() => {
      const body = document.body;
      const image = document.querySelector('.brand img');
      const essential = [...document.querySelectorAll('.brand,.label,.title,.date,.condition,.prizes,.reward,.sticker,.footer,.foot,.image-caption')];
      return {size:[body.clientWidth,body.clientHeight], imageLoaded:image.complete && image.naturalWidth>0, fontsReady:document.fonts.status, overflow:essential.filter(el=>{let r=el.getBoundingClientRect();return r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight}).map(el=>el.className), essentialBoxes:essential.map(el=>({name:el.className, top:Math.round(el.getBoundingClientRect().top),bottom:Math.round(el.getBoundingClientRect().bottom)}))};
    });
    findings.push({graphic:key,png:`${key}.png`,expected:[spec.w,spec.h],...audit,errors});
    await page.close();
  }
  await browser.close();
  const items = Object.entries(formats).map(([key,spec]) => {
    const name = key === 'instagram-story' ? 'Instagram Story' : key === 'twitter' ? 'X / Twitter' : key[0].toUpperCase()+key.slice(1);
    return `<article class="asset"><div class="asset-head"><div><span class="asset-kicker">READY TO POST</span><h2>${name}</h2><p>${spec.w} × ${spec.h} px · PNG</p></div><a class="download" href="data:image/png;base64,${fs.readFileSync(path.join(out,`${key}.png`)).toString('base64')}" download="fayaflex-october-${key}.png">Download PNG <span>↗</span></a></div><img class="preview" alt="FayaFlex October 14-Day Challenge ${name} social graphic" src="data:image/png;base64,${fs.readFileSync(path.join(out,`${key}.png`)).toString('base64')}"><a class="source" href="${key}.html" download="${key}.html">Download self-contained HTML source →</a></article>`;
  }).join('');
  const captionData = `data:text/plain;charset=utf-8;base64,${fs.readFileSync(path.join(out,'captions.txt')).toString('base64')}`;
  const kit = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FayaFlex — October social kit</title><style>${fontCSS}*{box-sizing:border-box}body{margin:0;background:#eaf1ea;color:#0b2219;font-family:FFText,sans-serif}a{color:inherit}header{background:#0b2219;color:#f4f8f2;padding:28px max(24px,calc((100vw - 1200px)/2)) 73px;border-top:6px solid #ffb62e}.nav{display:flex;align-items:center;justify-content:space-between;gap:20px}.logo{display:flex;align-items:center;gap:12px;font-family:FFDisplay;font-size:22px}.logo img{width:45px;height:45px;border-radius:9px}.nav span{font-family:FFMono;font-size:11px;color:#82dca8}h1,h2,h3{font-family:FFDisplay;letter-spacing:-.06em}h1{font-size:clamp(43px,7vw,90px);line-height:1;margin:78px 0 18px;max-width:850px}header p{font-size:18px;line-height:1.55;color:#bcd3c2;max-width:690px}.accent{color:#70de9f}main{max-width:1200px;margin:-31px auto 0;padding:0 24px 80px}.action-strip{display:flex;flex-wrap:wrap;gap:12px;background:#15803d;padding:22px;margin-bottom:44px;align-items:center}.action-strip a,.download,.cta{display:inline-flex;align-items:center;justify-content:space-between;gap:24px;background:#f4f8f2;color:#0b2219;text-decoration:none;padding:13px 17px;font-family:FFDisplay;font-size:13px}.action-strip a:hover,.download:hover,.cta:hover{background:#ffb62e}.action-strip p{color:#e5f8e8;margin:0 12px 0 0;flex:1;min-width:230px;font-size:14px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}.asset{background:#f8faf5;padding:20px;min-width:0;border:1px solid #c8d9ca}.asset-head{display:flex;align-items:flex-start;justify-content:space-between;gap:15px;margin-bottom:19px}.asset-kicker,.section-kicker{font:10px FFMono;letter-spacing:1.3px;color:#15803d}.asset h2{font-size:28px;margin:6px 0}.asset p{font:12px FFMono;color:#5a6a5f;margin:0}.download{background:#0b2219;color:#fff;white-space:nowrap}.preview{display:block;width:100%;height:360px;object-fit:contain;background:#dce8dd}.source{font:11px FFMono;display:block;margin:14px 0 1px;color:#15803d}.copy-section{margin-top:60px}.copy-section h2{font-size:43px;margin:8px 0 20px}.copy-grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}.copy-card{background:#f8faf5;padding:26px;border-left:4px solid #15803d;min-width:0}.copy-card h3{font-size:24px;margin:0 0 15px}.copy-card pre{font-family:FFText;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65;font-size:14px;margin:0}.note{background:#0b2219;color:#eef8ed;margin-top:24px;padding:25px;line-height:1.6}.note strong{color:#ffce67}.note a{color:#87e5ad}footer{padding:35px 24px;text-align:center;font:11px FFMono;color:#5a6a5f}@media(max-width:800px){.grid,.copy-grid{grid-template-columns:1fr}.asset-head{flex-wrap:wrap}.preview{height:auto;max-height:580px}.nav span{display:none}h1{margin-top:55px}}</style></head><body><header><div class="nav"><div class="logo"><img src="${icon}" alt="FayaFlex logo">FayaFlex</div><span>CAMPAIGN ASSETS / OCTOBER 2026</span></div><h1>Good company.<br><span class="accent">Great challenge.</span></h1><p>Four finished graphics, platform-ready captions and the links you need. Team up or join on your own for the October 14-Day Challenge.</p></header><main><div class="action-strip"><p><strong>1–14 October 2026</strong><br>Enter by the end of 6 October SAST.</p><a href="${challenge}" target="_blank" rel="noopener">Join the challenge ↗</a><a href="${apple}" target="_blank" rel="noopener">App Store ↗</a><a href="${google}" target="_blank" rel="noopener">Google Play ↗</a><a href="${captionData}" download="fayaflex-october-captions.txt">Download captions ↗</a></div><div class="grid">${items}</div><section class="copy-section"><span class="section-kicker">PUBLISHING COPY</span><h2>Captions, ready to use.</h2><div class="copy-grid">${[['Facebook',facebook],['Instagram feed',instagram],['X / Twitter — first post',twitter],['X / Twitter — reply',twitterReply],['Instagram Story',story]].map(([n,t])=>`<div class="copy-card"><h3>${n}</h3><pre>${t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</pre></div>`).join('')}</div><div class="note"><strong>Before posting:</strong> For Instagram feed, set the account bio link to <a href="${challenge}">the challenge URL</a>. For the Story, place Instagram’s native <strong>LINK sticker</strong> over the outlined “JOIN THE CHALLENGE” area and point it to the same URL. PNG artwork is not clickable. Prize amounts unlock only if at least 20 members are active during the 14 days. No social post has been published or scheduled.</div></section></main><footer>FAYAFLEX / OCTOBER 14-DAY CHALLENGE · ${site}</footer></body></html>`;
  fs.writeFileSync(path.join(out,'index.html'),kit);
  fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify(findings,null,2));
  console.log(JSON.stringify(findings,null,2));
}
render().catch(e=>{console.error(e);process.exitCode=1});