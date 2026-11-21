import { useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import { PulseButton } from "./components/ui/pulse-button";

const variants = ["primary", "secondary", "flame", "ghost"] as const;
const sizes = ["sm", "md", "lg"] as const;
const labels = {
  primary: "Log session",
  secondary: "Join team",
  flame: "Start challenge",
  ghost: "Skip",
};

function Preview() {
  const [message, setMessage] = useState("No actions yet.");
  const [disabled, setDisabled] = useState(false);
  const [count, setCount] = useState(0);
  const focusTarget = useRef<HTMLButtonElement>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("Native submit received. No request sent.");
  }

  return (
    <main>
      <h1>Pulse Button · Edition 04</h1>
      <p>Development only. Tab to inspect focus; Enter or Space to activate.</p>
      <p role="status" aria-live="polite">{message}</p>
      <div className="pulse-preview-row">
        <PulseButton variant="secondary" onClick={() => setDisabled(value => !value)}>
          {disabled ? "Enable specimens" : "Disable specimens"}
        </PulseButton>
        <PulseButton variant="ghost" onClick={() => focusTarget.current?.focus()}>
          Focus forwarded ref
        </PulseButton>
        <PulseButton ref={focusTarget} onClick={() => setCount(value => value + 1)}>
          Ref target · {count}
        </PulseButton>
      </div>
      {(["light", "dark"] as const).map(theme => (
        <section key={theme} data-theme={theme} aria-label={`${theme} theme specimens`}>
          <h2>{theme === "light" ? "Light" : "Dark"} theme</h2>
          {sizes.map(size => (
            <div key={size}>
              <h3>{size}</h3>
              <div className="pulse-preview-row">
                {variants.map(variant => (
                  <PulseButton
                    key={variant}
                    variant={variant}
                    size={size}
                    disabled={disabled}
                    onClick={() => setMessage(`${theme} · ${variant} · ${size} activated.`)}
                  >
                    {labels[variant]}
                  </PulseButton>
                ))}
              </div>
            </div>
          ))}
          <h3>Disabled</h3>
          <div className="pulse-preview-row">
            {variants.map(variant => (
              <PulseButton key={variant} variant={variant} disabled>
                {labels[variant]}
              </PulseButton>
            ))}
          </div>
          <h3>Full width</h3>
          <div className="pulse-preview-stack">
            {variants.map(variant => (
              <PulseButton
                key={variant}
                block
                variant={variant}
                disabled={disabled}
                onClick={() => setMessage(`${theme} · block ${variant} activated.`)}
              >
                {labels[variant]}
              </PulseButton>
            ))}
          </div>
          <h3>Native form and trailing icon</h3>
          <form onSubmit={handleSubmit} className="pulse-preview-row">
            <PulseButton
              disabled={disabled}
              onClick={() => setMessage("Default type=button did not submit the form.")}
            >
              Default button
            </PulseButton>
            <PulseButton type="submit" variant="secondary" disabled={disabled}>
              Submit form
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
                <path d="M5 12h14m-6-6 6 6-6 6" />
              </svg>
            </PulseButton>
          </form>
        </section>
      ))}
    </main>
  );
}

if (import.meta.env.DEV) {
  const root = document.getElementById("root");
  if (root) createRoot(root).render(<Preview />);
}
