import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { ThemeProvider } from './components/theme-provider.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { SettingsProvider } from './context/SettingsContext.jsx';
import Navbar from './components/ui/navbar.jsx';
import Backdrop from './components/Backdrop.jsx';
import ItemTooltip from './components/ItemTooltip.jsx';
import KeepFocus from './components/KeepFocus.jsx';
import KeepPlace from './components/KeepPlace.jsx';
import Footer from './components/ui/footer.jsx';
import RecoveryBoundary from './components/RecoveryBoundary.jsx';
import Home from './pages/Home.jsx';
import Marketplace from './pages/Marketplace.jsx';

const Contribute = lazy(() => import('./pages/Contribute.jsx'));
const Login = lazy(() => import('./pages/Login.jsx'));
const CharacterManager = lazy(() => import('./pages/CharacterManager.jsx'));
const BuildExplorer = lazy(() => import('./pages/BuildExplorer.jsx'));
const SetPage = lazy(() => import('./pages/SetPage.jsx'));
const ItemPage = lazy(() => import('./pages/ItemPage.jsx'));
const CharacterPage = lazy(() => import('./pages/CharacterPage.jsx'));
const BuildEditor = lazy(() => import('./pages/BuildEditor.jsx'));
const RequestEditor = lazy(() => import('./pages/RequestEditor.jsx'));
const BuildPage = lazy(() => import('./pages/BuildPage.jsx'));
const TraitTracker = lazy(() => import('./pages/TraitTracker.jsx'));
const RequestBoard = lazy(() => import('./pages/RequestBoard.jsx'));
const RequestDetails = lazy(() => import('./pages/RequestBoard.jsx').then(module => ({ default: module.RequestDetails })));
const MyOrders = lazy(() => import('./pages/MyOrders.jsx'));
const accountPage = name => lazy(() => import('./pages/Account.jsx').then(module => ({ default: module[name] })));
const Account = accountPage('Account');
const ForgotPassword = accountPage('ForgotPassword');
const ResetPassword = accountPage('ResetPassword');
const ConfirmEmail = accountPage('ConfirmEmail');
const Moderation = lazy(() => import('./pages/Moderation.jsx'));
const NotFound = lazy(() => import('./pages/NotFound.jsx'));

function AppRoutes() {
  const location = useLocation();
  return <RecoveryBoundary resetKey={location.key} navigation={<Navbar />}>
    <Suspense fallback={<div className="exchange-page"><Navbar /><main className="exchange-container py-8" role="status">Loading page…</main></div>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/contribute" element={<Contribute />} />
        <Route path="/login" element={<Login />} />
        <Route path="/account" element={<Account />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/confirm-email" element={<ConfirmEmail />} />
        <Route path="/marketplace" element={<Marketplace />} />
        <Route path="/requests" element={<RequestBoard />} />
        <Route path="/requests/new" element={<RequestEditor />} />
        <Route path="/requests/:id" element={<RequestDetails />} />
        <Route path="/my-orders" element={<MyOrders />} />
        <Route path="/requests/my-orders" element={<MyOrders />} />
        <Route path="/builds" element={<BuildExplorer />} />
        <Route path="/sets/:setName" element={<SetPage />} />
        <Route path="/items/:itemId" element={<ItemPage />} />
        <Route path="/builds/new" element={<BuildEditor key="new" />} />
        <Route path="/builds/:buildId/edit" element={<BuildEditor key="edit" />} />
        <Route path="/builds/:buildId" element={<BuildPage />} />
        <Route path="/traits" element={<TraitTracker />} />
        <Route path="/characters" element={<CharacterManager />} />
        <Route path="/characters/:characterId" element={<CharacterPage />} />
        <Route path="/moderation" element={<Moderation />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  </RecoveryBoundary>;
}

export default function App() {
  return <RecoveryBoundary>
    <ThemeProvider defaultTheme="dark">
      <AuthProvider><SettingsProvider><BrowserRouter>
        <Backdrop /><KeepFocus /><KeepPlace /><AppRoutes /><Footer /><ItemTooltip />
      </BrowserRouter></SettingsProvider></AuthProvider>
    </ThemeProvider>
  </RecoveryBoundary>;
}
