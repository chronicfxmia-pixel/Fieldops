import { Switch, Route, Router } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { Shell } from "@/components/common";
import Dashboard from "@/pages/dashboard";
import Projects from "@/pages/projects";
import ProjectDetail from "@/pages/project-detail";
import InboxPage from "@/pages/inbox";
import { EstimatesList, EstimateDetail } from "@/pages/estimates";
import Library from "@/pages/library";
import SettingsPage from "@/pages/settings";
import { AuthGate } from "@/lib/auth";
import { lazy, Suspense } from "react";
import { Loading } from "@/components/common";
const Takeoff = lazy(() => import("@/pages/takeoff"));
const TakeoffRoute = () => <Suspense fallback={<Loading />}><Takeoff /></Suspense>;
const Vendors = lazy(() => import("@/pages/vendors"));
const VendorsRoute = () => <Suspense fallback={<Loading />}><Vendors /></Suspense>;
const Accounting = lazy(() => import("@/pages/accounting"));
const AccountingRoute = () => <Suspense fallback={<Loading />}><Accounting /></Suspense>;
const CalendarPage = lazy(() => import("@/pages/calendar"));
const CalendarRoute = () => <Suspense fallback={<Loading />}><CalendarPage /></Suspense>;
const SchedulePage = lazy(() => import("@/pages/schedule"));
const ScheduleRoute = () => <Suspense fallback={<Loading />}><SchedulePage /></Suspense>;
const Drawings = lazy(() => import("@/pages/drawings"));
const DrawingsRoute = () => <Suspense fallback={<Loading />}><Drawings /></Suspense>;

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <AuthGate>
        <Router hook={useHashLocation}>
          <Shell>
            <Switch>
              <Route path="/" component={Dashboard} />
              <Route path="/inbox" component={InboxPage} />
              <Route path="/projects" component={Projects} />
              <Route path="/calendar" component={CalendarRoute} />
              <Route path="/schedule" component={ScheduleRoute} />
              <Route path="/accounting" component={AccountingRoute} />
              <Route path="/vendors" component={VendorsRoute} />
              <Route path="/projects/:id/drawings" component={DrawingsRoute} />
              <Route path="/projects/:id" component={ProjectDetail} />
              <Route path="/estimates" component={EstimatesList} />
              <Route path="/estimates/:id/takeoff" component={TakeoffRoute} />
              <Route path="/estimates/:id" component={EstimateDetail} />
              <Route path="/library" component={Library} />
              <Route path="/settings" component={SettingsPage} />
              <Route component={NotFound} />
            </Switch>
          </Shell>
        </Router>
        </AuthGate>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
export default App;
