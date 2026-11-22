import { useState } from "react";
import { STAKE_TEMPLATES, type StakeTemplate } from "./stake-templates.data";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import "@/styles/pulse-stake-templates.css";

interface Props {
  hasDraft: boolean;
  selectedTitle?: string;
  disabled: boolean;
  onChoose: (template: StakeTemplate) => void;
  onCustom: () => void;
}

export default function StakeTemplates({ hasDraft, selectedTitle, disabled, onChoose, onCustom }: Props) {
  const [open, setOpen] = useState(false);
  const [replacement, setReplacement] = useState<StakeTemplate | null>(null);
  function choose(template: StakeTemplate) {
    if (hasDraft) { setReplacement(template); return; }
    onChoose(template);
    setOpen(false);
  }
  return (
    <Sheet open={open} onOpenChange={value => { setOpen(value); if (!value) setReplacement(null); }}>
      <SheetTrigger asChild>
        <Button variant="outline" className="w-full" disabled={disabled} data-testid="button-stake-templates">
          {selectedTitle ? "Change template" : "Choose a template"}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="stake-template-sheet" data-testid="stake-templates">
        <SheetHeader className="pr-10 text-left">
          <SheetTitle>A little friendly competition</SheetTitle>
          <SheetDescription>Choose a starting point. Review and edit before creating. All stakes use active calories.</SheetDescription>
        </SheetHeader>
        <div className="stake-template-options">
          {STAKE_TEMPLATES.map(template => (
            <button type="button" key={template.id} className="stake-template-option" onClick={() => choose(template)} data-testid={`stake-template-${template.id}`}>
              <span><strong>{template.title}</strong><small>{template.stakeAmount}</small></span>
              <span>{template.durationDays} days</span>
            </button>
          ))}
          <button type="button" className="stake-template-option" onClick={() => { onCustom(); setOpen(false); }} data-testid="stake-template-custom">
            <span><strong>Make it your own</strong><small>Continue with your current draft. No fields are cleared.</small></span>
          </button>
        </div>
        <Button variant="outline" className="w-full" onClick={() => setOpen(false)}>Back to draft</Button>
        <AlertDialog open={!!replacement} onOpenChange={value => { if (!value) setReplacement(null); }}>
          <AlertDialogContent className="stake-template-confirm">
            <AlertDialogHeader>
              <AlertDialogTitle>Replace your draft fields?</AlertDialogTitle>
              <AlertDialogDescription>
                Using {replacement?.title} replaces your title, reward, notes and duration. Your teams and competition mode stay the same. Nothing is submitted.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep my draft</AlertDialogCancel>
              <AlertDialogAction onClick={() => { if (replacement) onChoose(replacement); setReplacement(null); setOpen(false); }}>Replace fields</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
}
