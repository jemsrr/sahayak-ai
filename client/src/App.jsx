import { Lock } from 'lucide-react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router';
import AppLayout from './components/AppLayout.jsx';
import { ToastProvider } from './components/Toast.jsx';
import { EmptyState, PageLoader } from './components/ui.jsx';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import AISettingsPage from './pages/AISettingsPage.jsx';
import { AcceptInvitePage, LoginPage, RegisterPage } from './pages/AuthPages.jsx';
import BotDetailPage from './pages/BotDetailPage.jsx';
import BotsPage from './pages/BotsPage.jsx';
import InboxPage from './pages/InboxPage.jsx';
import OverviewPage from './pages/OverviewPage.jsx';
import TeamPage from './pages/TeamPage.jsx';

/** Shows the pages once it's known whether someone is signed in. */
function SessionGate({ children }) {
  const { loading, offline } = useAuth();
  return loading ? <PageLoader message={offline && "Can't reach the server. Trying again…"} /> : children;
}

function RequireAuth({ children }) {
  const { user } = useAuth();
  const location = useLocation();
  return user ? children : <Navigate to="/login" replace state={{ from: location.pathname }} />;
}

function GuestOnly({ children }) {
  return useAuth().user ? <Navigate to="/" replace /> : children;
}

/** Agents work in the Inbox. The server doesn't give them the data of these pages either. */
function ManagersOnly({ children }) {
  if (useAuth().canManage) return children;
  return (
    <EmptyState
      icon={Lock}
      title="This page is for owners and admins"
      description="Ask the owner of your workspace if something needs to change here."
      action={
        <Link to="/inbox" className="text-sm font-medium text-indigo-600 hover:underline">
          Go to the Inbox
        </Link>
      }
    />
  );
}

function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <p className="text-sm font-semibold text-indigo-600">404</p>
      <h1 className="mt-2 text-2xl font-semibold">Page not found</h1>
      <Link to="/" className="mt-4 text-sm font-medium text-indigo-600 hover:underline">
        Back to the dashboard
      </Link>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <SessionGate>
            <Routes>
              <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
              <Route path="/register" element={<GuestOnly><RegisterPage /></GuestOnly>} />
              <Route path="/invite" element={<AcceptInvitePage />} />
              <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
                <Route index element={<OverviewPage />} />
                <Route path="bots" element={<ManagersOnly><BotsPage /></ManagersOnly>} />
                <Route path="bots/:botId" element={<ManagersOnly><BotDetailPage /></ManagersOnly>} />
                <Route path="inbox" element={<InboxPage />} />
                <Route path="inbox/:conversationId" element={<InboxPage />} />
                <Route path="settings/team" element={<TeamPage />} />
                <Route path="settings/ai" element={<ManagersOnly><AISettingsPage /></ManagersOnly>} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </SessionGate>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
