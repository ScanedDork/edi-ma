import type { MediaItem } from "@/lib/media";
import { formatTime } from "@/lib/ffmpeg-client";

interface Props {
  items: MediaItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
}

export function MediaLibrary({ items, selectedId, onSelect, onRemove }: Props) {
  if (items.length === 0) {
    return (
      <div className="brutal-box-sm p-4 text-center bg-muted">
        <p className="font-mono text-xs text-muted-foreground">No media yet</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 max-h-[60vh] overflow-auto pr-1">
      {items.map((m) => {
        const sel = m.id === selectedId;
        return (
          <div
            key={m.id}
            onClick={() => onSelect(m.id)}
            className={`brutal-box-sm cursor-pointer p-2 flex gap-2 items-center ${
              sel ? "bg-brutal-yellow" : "bg-card"
            }`}
          >
            <div className="w-14 h-14 flex-shrink-0 border-2 border-foreground bg-foreground overflow-hidden flex items-center justify-center">
              {m.kind === "video" && (
                <video src={m.url} className="w-full h-full object-cover" muted />
              )}
              {m.kind === "image" && (
                <img src={m.url} alt={m.name} className="w-full h-full object-cover" />
              )}
              {m.kind === "audio" && (
                <span className="text-background font-black text-xl">♪</span>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-bold text-xs truncate">{m.name}</div>
              <div className="font-mono text-[10px] text-muted-foreground">
                {m.kind.toUpperCase()}
                {m.duration ? ` · ${formatTime(m.duration).slice(3, 8)}` : ""}
                {m.width ? ` · ${m.width}×${m.height}` : ""}
              </div>
            </div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRemove(m.id);
              }}
              className="brutal-btn bg-brutal-pink px-2 py-0.5 text-xs"
              type="button"
              aria-label="Remove"
            >
              ✕
            </button>
          </div>
        );
      })}
    </div>
  );
}
