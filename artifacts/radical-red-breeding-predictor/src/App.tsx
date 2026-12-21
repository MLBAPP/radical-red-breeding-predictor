import { lazy, Suspense, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/rr-app.css';
import { ErrorBoundary } from '@/components/error-boundary';
import BreedingPage from '@/components/breeding-page';
import HeldItemsPage from '@/components/held-items-page';
import MansionShardsPage from '@/components/mansion-shards-page';
const NuzlockePage = lazy(() => import('@/components/nuzlocke-page'));\nconst TeamCheckPage = lazy(() => import('@/components/team-check-page'));
import SettingsPage from '@/components/settings-page';
import SiteHeader from '@/components/site-header';
import { SaveProvider } from '@/contexts/save-context';
import { runDataCounts } from '@/lib/run-data';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import {
  Route,
  Switch,
  useLocation,
  Router as WouterRouter,
} from 'wouter';

const queryClient = new QueryClient();

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function Router() {
  return (
    <SaveProvider>
      <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <div className="rr-app">
          <SiteHeader />
          <main className="rr-main">
            <RoutedErrorBoundary>
              <Suspense fallback={<div className="rr-page rr-loading-page">Loading Nuzlocke tracker…</div>}>
              <Switch>
                <Route path="/" component={BreedingPage} />
                <Route path="/held-items" component={HeldItemsPage} />
                <Route path="/mansion-shards" component={MansionShardsPage} />
                <Route path="/nuzlocke" component={NuzlockePage} />\n                <Route path="/team-check" component={TeamCheckPage} />
                <Route path="/settings" component={SettingsPage} />
                <Route component={NotFound} />
              </Switch>
              </Suspense>
            </RoutedErrorBoundary>
          </main>
          <footer className="rr-global-footer">
            <span>
              Source data: {runDataCounts.encounterRecords.toLocaleString()}{' '}
              location records · {runDataCounts.heldItemSlots.toLocaleString()}{' '}
              held-item slots · {runDataCounts.gameCornerOffers} Game Corner
              offers · {runDataCounts.shardPoolEntries} listed shard options
            </span>
            <span>
              Mansion shard outcomes use the verified one-step and two-step
              species mapping rules for the loaded save.
            </span>
            <span>
              Item guide: 658 location records · 442 overworld · 120 TMs · 8 HMs · 62 Mega Stones · 26 Z-Crystals.
            </span>
          </footer>
        </div>
      </WouterRouter>
    </SaveProvider>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
          <Router />
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
