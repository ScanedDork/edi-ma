import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  loadStorageConfig,
  saveStorageConfig,
  type StorageConfig,
  type StorageMode,
} from "@/lib/persistence";

interface Props {
  open: boolean;
  onClose: () => void;
  onChange?: (cfg: StorageConfig) => void;
}

export function StorageSettings({ open, onClose, onChange }: Props) {
  const [cfg, setCfg] = useState<StorageConfig>({ mode: "indexeddb" });

  useEffect(() => {
    if (open) setCfg(loadStorageConfig());
  }, [open]);

  if (!open) return null;

  const setMode = (mode: StorageMode) => setCfg((c) => ({ ...c, mode }));
  const apply = () => {
    if (cfg.mode === "server" && !cfg.serverUrl) {
      toast.error("Server URL is required for dedicated server mode");
      return;
    }
    saveStorageConfig(cfg);
    onChange?.(cfg);
    toast.success(`Storage set to ${cfg.mode.toUpperCase()} — reload to re-hydrate`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-foreground/70 flex items-center justify-center p-4" onClick={onClose}>
      <div className="brutal-box bg-card p-6 max-w-md w-full" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-2xl font-black uppercase">Storage</h2>
          <button onClick={onClose} className="brutal-btn bg-brutal-pink px-3 py-1 font-black">✕</button>
        </div>
        <p className="font-mono text-[11px] mb-4 opacity-70">
          Choose where your media library lives. Edits and exports always run locally in the browser.
        </p>
        <div className="flex flex-col gap-2 mb-4">
          {([
            ["memory", "BROWSER MEMORY", "Throwaway — cleared on reload. Best for privacy."],
            ["indexeddb", "LOCAL STORAGE (IndexedDB)", "Default. ~500 MB cap, restored next visit."],
            ["server", "DEDICATED SERVER", "Self-hosted REST endpoint. Multi-device, unlimited."],
          ] as const).map(([m, label, desc]) => (
            <label
              key={m}
              className={`brutal-box-sm p-2 flex items-start gap-2 cursor-pointer ${cfg.mode === m ? "bg-brutal-yellow" : "bg-background"}`}
            >
              <input
                type="radio"
                name="storage"
                checked={cfg.mode === m}
                onChange={() => setMode(m)}
                className="mt-1"
              />
              <div className="flex-1">
                <div className="font-black uppercase text-[11px]">{label}</div>
                <div className="font-mono text-[10px] opacity-70">{desc}</div>
              </div>
            </label>
          ))}
        </div>

        {cfg.mode === "server" && (
          <div className="flex flex-col gap-2 mb-4">
            <label className="font-mono text-[10px] uppercase opacity-70">Server base URL</label>
            <input
              type="url"
              placeholder="https://my-edima-storage.example.com"
              value={cfg.serverUrl ?? ""}
              onChange={(e) => setCfg((c) => ({ ...c, serverUrl: e.target.value }))}
              className="brutal-box-sm bg-background p-2 font-mono text-xs"
            />
            <label className="font-mono text-[10px] uppercase opacity-70">Bearer token (optional)</label>
            <input
              type="password"
              placeholder="token"
              value={cfg.serverToken ?? ""}
              onChange={(e) => setCfg((c) => ({ ...c, serverToken: e.target.value }))}
              className="brutal-box-sm bg-background p-2 font-mono text-xs"
            />
            <p className="font-mono text-[10px] opacity-60 leading-relaxed">
              Protocol: <code>GET /library</code>, <code>GET /blob/&#123;id&#125;</code>,
              <code> PUT /blob/&#123;id&#125;</code>, <code>DELETE /library</code>. See README for
              a reference Node implementation.
            </p>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="brutal-btn bg-card px-3 py-1 font-black uppercase">Cancel</button>
          <button onClick={apply} className="brutal-btn bg-brutal-lime px-3 py-1 font-black uppercase">Apply</button>
        </div>
      </div>
    </div>
  );
}
