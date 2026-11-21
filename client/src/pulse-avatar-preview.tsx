import { useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import {
  PulseAvatar,
  PulseAvatarStack,
  type PulseAvatarIdentity,
  type PulseAvatarSize,
  type PulseAvatarVariant,
} from "./components/ui/pulse-avatar";

const sizes: PulseAvatarSize[] = ["sm", "md", "lg", "xl"];
const variants: PulseAvatarVariant[] = ["default", "brand", "flame", "outline"];
// Fictional fixtures only. No real member data or remote image requests.
const roster: PulseAvatarIdentity[] = [
  { name: "Lina Arden" },
  { name: "Milo Keene", variant: "brand" },
  { name: "Rhea Tate", variant: "flame" },
  { name: "Jules North", variant: "outline" },
  { name: "Ellis Vale" },
];
const brokenImage = "data:image/png;base64,invalid";

function makePhoto() {
  const tokens = getComputedStyle(document.documentElement);
  const bg = tokens.getPropertyValue("--pulse-avatar-preview-photo-bg").trim();
  const ink = tokens.getPropertyValue("--pulse-avatar-preview-photo-ink").trim();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="${bg}"/><circle cx="40" cy="29" r="14" fill="${ink}"/><path d="M12 80c0-32 56-32 56 0" fill="${ink}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function Preview() {
  const [validImage] = useState(makePhoto);
  const [imageState, setImageState] = useState(0);
  const imageSources = [brokenImage, validImage, undefined];
  const imageLabels = ["Broken image: initials expected", "Valid SVG: image expected", "No image: initials expected"];
  return (
    <main>
      <h1>Pulse Avatar · Edition 04</h1>
      <p>Source CSS appearance. All identities below are fictional specimens.</p>
      <p>Dark-theme variant text intentionally follows the supplied selector specificity.</p>
      {(["light", "dark"] as const).map(theme => (
        <section key={theme} data-theme={theme} aria-label={`${theme} theme avatars`}>
          <h2>{theme === "light" ? "Light" : "Dark"} theme</h2>
          {variants.map(variant => (
            <div key={variant}>
              <h3>{variant}</h3>
              <div className="pulse-avatar-preview-row">
                {sizes.map(size => (
                  <figure key={size}>
                    <PulseAvatar name="Lina Arden" variant={variant} size={size} />
                    <figcaption>{size}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          ))}
          <h3>Initials rules</h3>
          <div className="pulse-avatar-preview-row">
            <figure><PulseAvatar name="Lina Arden" /><figcaption>Member · LA</figcaption></figure>
            <figure><PulseAvatar kind="team" name="Northbound Crew" /><figcaption>Team · NO</figcaption></figure>
            <figure><PulseAvatar /><figcaption>Unnamed · ??</figcaption></figure>
          </div>
          <h3>Image fallbacks and changing src</h3>
          <div className="pulse-avatar-preview-row">
            <figure><PulseAvatar name="Synthetic portrait" src={validImage} /><figcaption>Valid data SVG</figcaption></figure>
            <figure><PulseAvatar name="Lina Arden" src={brokenImage} /><figcaption>Broken · LA</figcaption></figure>
            <figure><PulseAvatar name="Rhea Tate" src={imageSources[imageState]} /><figcaption>Changing · RT</figcaption></figure>
          </div>
          <button type="button" onClick={() => setImageState(value => (value + 1) % imageSources.length)}>
            Cycle broken / valid / absent src
          </button>
          <p role="status">{imageLabels[imageState]}</p>
          <h3>Stacks · max three visible identities</h3>
          <div className="pulse-avatar-preview-row">
            {([0, 1, 3, 5] as const).map(count => (
              <figure key={count}>
                <PulseAvatarStack items={roster.slice(0, count)} />
                <figcaption>{count} members{count > 3 ? " · +2 additional members" : ""}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}

if (import.meta.env.DEV) {
  const root = document.getElementById("root");
  if (root) createRoot(root).render(<Preview />);
}
