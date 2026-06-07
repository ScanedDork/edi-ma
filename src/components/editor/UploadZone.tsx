import { useCallback, useRef } from "react";
import { createMediaItem, type MediaItem } from "@/lib/media";

interface Props {
  onAdd: (items: MediaItem[]) => void;
  compact?: boolean;
}

export function UploadZone({ onAdd, compact }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = useCallback(
    async (files: FileList | File[]) => {
      const arr = Array.from(files);
      const items = await Promise.all(arr.map((f) => createMediaItem(f)));
      onAdd(items);
    },
    [onAdd]
  );

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.currentTarget.classList.remove("bg-accent");
    if (e.dataTransfer.files.length) void handleFiles(e.dataTransfer.files);
  };

  if (compact) {
    return (
      <>
        <button
          onClick={() => inputRef.current?.click()}
          className="brutal-btn bg-brutal-lime px-4 py-2 text-sm w-full"
          type="button"
        >
          + UPLOAD MEDIA
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="video/*,image/*,audio/*"
          multiple
          className="hidden"
          onChange={(e) => e.target.files && handleFiles(e.target.files)}
        />
      </>
    );
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        e.currentTarget.classList.add("bg-accent");
      }}
      onDragLeave={(e) => e.currentTarget.classList.remove("bg-accent")}
      onDrop={onDrop}
      onClick={() => inputRef.current?.click()}
      className="brutal-box bg-card p-12 text-center cursor-pointer transition-colors"
    >
      <div className="text-6xl mb-4 font-black">↓</div>
      <h2 className="text-3xl font-black uppercase mb-2">Drop Files Here</h2>
      <p className="font-mono text-sm text-muted-foreground mb-4">
        or click to browse — video / image / audio
      </p>
      <span className="brutal-btn bg-brutal-yellow px-6 py-3 inline-block uppercase">
        Choose Files
      </span>
      <input
        ref={inputRef}
        type="file"
        accept="video/*,image/*,audio/*"
        multiple
        className="hidden"
        onChange={(e) => e.target.files && handleFiles(e.target.files)}
      />
    </div>
  );
}
