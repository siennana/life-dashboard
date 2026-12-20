import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import App from "./App";
import { IndexRoute } from "./components/MobileNav";
import { ErrorBoundary } from "./ErrorBoundary";
import { ALL_NAV_ITEMS } from "./nav";
import { Bank } from "./pages/Bank";
import { CalendarPage } from "./pages/Calendar";
import { Exercise } from "./pages/Exercise";
import { Health } from "./pages/Health";
import { Home } from "./pages/Home";
import { Finance } from "./pages/Finance";
import { Loans } from "./pages/Loans";
import { Placeholder } from "./pages/Placeholder";
import { PlaidLink } from "./pages/PlaidLink";
import { Projects } from "./pages/Projects";
import { Reading } from "./pages/Reading";
import { Settings } from "./pages/Settings";
import { Stocks, StocksIndexRedirect } from "./pages/Stocks";
import { TagsPage } from "./pages/Tags";
import { Todos } from "./pages/Todos";
// Selectable fonts (Settings > Style), bundled locally — no CDN.
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./index.css";

// Fail fast instead of retrying 3x before surfacing an auth/config error.
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<App />}>
              {/* Mobile: full-screen nav menu. Desktop: redirect to /home. */}
              <Route index element={<IndexRoute />} />
              <Route path="home" element={<Home />} />
              <Route path="todos" element={<Todos />} />
              <Route path="calendar" element={<CalendarPage />} />
              <Route path="finance" element={<Finance />} />
              {/* Bare stocks URL lands on the last-viewed account tab. */}
              <Route path="finance/stocks" element={<StocksIndexRedirect />} />
              <Route path="finance/stocks/:account" element={<Stocks />} />
              <Route path="finance/bank" element={<Bank />} />
              <Route path="finance/loans" element={<Loans />} />
              <Route path="health" element={<Health />} />
              <Route path="health/exercise" element={<Exercise />} />
              {/* Old URL — exercise moved under Health. */}
              <Route path="exercise" element={<Navigate to="/health/exercise" replace />} />
              <Route path="projects" element={<Projects />} />
              <Route path="reading" element={<Reading />} />
              <Route path="settings" element={<Settings />} />
              {/* Hidden utility page for one-time Plaid bank linking. */}
              <Route path="plaid-link" element={<PlaidLink />} />
              {/* Tag editor page — the mobile menu links here; desktop uses
                  the sidebar's Edit Tags drawer instead. */}
              <Route path="tags" element={<TagsPage />} />
              {ALL_NAV_ITEMS.filter((item) => !item.implemented).map((item) => (
                <Route
                  key={item.path}
                  path={item.path.slice(1)}
                  element={<Placeholder title={item.label} />}
                />
              ))}
              <Route path="*" element={<Navigate to="/todos" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
