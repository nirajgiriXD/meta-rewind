import { ChatScreen } from '../messenger/Messenger.tsx';
import { useOverview } from '../owner.tsx';

export default function Direct() {
  const o = useOverview();
  return <ChatScreen app="instagram" base="/instagram/direct" variant="instagram" title={o.owner.username ?? 'Messages'} />;
}
