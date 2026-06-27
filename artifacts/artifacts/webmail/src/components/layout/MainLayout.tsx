import { useState, useCallback } from "react";
import Sidebar from "./Sidebar";
import ComposeModal from "@/components/email/ComposeModal";
import { useRuleScheduler } from "@/hooks/useRuleScheduler";
import { useToast } from "@/hooks/use-toast";

interface MainLayoutProps {
  children: React.ReactNode;
}

export default function MainLayout({ children }: MainLayoutProps) {
  const [composeOpen, setComposeOpen] = useState(false);
  const { toast } = useToast();

  const handleAutoRun = useCallback((ruleName: string, matchCount: number) => {
    if (matchCount > 0) {
      toast({
        title: `Auto-rule ran: ${ruleName}`,
        description: `${matchCount} message${matchCount !== 1 ? "s" : ""} matched and processed.`,
      });
    }
  }, [toast]);

  useRuleScheduler(handleAutoRun);

  return (
    <div className="h-screen flex overflow-hidden bg-background">
      {/* Sidebar - fixed width */}
      <div className="w-52 shrink-0 flex flex-col border-r border-border overflow-hidden">
        <Sidebar onCompose={() => setComposeOpen(true)} />
      </div>

      {/* Main content area */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {children}
      </div>

      <ComposeModal
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        mode="compose"
      />
    </div>
  );
}
