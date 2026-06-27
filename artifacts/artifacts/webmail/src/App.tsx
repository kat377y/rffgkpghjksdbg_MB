import { Switch, Route, Router as WouterRouter, Redirect } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import MainLayout from "@/components/layout/MainLayout";
import FolderPage from "@/pages/FolderPage";
import ContactsPage from "@/pages/ContactsPage";
import ConversationsPage from "@/pages/ConversationsPage";
import RulesPage from "@/pages/RulesPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30_000 },
  },
});

function Router() {
  return (
    <MainLayout>
      <Switch>
        <Route path="/">
          <Redirect to="/inbox" />
        </Route>
        <Route path="/inbox">
          <FolderPage folder="inbox" title="Inbox" />
        </Route>
        <Route path="/sent">
          <FolderPage folder="sentItems" title="Sent Items" />
        </Route>
        <Route path="/drafts">
          <FolderPage folder="drafts" title="Drafts" />
        </Route>
        <Route path="/outbox">
          <FolderPage folder="outbox" title="Outbox" />
        </Route>
        <Route path="/archive">
          <FolderPage folder="archive" title="Archive" />
        </Route>
        <Route path="/deleted">
          <FolderPage folder="deletedItems" title="Deleted Items" />
        </Route>
        <Route path="/junk">
          <FolderPage folder="junkemail" title="Junk" />
        </Route>
        <Route path="/conversations">
          <ConversationsPage />
        </Route>
        <Route path="/contacts">
          <ContactsPage />
        </Route>
        <Route path="/rules">
          <RulesPage />
        </Route>
        <Route component={NotFound} />
      </Switch>
    </MainLayout>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
