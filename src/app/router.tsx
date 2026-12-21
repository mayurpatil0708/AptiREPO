import { lazy, Suspense } from 'react'
import { createHashRouter } from 'react-router-dom'
import { RouteError } from './RouteError.tsx'
import { SkeletonCard } from '../components/Status.tsx'

const AppShell = lazy(() => import('./AppShell.tsx').then(m => ({ default: m.AppShell })))

const Home = lazy(() => import('../pages/Home.tsx'))
const Topics = lazy(() => import('../pages/Topics.tsx'))
const Topic = lazy(() => import('../pages/Topic.tsx'))
const Practice = lazy(() => import('../pages/Practice.tsx'))
const MockSetup = lazy(() => import('../pages/MockSetup.tsx'))
const Builder = lazy(() => import('../pages/Builder.tsx'))
const Exam = lazy(() => import('../pages/Exam.tsx'))
const Results = lazy(() => import('../pages/Results.tsx'))
const Review = lazy(() => import('../pages/Review.tsx'))
const Revision = lazy(() => import('../pages/Revision.tsx'))
const Analytics = lazy(() => import('../pages/Analytics.tsx'))
const Report = lazy(() => import('../pages/Report.tsx'))
const Settings = lazy(() => import('../pages/Settings.tsx'))
const NotFound = lazy(() => import('../pages/NotFound.tsx'))

function wrap(node: React.ReactNode) {
  return (
    <Suspense
      fallback={
        <div className="p-6 max-w-4xl mx-auto">
          <SkeletonCard lines={4} />
        </div>
      }
    >
      {node}
    </Suspense>
  )
}

export const router = createHashRouter([
  {
    element: (
      <Suspense fallback={<div className="min-h-dvh p-6 max-w-4xl mx-auto"><SkeletonCard lines={4} /></div>}>
        <AppShell />
      </Suspense>
    ),
    errorElement: <RouteError />,
    children: [
      { path: '/', element: wrap(<Home />) },
      { path: '/topics', element: wrap(<Topics />) },
      { path: '/topics/:topicKey', element: wrap(<Topic />) },
      { path: '/mock', element: wrap(<MockSetup />) },
      { path: '/builder', element: wrap(<Builder />) },
      { path: '/results/:sessionId', element: wrap(<Results />) },
      { path: '/review/:sessionId/:number', element: wrap(<Review />) },
      { path: '/revision', element: wrap(<Revision />) },
      { path: '/analytics', element: wrap(<Analytics />) },
      { path: '/settings', element: wrap(<Settings />) },
      { path: '*', element: wrap(<NotFound />) },
    ],
  },
  { path: '/practice/:sessionId', element: wrap(<Practice />), errorElement: <RouteError /> },
  { path: '/exam/:sessionId', element: wrap(<Exam />), errorElement: <RouteError /> },
  { path: '/analytics/report', element: wrap(<Report />), errorElement: <RouteError /> },
])
