// Shapes shared by the server and the web app (the web app imports these as types only).

export type Platform = 'facebook' | 'messenger' | 'instagram';

export interface SourceInfo {
  id: string; // folder name inside data/
  platform: Platform;
  format: 'html' | 'json' | 'mixed';
  generatedFor?: string;
}

export type MediaKind = 'image' | 'video' | 'audio' | 'file' | 'sticker' | 'gif';

export interface MediaRef {
  url: string;
  kind: MediaKind;
  name?: string;
}

export interface Reaction {
  emoji: string;
  actor: string;
  time?: number;
}

export interface Share {
  title?: string;
  text?: string;
  url?: string;
}

export type MessageKind = 'text' | 'media' | 'link' | 'call' | 'system' | 'unsent';

export interface Message {
  id: string;
  sender: string;
  time: number; // epoch ms
  text?: string;
  media: MediaRef[];
  reactions: Reaction[];
  share?: Share;
  kind: MessageKind;
  callInfo?: string;
  source: 'facebook' | 'e2ee' | 'instagram';
}

export type ChatApp = 'messenger' | 'instagram';
export type ThreadFolder = 'inbox' | 'archived' | 'filtered' | 'requests' | 'e2ee';

export interface ThreadSummary {
  id: string;
  app: ChatApp;
  title: string;
  participants: string[];
  isGroup: boolean;
  folder: ThreadFolder;
  sources: Array<'facebook' | 'e2ee' | 'instagram'>;
  messageCount: number;
  firstTime?: number;
  lastTime?: number;
  lastSnippet?: string;
  lastSender?: string;
  mediaCount: number;
  photo?: string; // the chat's own picture, when the export has one
}

export type ThreadFilter = 'inbox' | 'groups' | 'archived' | 'requests';

/** One page of the chat list. Counts cover the whole list, so the filter chips can show them. */
export interface ThreadPage {
  total: number;
  offset: number;
  counts: { groups: number; archived: number; requests: number };
  threads: ThreadSummary[];
}

/** A photo, video or file in a chat, with the position of the message it came from. */
export interface ThreadMediaItem {
  index: number;
  time: number;
  sender: string;
  media: MediaRef;
}

export interface MessagePage {
  start: number;
  total: number;
  messages: Message[];
}

export interface Field {
  label: string;
  value: string;
  href?: string;
}

/** One record on a generic "Download your information" page. */
export interface Entry {
  title?: string;
  time?: number;
  timeText?: string;
  text: string[];
  fields: Field[];
  media: MediaRef[];
  links: { text: string; href: string }[];
}

export interface PageData {
  title: string;
  subtitle?: string;
  total: number;
  offset: number;
  entries: Entry[];
}

export interface BrowseNode {
  name: string;
  path?: string; // set on pages: "<sourceId>/<relative path>"
  children?: BrowseNode[];
}

export interface Owner {
  names: string[]; // every display name / username that means "me"
  displayName: string;
  username?: string;
  avatar?: string; // your own profile picture (other people's are not in Meta's exports)
}

export interface Overview {
  owner: Owner;
  sources: SourceInfo[];
  stats: {
    facebook?: { friends: number; posts: number; photos: number; threads: number; messages: number };
    messenger?: { threads: number; messages: number };
    instagram?: { posts: number; stories: number; followers: number; following: number; threads: number; messages: number };
  };
}

/** Chat activity numbers for the stats page. `year` null means all years. */
export interface Stats {
  year: number | null;
  years: number[];
  totals: { messages: number; sent: number; received: number; chats: number; photos: number; videos: number; voice: number; calls: number; activeDays: number };
  perYear: { year: number; messages: number; sent: number; received: number }[];
  hours: number[];
  weekdays: number[];
  topChats: { id: string; app: ChatApp; title: string; photo?: string; people: string[]; isGroup: boolean; messages: number; sent: number }[];
  busiestDay: { date: string; messages: number; chats: number; link: string } | null;
  first: { time: number; sender: string; title: string; text?: string; link: string } | null;
}

export interface FbProfile {
  name: string;
  avatar?: string;
  cover?: string;
  fields: Field[];
  intro: { icon: string; text: string }[];
  friendCount: number;
}

export interface Post {
  id: string;
  title?: string;
  text?: string;
  time?: number;
  media: MediaRef[];
  place?: string;
  fields: Field[];
}

export interface Album {
  id: string;
  name: string;
  cover?: string;
  count: number;
  photos: { media: MediaRef; time?: number; description?: string; fields: Field[] }[];
}

export interface Person {
  name: string;
  time?: number;
  href?: string;
}

export interface FbFriends {
  friends: Person[];
  removed: Person[];
  sentRequests: Person[];
  receivedRequests: Person[];
  following: Person[];
}

export interface IgProfile {
  username: string;
  name: string;
  avatar?: string;
  bio?: string;
  website?: string;
  fields: Field[];
  postCount: number;
  followerCount: number;
  followingCount: number;
}

export interface Story {
  id: string;
  media: MediaRef;
  time?: number;
  caption?: string;
}

export interface SearchHit {
  threadId: string;
  app: ChatApp;
  threadTitle: string;
  index: number;
  message: Message;
}

/** A search match outside the chats: a post, a photo, a story or a person. */
export interface ArchiveHit {
  kind: 'fb-post' | 'fb-photo' | 'ig-post' | 'ig-story' | 'friend' | 'follower' | 'following';
  group: 'posts' | 'people';
  title: string;
  text?: string;
  time?: number;
  media?: MediaRef;
  link: string;
}

export interface Memory {
  year: number;
  kind: 'post' | 'photo' | 'story' | 'ig-post' | 'friend' | 'follower' | 'chat';
  title: string;
  time: number;
  media: MediaRef[];
  text?: string;
  link: string;
  /** The person (friend, follower) or chat the memory is about. */
  who?: string;
  /** Chat members, for the chat's picture. */
  people?: string[];
  /** Messages sent that day, for chats. */
  count?: number;
  /** Chat picture, when the chat has one. */
  photo?: string;
  app?: ChatApp;
}
