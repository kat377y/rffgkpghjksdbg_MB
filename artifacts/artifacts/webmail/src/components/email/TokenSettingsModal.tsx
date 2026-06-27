import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Eye, EyeOff, Key, Trash2, CheckCircle2, AlertCircle, ExternalLink, Copy } from "lucide-react";
import { getToken, setToken, clearToken, hasToken } from "@/lib/authToken";
import { useQueryClient } from "@tanstack/react-query";

interface TokenSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export default function TokenSettingsModal({ open, onClose }: TokenSettingsModalProps) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState("");
  const [reveal, setReveal] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(getToken() ?? "");
      setReveal(false);
      setSaved(false);
    }
  }, [open]);

  const isActive = hasToken();
  const currentToken = getToken();
  const previewToken = currentToken
    ? currentToken.slice(0, 12) + "•".repeat(20) + currentToken.slice(-6)
    : null;

  const handleSave = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setToken(trimmed);
    setSaved(true);
    qc.invalidateQueries();
    setTimeout(() => {
      setSaved(false);
      onClose();
    }, 1200);
  };

  const handleClear = () => {
    clearToken();
    setDraft("");
    qc.invalidateQueries();
    onClose();
  };

  const displayValue = reveal ? draft : draft ? "•".repeat(Math.min(draft.length, 60)) : "";

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Key className="w-4 h-4" />
            Microsoft Graph Bearer Token
          </DialogTitle>
          <DialogDescription>
            Paste your Microsoft Graph access token to connect to your Outlook mailbox.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          {/* Status badge */}
          <div className="flex items-center gap-2">
            {isActive ? (
              <Badge className="gap-1.5 bg-emerald-500/10 text-emerald-600 border-emerald-500/30 hover:bg-emerald-500/10">
                <CheckCircle2 className="w-3 h-3" />
                Token active — {previewToken}
              </Badge>
            ) : (
              <Badge variant="outline" className="gap-1.5 text-amber-600 border-amber-400/40 bg-amber-50 dark:bg-amber-950/20">
                <AlertCircle className="w-3 h-3" />
                No token set — all requests return 401
              </Badge>
            )}
          </div>

          {/* How to get a token */}
          <div className="rounded-lg bg-muted/60 p-3 text-sm space-y-1.5">
            <p className="font-medium text-foreground">How to get a token</p>
            <ol className="text-muted-foreground space-y-1 list-decimal list-inside text-[13px] leading-relaxed">
              <li>
                Open{" "}
                <a
                  href="https://developer.microsoft.com/en-us/graph/graph-explorer"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline underline-offset-2 inline-flex items-center gap-0.5"
                >
                  Graph Explorer <ExternalLink className="w-2.5 h-2.5" />
                </a>
              </li>
              <li>Sign in with your Microsoft / Outlook account</li>
              <li>Click <strong>Access token</strong> tab at the top</li>
              <li>Copy the full token and paste it below</li>
            </ol>
            <p className="text-[11px] text-muted-foreground/60 pt-0.5">
              Tokens expire after ~1 hour. Paste a fresh one when requests start failing again.
            </p>
          </div>

          {/* Token input */}
          <div className="space-y-1.5">
            <div className="relative">
              <Textarea
                value={displayValue}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (reveal) {
                    setDraft(raw);
                  } else {
                    const pasteGuess = raw.replace(/•/g, "").trim();
                    if (pasteGuess.length > 0) setDraft(pasteGuess);
                  }
                }}
                onPaste={(e) => {
                  e.preventDefault();
                  const pasted = e.clipboardData.getData("text").trim();
                  if (pasted) setDraft(pasted);
                }}
                placeholder="Paste your Bearer token here…"
                className="font-mono text-xs resize-none pr-10 min-h-[80px]"
                rows={3}
              />
              <button
                type="button"
                onClick={() => setReveal((r) => !r)}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground transition-colors"
                title={reveal ? "Hide token" : "Reveal token"}
              >
                {reveal ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {draft && (
              <p className="text-[11px] text-muted-foreground">
                {draft.length} characters
              </p>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 pt-1">
            <Button
              onClick={handleSave}
              disabled={!draft.trim() || saved}
              className="gap-1.5 flex-1"
            >
              {saved ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  Saved — refreshing…
                </>
              ) : (
                <>
                  <Key className="w-4 h-4" />
                  Save & connect
                </>
              )}
            </Button>
            {isActive && (
              <Button
                variant="outline"
                onClick={handleClear}
                className="gap-1.5 text-destructive hover:text-destructive"
              >
                <Trash2 className="w-4 h-4" />
                Clear
              </Button>
            )}
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
