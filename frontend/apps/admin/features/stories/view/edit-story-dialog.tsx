"use client";

import { Button, Dialog, Textarea } from "@vsolve/ui";
import { useEffect, useState } from "react";
import { AlertCircle, Clock } from "lucide-react";

import { useUpdateOpsStory, type OpsSafetyStory } from "../queries";

export type EditStoryDialogProps = {
  isOpen: boolean;
  story: OpsSafetyStory | null;
  onClose: () => void;
  onSuccess?: () => void;
};

export function EditStoryDialog({ isOpen, story, onClose, onSuccess }: EditStoryDialogProps) {
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [displayOrder, setDisplayOrder] = useState("0");
  const [isPublished, setIsPublished] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const updateStory = useUpdateOpsStory();

  useEffect(() => {
    if (story) {
      setTitle(story.title || "");
      setCaption(story.caption || "");
      setDisplayOrder(String(story.display_order ?? 0));
      setIsPublished(story.is_published ?? true);
      setErrorMsg(null);
    }
  }, [story]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!story) return;

    setErrorMsg(null);

    try {
      await updateStory.mutateAsync({
        id: story.id,
        payload: {
          title: title.trim(),
          caption: caption.trim(),
          display_order: parseInt(displayOrder, 10) || 0,
          is_published: isPublished,
        },
      });
      onClose();
      onSuccess?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update safety story");
    }
  };

  if (!isOpen || !story) return null;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !updateStory.isPending) onClose();
      }}
      dismissable={!updateStory.isPending}
      title="Edit Safety Story"
      description="Update story content or visibility status."
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={updateStory.isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="edit-safety-story-form"
            variant="primary"
            size="sm"
            loading={updateStory.isPending}
            loadingLabel="Saving..."
          >
            Save Changes
          </Button>
        </>
      }
    >
      <form id="edit-safety-story-form" onSubmit={handleSubmit} className="space-y-4">
        {/* 24-hour Expiration Notice */}
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
          <Clock className="size-4 shrink-0 text-amber-600 mt-0.5" />
          <div className="flex flex-col gap-0.5">
            <span className="font-bold">24-Hour Expiration Preservation</span>
            <span className="text-amber-800/90 leading-relaxed">
              Editing title or caption maintains the original expiration deadline (
              {new Date(story.expires_at).toLocaleString()}) and does not reset the clock.
            </span>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Title */}
        <div>
          <label htmlFor="edit-story-title" className="block text-xs font-bold text-navy-900 mb-1">
            Title (max 120 chars)
          </label>
          <input
            id="edit-story-title"
            type="text"
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-surface border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-action/20 focus:border-action text-navy-900"
          />
        </div>

        {/* Caption */}
        <div>
          <label htmlFor="edit-story-caption" className="block text-xs font-bold text-navy-900 mb-1">
            Caption (max 280 chars)
          </label>
          <Textarea
            id="edit-story-caption"
            rows={3}
            maxLength={280}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            className="min-h-24 resize-none rounded-xl px-3 py-2 text-sm text-navy-900 focus:border-action focus:outline-none focus:ring-2 focus:ring-action/20"
          />
          <span className="text-xs text-text-secondary float-right mt-0.5">
            {caption.length}/280
          </span>
        </div>

        {/* Display Order & Publish status */}
        <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2 sm:gap-4 sm:items-center">
          <div>
            <label htmlFor="edit-story-order" className="block text-xs font-bold text-navy-900 mb-1">
              Display Order
            </label>
            <input
              id="edit-story-order"
              type="number"
              min={0}
              value={displayOrder}
              onChange={(e) => setDisplayOrder(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-surface border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-action/20 focus:border-action text-navy-900"
            />
          </div>

          <div className="flex items-center gap-2 pt-1 sm:pt-5">
            <input
              id="edit-story-published"
              type="checkbox"
              checked={isPublished}
              onChange={(e) => setIsPublished(e.target.checked)}
              className="size-4 text-action rounded-sm border-line focus:ring-action cursor-pointer"
            />
            <label htmlFor="edit-story-published" className="text-xs font-bold text-navy-900 cursor-pointer">
              Is Published
            </label>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
