import { useRef } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Capacitor } from "@capacitor/core";
import { ArrowRight, RefreshCw, PencilLine } from "lucide-react";
import { PulseButton } from "@/components/ui/pulse-button";
import "@/styles/pulse-log-sheet.css";

export interface LogSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Controlled activity chooser, not a recorder or sync operation.
 * Both options open existing authenticated routes, retaining their validation,
 * permissions, requests and outcome analytics. Opening this sheet writes nothing.
 */
export default function LogSheet({ open, onOpenChange }: LogSheetProps) {
  const opener = useRef<HTMLElement | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const platform = Capacitor.getPlatform();
  const syncLabel = platform === "ios"
    ? "Sync from Apple Health"
    : platform === "android"
      ? "Sync from Health Connect"
      : "Sync from a health app";

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="pulse-log-sheet__overlay" />
        <DialogPrimitive.Content
          ref={content}
          className="pulse-log-sheet"
          data-testid="pulse-log-sheet"
          onOpenAutoFocus={() => {
            const active = document.activeElement;
            if (active instanceof HTMLElement && active !== document.body && !content.current?.contains(active)) {
              opener.current = active;
            }
          }}
          onCloseAutoFocus={event => {
            if (opener.current?.isConnected) {
              event.preventDefault();
              opener.current.focus();
            }
          }}
        >
          <div className="pulse-log-sheet__handle" aria-hidden="true" />
          <div className="pulse-log-sheet__header">
            <div className="pulse-log-sheet__heading">
              <DialogPrimitive.Title className="pulse-log-sheet__title">Log activity</DialogPrimitive.Title>
              <DialogPrimitive.Description className="pulse-log-sheet__description">
                Choose how to bring activity into your team challenges.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close asChild>
              <PulseButton variant="ghost" size="sm" data-testid="pulse-log-sheet-close">Close</PulseButton>
            </DialogPrimitive.Close>
          </div>
          <div className="pulse-log-sheet__options">
            {/* Native links intentionally enter the real app from standalone DEV
                preview too. No preview-only action mocks or health mutations. */}
            <a
              href="/track?tab=devices"
              className="pulse-log-sheet__option"
              onClick={() => onOpenChange(false)}
              data-testid="pulse-log-sheet-sync"
            >
              <RefreshCw className="pulse-log-sheet__icon" aria-hidden="true" />
              <span className="pulse-log-sheet__option-copy">
                <span className="pulse-log-sheet__option-title">{syncLabel}</span>
                <span className="pulse-log-sheet__option-description">
                  Open connected sources to connect a health app or request an update.
                </span>
              </span>
              <ArrowRight className="pulse-log-sheet__arrow" aria-hidden="true" />
            </a>
            <a
              href="/track?tab=manual"
              className="pulse-log-sheet__option"
              onClick={() => onOpenChange(false)}
              data-testid="pulse-log-sheet-manual"
            >
              <PencilLine className="pulse-log-sheet__icon" aria-hidden="true" />
              <span className="pulse-log-sheet__option-copy">
                <span className="pulse-log-sheet__option-title">Log manually</span>
                <span className="pulse-log-sheet__option-description">
                  Enter steps, calories or a workout with manual entry.
                </span>
              </span>
              <ArrowRight className="pulse-log-sheet__arrow" aria-hidden="true" />
            </a>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
