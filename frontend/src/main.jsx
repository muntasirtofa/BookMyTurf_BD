import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, useRouteError } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { Layout } from './components/layout.jsx';
import { loading, page, watchLinks } from './lib/ahead.js';
import { ApiError } from './lib/api.js';
import './index.css';
import Home from './pages/home.jsx';

const auth = () => import('./pages/auth.jsx');
const info = () => import('./pages/info.jsx');
const pay = () => import('./pages/payment.jsx');
const Turfs = page('/turfs', () => import('./pages/turfs.jsx')), Turf = page(/^\/turfs\/\d+$/, () => import('./pages/turf.jsx')), Events = page('/events', () => import('./pages/events.jsx'));
const Blog = page('/blog', () => import('./pages/blog.jsx')), Article = page(/^\/blog\/\d+$/, () => import('./pages/blog.jsx'), 'Article');
const Login = page('/login', auth, 'Login'), Signup = page('/signup', auth, 'Signup'), Forgot = page('/forgot', auth, 'Forgot');
const About = page('/about', info, 'About'), Services = page('/services', info, 'Services'), Contact = page('/contact', info, 'Contact'), Missing = page('', info, 'Missing');
const Checkout = page(/^\/checkout\//, pay, 'Checkout'), Result = page(/^\/payment\//, pay, 'Result');
const Shell = page(/^\/app/, () => import('./pages/app/shell.jsx')), Feed = page('/app/feed', () => import('./pages/app/feed.jsx')), CreateGame = page('/app/create', () => import('./pages/app/create.jsx')), Bookings = page('/app/bookings', () => import('./pages/app/bookings.jsx')), Card = page('/app/card', () => import('./pages/app/card.jsx'));
const Friends = page('/app/friends', () => import('./pages/app/friends.jsx')), Chat = page('/app/chat', () => import('./pages/app/chat.jsx')), Reviews = page('/app/reviews', () => import('./pages/app/reviews.jsx')), Posts = page('/app/posts', () => import('./pages/app/posts.jsx')), Profile = page(/^\/(app|owner|admin)\/account$/, () => import('./pages/app/profile.jsx'));
const owner = import.meta.glob('./pages/owner/*.jsx'), admin = import.meta.glob('./pages/admin/*.jsx');
const panel = (path, files, dir, first, names) => {
  const El = Object.fromEntries(['shell', ...names].map((n) => [n, page(n === 'shell' ? new RegExp(`^${path}`) : `${path}/${n}`, files[`./pages/${dir}/${n}.jsx`])]));
  return { path, element: <El.shell />, children: [
    { index: true, element: <Navigate to={first} replace /> }, ...names.map((n) => { const Page = El[n]; return { path: n, element: <Page /> }; }),
    { path: 'account', element: <Profile /> }, { path: '*', element: <Navigate to={`${path}/${first}`} replace /> }] };
};

function Crash() {
  console.error(useRouteError());
  return (
    <main className="wrap grid min-h-dvh place-content-center justify-items-start gap-4">
      <h1 className="display text-6xl">Something broke</h1><p className="text-mist">The page could not load. Reloading usually fixes it.</p>
      <button className="btn btn-main" onClick={() => location.reload()}>Reload the page</button>
    </main>
  );
}

const router = createBrowserRouter([{
  element: <Layout />, errorElement: <Crash />, children: [
    { path: '/', element: <Home /> }, { path: '/turfs', element: <Turfs /> }, { path: '/turfs/:id', element: <Turf /> }, { path: '/events', element: <Events /> },
    { path: '/services', element: <Services /> }, { path: '/about', element: <About /> }, { path: '/contact', element: <Contact /> },
    { path: '/blog', element: <Blog /> }, { path: '/blog/:id', element: <Article /> },
    { path: '/login', element: <Login /> }, { path: '/signup', element: <Signup /> }, { path: '/forgot', element: <Forgot /> },
    { path: '/checkout/:tran', element: <Checkout /> }, { path: '/payment/:tran', element: <Result /> },
    { path: '/app', element: <Shell />, children: [
      { index: true, element: <Navigate to="feed" replace /> }, { path: 'feed', element: <Feed /> }, { path: 'create', element: <CreateGame /> }, { path: 'bookings', element: <Bookings /> },
      { path: 'card', element: <Card /> }, { path: 'friends', element: <Friends /> }, { path: 'chat', element: <Chat /> }, { path: 'reviews', element: <Reviews /> }, { path: 'posts', element: <Posts /> }, { path: 'account', element: <Profile /> }, { path: '*', element: <Navigate to="/app/feed" replace /> },
    ] },
    panel('/owner', owner, 'owner', 'bookings', ['bookings', 'calendar', 'turfs', 'money', 'tournaments', 'coupons', 'customers', 'stats']),
    panel('/admin', admin, 'admin', 'overview', ['overview', 'content', 'users', 'reports', 'messages', 'announcements', 'log']),
    { path: '*', element: <Missing /> },
  ],
}], { basename: import.meta.env.BASE_URL });

// The login ran out or was ended elsewhere: forget who was logged in, so private pages ask for it again.
const ended = (e) => { if (e instanceof ApiError && e.status === 401 && client.getQueryData(['session'])) client.setQueryData(['session'], null); };
const client = new QueryClient({
  queryCache: new QueryCache({ onError: ended }), mutationCache: new MutationCache({ onError: ended }),
  // Actions fail straight away without a connection, instead of waiting quietly and running later.
  defaultOptions: { mutations: { networkMode: 'always' }, queries: { staleTime: 20_000, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500) } },
});

watchLinks(client);
// After an update of the site, an open tab may ask for a file that is gone. Loading the page again fixes that.
addEventListener('vite:preloadError', (e) => {
  const last = Number(sessionStorage.getItem('bmt-reload'));
  if (!loading.get() || Date.now() - last < 60_000 || !navigator.onLine) return;   // not while someone only points at a link
  e.preventDefault(); sessionStorage.setItem('bmt-reload', Date.now()); location.reload();
});

createRoot(document.getElementById('root')).render(
  <QueryClientProvider client={client}><MotionConfig reducedMotion="user"><RouterProvider router={router} /></MotionConfig></QueryClientProvider>,
);
