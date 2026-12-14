import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import type { Overview } from '../server/types.ts';
import { useApi } from './api.ts';
import { OverviewContext } from './owner.tsx';
import { ErrorBox, Spinner } from './components/Spinner.tsx';
import { RewindDock } from './components/RewindDock.tsx';
import Home from './pages/Home.tsx';

// Each page is downloaded the first time it is opened.
const Memories = lazy(() => import('./pages/Memories.tsx'));
const SearchPage = lazy(() => import('./pages/Search.tsx'));
const StatsPage = lazy(() => import('./pages/Stats.tsx'));
const Messenger = lazy(() => import('./messenger/Messenger.tsx'));
const FacebookLayout = lazy(() => import('./facebook/FacebookLayout.tsx'));
const FbProfile = lazy(() => import('./facebook/Profile.tsx'));
const FbPhotos = lazy(() => import('./facebook/Photos.tsx'));
const FbFriends = lazy(() => import('./facebook/Friends.tsx'));
const FbAbout = lazy(() => import('./facebook/About.tsx'));
const FbFeed = lazy(() => import('./facebook/Feed.tsx'));
const FbInformation = lazy(() => import('./facebook/Information.tsx'));
const FbOnThisDay = lazy(() => import('./facebook/OnThisDay.tsx'));
const InstagramLayout = lazy(() => import('./instagram/InstagramLayout.tsx'));
const IgProfile = lazy(() => import('./instagram/IgProfile.tsx'));
const IgFollowers = lazy(() => import('./instagram/Followers.tsx'));
const IgActivity = lazy(() => import('./instagram/Activity.tsx'));
const StoryViewer = lazy(() => import('./instagram/StoryViewer.tsx'));
const Direct = lazy(() => import('./instagram/Direct.tsx'));

export default function App() {
  const { data, error } = useApi<Overview>('/api/overview');
  if (error) return <ErrorBox error={`${error}. Is the server running? Start it with "npm run dev".`} />;
  if (!data) return <Spinner label="Opening your archive…" />;
  return (
    <OverviewContext.Provider value={data}>
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/memories" element={<Memories />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/messenger" element={<Messenger />} />
          <Route path="/messenger/:threadId" element={<Messenger />} />
          <Route path="/facebook" element={<FacebookLayout />}>
            <Route index element={<FbFeed />} />
            <Route path="profile" element={<FbProfile tab="posts" />} />
            <Route path="about" element={<FbProfile tab="about"><FbAbout /></FbProfile>} />
            <Route path="friends" element={<FbProfile tab="friends"><FbFriends /></FbProfile>} />
            <Route path="photos" element={<FbProfile tab="photos"><FbPhotos /></FbProfile>} />
            <Route path="photos/:albumId" element={<FbProfile tab="photos"><FbPhotos /></FbProfile>} />
            <Route path="memories" element={<FbOnThisDay />} />
            <Route path="information/*" element={<FbInformation />} />
          </Route>
          <Route path="/instagram" element={<InstagramLayout />}>
            <Route index element={<IgProfile />} />
            <Route path="p/:postId" element={<IgProfile />} />
            <Route path="followers" element={<IgFollowers />} />
            <Route path="direct" element={<Direct />} />
            <Route path="direct/:threadId" element={<Direct />} />
            <Route path="activity/*" element={<IgActivity />} />
          </Route>
          <Route path="/instagram/stories/:storyId" element={<StoryViewer />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <RewindDock />
    </OverviewContext.Provider>
  );
}
