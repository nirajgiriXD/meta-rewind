import { Navigate, Route, Routes } from 'react-router-dom';
import type { Overview } from '../server/types.ts';
import { useApi } from './api.ts';
import { OverviewContext } from './owner.tsx';
import { ErrorBox, Spinner } from './components/Spinner.tsx';
import { RewindDock } from './components/RewindDock.tsx';
import Home from './pages/Home.tsx';
import Memories from './pages/Memories.tsx';
import SearchPage from './pages/Search.tsx';
import Messenger from './messenger/Messenger.tsx';
import FacebookLayout from './facebook/FacebookLayout.tsx';
import FbProfile from './facebook/Profile.tsx';
import FbPhotos from './facebook/Photos.tsx';
import FbFriends from './facebook/Friends.tsx';
import FbAbout from './facebook/About.tsx';
import FbFeed from './facebook/Feed.tsx';
import FbInformation from './facebook/Information.tsx';
import InstagramLayout from './instagram/InstagramLayout.tsx';
import IgProfile from './instagram/IgProfile.tsx';
import IgFollowers from './instagram/Followers.tsx';
import IgActivity from './instagram/Activity.tsx';
import StoryViewer from './instagram/StoryViewer.tsx';
import Direct from './instagram/Direct.tsx';

export default function App() {
  const { data, error } = useApi<Overview>('/api/overview');
  if (error) return <ErrorBox error={`${error}. Is the server running? Start it with "npm run dev".`} />;
  if (!data) return <Spinner label="Opening your archive…" />;
  return (
    <OverviewContext.Provider value={data}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/memories" element={<Memories />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/messenger" element={<Messenger />} />
        <Route path="/messenger/:threadId" element={<Messenger />} />
        <Route path="/facebook" element={<FacebookLayout />}>
          <Route index element={<FbFeed />} />
          <Route path="profile" element={<FbProfile tab="posts" />} />
          <Route path="about" element={<FbProfile tab="about"><FbAbout /></FbProfile>} />
          <Route path="friends" element={<FbProfile tab="friends"><FbFriends /></FbProfile>} />
          <Route path="photos" element={<FbProfile tab="photos"><FbPhotos /></FbProfile>} />
          <Route path="photos/:albumId" element={<FbProfile tab="photos"><FbPhotos /></FbProfile>} />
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
      <RewindDock />
    </OverviewContext.Provider>
  );
}
