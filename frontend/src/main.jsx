import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, useRouteError } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { Layout } from './components/layout.jsx';
import { ApiError } from './lib/api.js';
import './index.css';
import Home from './pages/home.jsx';

const page = (load, name = 'default') => lazy(() => load().then((m) => ({ default: m[name] })));
const auth = () => import('./pages/auth.jsx');
const info = () => import('./pages/info.jsx');
const pay = () => import('./pages/payment.jsx');
const Turfs = page(() => import('./pages/turfs.jsx')), Turf = page(() => import('./pages/turf.jsx')), Events = page(() => import('./pages/events.jsx'));
const Blog = page(() => import('./pages/blog.jsx')), Article = page(() => import('./pages/blog.jsx'), 'Article');
const Login = page(auth, 'Login'), Signup = page(auth, 'Signup'), Forgot = page(auth, 'Forgot');
const About = page(info, 'About'), Services = page(info, 'Services'), Contact = page(info, 'Contact'), Missing = page(info, 'Missing');
const Checkout = page(pay, 'Checkout'), Result = page(pay, 'Result');
const Shell = page(() => import('./pages/app/shell.jsx')), Feed = page(() => import('./pages/app/feed.jsx')), CreateGame = page(() => import('./pages/app/create.jsx')), Bookings = page(() => import('./pages/app/bookings.jsx')), Card = page(() => import('./pages/app/card.jsx'));
const Friends = page(() => import('./pages/app/friends.jsx')), Chat = page(() => import('./pages/app/chat.jsx')), Reviews = page(() => import('./pages/app/reviews.jsx')), Posts = page(() => import('./pages/app/posts.jsx')), Profile = page(() => import('./pages/app/profile.jsx'));
const owner = import.meta.glob('./pages/owner/*.jsx'), admin = import.meta.glob('./pages/admin/*.jsx');
const panel = (path, files, dir, first, names) => {
  const El = Object.fromEntries(['shell', ...names].map((n) => [n, page(files[`./pages/${dir}/${n}.jsx`])]));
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
}]);

const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 20_000, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500) } },
});

createRoot(document.getElementById('root')).render(
  <QueryClientProvider client={client}><MotionConfig reducedMotion="user"><RouterProvider router={router} /></MotionConfig></QueryClientProvider>,
);
