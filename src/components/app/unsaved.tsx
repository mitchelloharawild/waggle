"use client";

/**
 * Asking before changes that were not saved are lost. A form says what it holds
 * with `useUnsaved`, and whatever leaves it goes through `leave`. Links and the
 * browser's back button already do (history.ts).
 */
import { useTranslations } from "next-intl";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ask, currentQuestion, dirtyForms, forms, leave, onQuestion, type Save } from "./history";

export { leave };

/** Ask before this form is left while `dirty`. `save` is null while it cannot be saved. */
export function useUnsaved(dirty: boolean, save: Save | null): void {
  const id = useId();
  useEffect(() => {
    forms.set(id, { dirty, save });
  });
  useEffect(() => () => void forms.delete(id), [id]);
}

/** Whether a form's values differ from those it opened with. */
export function useChanged(values: unknown): boolean {
  const now = JSON.stringify(values);
  const [first] = useState(now);
  return now !== first;
}

/** The question itself, once for the whole app. */
export function LeaveDialog() {
  const t = useTranslations("hive.unsaved");
  const question = useSyncExternalStore(onQuestion, currentQuestion, () => null);
  const [saving, setSaving] = useState(false);
  const canSave = question?.canSave ?? true;

  async function saveAndGo() {
    if (!question || saving) return;
    setSaving(true);
    let saved = true;
    for (const form of dirtyForms()) saved = saved && form.save !== null && (await form.save().catch(() => false));
    setSaving(false);
    ask(null);
    if (saved) question.go();
  }

  return (
    <AlertDialog open={question !== null} onOpenChange={(open) => !open && !saving && ask(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(canSave ? "title" : "blockedTitle")}</AlertDialogTitle>
          <AlertDialogDescription>{t(canSave ? "body" : "blockedBody")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-col sm:flex-col">
          {canSave && (
            <AlertDialogAction
              className="min-h-12"
              disabled={saving}
              onClick={(e) => {
                // Stay open until it is saved.
                e.preventDefault();
                void saveAndGo();
              }}
            >
              {t("save")}
            </AlertDialogAction>
          )}
          <AlertDialogAction
            variant="outline"
            className="min-h-12"
            disabled={saving}
            onClick={() => {
              ask(null);
              question?.go();
            }}
          >
            {t("discard")}
          </AlertDialogAction>
          <AlertDialogCancel className="min-h-12" disabled={saving}>
            {t("stay")}
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
