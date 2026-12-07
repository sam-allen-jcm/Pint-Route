import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth";
import { AuthPage } from "./pages/AuthPage";
import { CrawlCreatePage } from "./pages/CrawlCreatePage";
import { HomePage } from "./pages/HomePage";
import { CookiesPage } from "./pages/legal/CookiesPage";
import { PrivacyPage } from "./pages/legal/PrivacyPage";
import { TermsPage } from "./pages/legal/TermsPage";
import { ForgotPasswordPage, ResetPasswordPage } from "./pages/PasswordResetPages";
import { AccountPage } from "./pages/AccountPage";
import { AdminVenuesPage } from "./pages/AdminVenuesPage";
import { AdminCrawlsPage } from "./pages/admin/AdminCrawlsPage";
import { AdminLogPage, AdminOverviewPage } from "./pages/admin/AdminOverviewPage";
import { AdminPubsPage } from "./pages/admin/AdminPubsPage";
import { AdminReviewPage } from "./pages/admin/AdminReviewPage";
import { AdminPubPage } from "./pages/admin/AdminPubPage";
import { AdminUserPage, AdminUsersPage } from "./pages/admin/AdminUsersPage";
import { RegionPage } from "./pages/RegionPage";

import { VenuePage } from "./pages/VenuePage";
import { VenueSearchPage } from "./pages/VenueSearchPage";
import { CommunityPage } from "./pages/CommunityPage";
import { VerifyEmailPage } from "./pages/VerifyEmailPage";
import { StatsPage } from "./pages/StatsPage";
import { CrawlPage } from "./pages/CrawlPage";
import { NotFound } from "./pages/NotFound";
import "./styles.css";

// The pub map uses MapLibre (large): downloaded only when it's opened.
const VenueMapPage = lazy(() => import("./pages/VenueMapPage").then((m) => ({ default: m.VenueMapPage })));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/crawls/new" element={<CrawlCreatePage />} />
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/community" element={<CommunityPage />} />
          <Route path="/pubs" element={<VenueSearchPage />} />
          <Route
            path="/pubs/map"
            element={
              <Suspense fallback={<main className="page center muted">Loading map…</main>}>
                <VenueMapPage />
              </Suspense>
            }
          />
          <Route path="/pubs/region/:region" element={<RegionPage />} />
          <Route path="/pubs/:area" element={<VenueSearchPage />} />
          <Route path="/v/:slug" element={<VenuePage />} />
          <Route path="/admin" element={<AdminOverviewPage />} />
          <Route path="/admin/review" element={<AdminReviewPage />} />
          <Route path="/admin/pubs" element={<AdminPubsPage />} />
          <Route path="/admin/pubs/:slug" element={<AdminPubPage />} />
          <Route path="/admin/imports" element={<AdminVenuesPage />} />
          <Route path="/admin/venues" element={<Navigate to="/admin/imports" replace />} />
          <Route path="/admin/users" element={<AdminUsersPage />} />
          <Route path="/admin/users/:id" element={<AdminUserPage />} />
          <Route path="/admin/crawls" element={<AdminCrawlsPage />} />
          <Route path="/admin/log" element={<AdminLogPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/cookies" element={<CookiesPage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/c/:slug" element={<CrawlPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
