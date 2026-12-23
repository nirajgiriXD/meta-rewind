import fs from 'node:fs';
import path from 'node:path';
import type {
  Album, BrowseNode, ChatApp, Entry, FbFriends, FbProfile, Field, IgProfile, Memory, Message, Overview, PageData,
  ArchiveHit, Person, Post, SearchHit, Stats, Story, ThreadMediaItem, ThreadSummary,
} from './types.ts';
import { mediaRef, scanSources, type Source } from './scan.ts';
import { parsePage, type ParsedPage } from './parse/dyi-html.ts';
import { parseJsonPage } from './parse/dyi-json.ts';
import { parseE2eeThread, parseHtmlThread, parseJsonThread, type RawThread } from './parse/messages.ts';
import { humanize, normName, shortId } from './util/text.ts';
import { homeZone, localDate, localParts, type Zone } from './util/time.ts';
import { ChatCache } from './chat-cache.ts';

const THREAD_FOLDERS = new Set(['inbox', 'archived_threads', 'filtered_threads', 'message_requests', 'e2ee_cutover']);

interface Thread {
  summary: ThreadSummary;
  messages: Message[];
  lower: string[]; // lower-cased text per message, for search
}

function memo<T>(fn: () => T): () => T {
  let done = false;
  let value: T;
  return () => {
    if (!done) {
      value = fn();
      done = true;
    }
    return value;
  };
}

export class Store {
  sources: Source[] = [];
  private files = new Map<string, string[]>();
  private threads = new Map<string, Thread>();
  private pageCache = new Map<string, ParsedPage>();
  ownerNames = new Set<string>();
  ownerDisplay = '';
  ownerUsername?: string;
  private cacheNote = '';

  load() {
    const t0 = Date.now();
    this.sources = scanSources();
    this.detectOwner();
    this.loadThreads();
    console.log(
      `[meta-rewind] ${this.sources.length} export(s): ${this.sources.map((s) => `${s.platform} (${s.format})`).join(', ') || 'none'}; ` +
        `${this.threads.size} chats loaded in ${Date.now() - t0} ms (${this.cacheNote})`,
    );
  }

  // ------------------------------------------------------------ files

  private allFiles(src: Source): string[] {
    let list = this.files.get(src.id);
    if (!list) {
      list = [];
      const walk = (dir: string, rel: string) => {
        for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
          const r = rel ? `${rel}/${d.name}` : d.name;
          if (d.isDirectory()) walk(path.join(dir, d.name), r);
          else list!.push(r);
        }
      };
      walk(src.root, '');
      this.files.set(src.id, list);
    }
    return list;
  }

  private find(platform: Source['platform'], re: RegExp): { src: Source; rel: string }[] {
    const out: { src: Source; rel: string }[] = [];
    for (const src of this.sources.filter((s) => s.platform === platform)) {
      for (const rel of this.allFiles(src)) if (re.test(rel)) out.push({ src, rel });
    }
    return out.sort((a, b) => a.rel.localeCompare(b.rel, undefined, { numeric: true }));
  }

  page(src: Source, rel: string): ParsedPage {
    const key = `${src.id}/${rel}`;
    let p = this.pageCache.get(key);
    if (!p) {
      p = rel.endsWith('.json') ? parseJsonPage(src, rel) : parsePage(src, rel);
      this.pageCache.set(key, p);
      if (this.pageCache.size > 40) this.pageCache.delete(this.pageCache.keys().next().value!);
    }
    return p;
  }

  /** A page, or undefined when its file is damaged: one bad file must not take the whole app down. */
  private readable(src: Source, rel: string): ParsedPage | undefined {
    try {
      return this.page(src, rel);
    } catch (e) {
      console.warn(`[meta-rewind] could not read ${rel}:`, (e as Error).message);
      return undefined;
    }
  }

  private entriesOf(platform: Source['platform'], re: RegExp): Entry[] {
    return this.find(platform, re).flatMap(({ src, rel }) => this.readable(src, rel)?.entries ?? []);
  }

  // ------------------------------------------------------------ owner

  private detectOwner() {
    for (const s of this.sources) if (s.generatedFor) this.ownerNames.add(s.generatedFor);
    const fbName = this.sources.find((s) => s.platform === 'facebook')?.generatedFor;
    const ig = this.sources.find((s) => s.platform === 'instagram');
    if (ig?.generatedFor) this.ownerUsername = ig.generatedFor;
    // The encrypted Messenger export has no header. The owner is the one person in every chat.
    const m = this.sources.find((s) => s.platform === 'messenger');
    if (m) {
      const counts = new Map<string, number>();
      const friends = new Set<string>(); // a chat between two people is named after the other one
      let n = 0;
      for (const rel of this.allFiles(m).filter((f) => f.endsWith('.json') && !f.includes('/')).slice(0, 40)) {
        try {
          const j = JSON.parse(fs.readFileSync(path.join(m.root, rel), 'utf8'));
          if (!Array.isArray(j.participants)) continue;
          n++;
          for (const p of j.participants as string[]) counts.set(p, (counts.get(p) ?? 0) + 1);
          if (j.participants.length === 2) friends.add(normName(String(j.threadName ?? '').replace(/_\d+$/, '')));
        } catch { /* not a thread file */ }
      }
      const always = n > 1 ? [...counts].filter(([, c]) => c === n).map(([name]) => name) : [];
      // With only a few chats, a friend can be in all of them too.
      const me = always.filter((name) => !friends.has(normName(name)));
      for (const name of me.length ? me : always) this.ownerNames.add(name);
    }
    // JSON exports have no header page: read the name and username from the profile files.
    const fbJsonName = fbName ? undefined : this.entriesOf('facebook', /profile_information\/profile_information\.json$/)[0]?.title;
    if (fbJsonName) this.ownerNames.add(fbJsonName);
    if (ig && !this.ownerUsername) {
      const username = this.igProfileFields().find((f) => /^username$/i.test(f.label))?.value;
      if (username) {
        this.ownerUsername = username;
        this.ownerNames.add(username);
      }
    }
    this.ownerDisplay = fbName ?? fbJsonName ?? [...this.ownerNames].find((n) => n !== this.ownerUsername) ?? this.ownerUsername ?? 'You';
    // Instagram writes your own messages with your display name.
    if (ig) {
      try {
        const name = this.igProfileFields().find((f) => f.label === 'Name')?.value;
        if (name) this.ownerNames.add(name);
      } catch { /* profile page missing */ }
    }
    this.ownerNames.add(this.ownerDisplay);
  }

  owner() {
    const has = (p: Source['platform']) => this.sources.some((s) => s.platform === p);
    const avatar = (has('facebook') ? this.fbProfile().avatar : undefined) ?? (has('instagram') ? this.igProfile().avatar : undefined);
    return { names: [...this.ownerNames], displayName: this.ownerDisplay, username: this.ownerUsername, avatar };
  }

  // ------------------------------------------------------------ chats

  private findThreadDirs(src: Source): { dir: string; files: string[]; json: boolean }[] {
    const byDir = new Map<string, string[]>();
    for (const rel of this.allFiles(src)) {
      const m = rel.match(/^(.*\/([^/]+)\/[^/]+)\/(message_\d+\.(html|json))$/);
      if (m && THREAD_FOLDERS.has(m[2])) {
        const list = byDir.get(m[1]) ?? [];
        list.push(m[3]);
        byDir.set(m[1], list);
      }
    }
    return [...byDir].map(([dir, files]) => {
      const json = files.some((f) => f.endsWith('.json'));
      const use = files.filter((f) => f.endsWith(json ? '.json' : '.html')).sort((a, b) => parseInt(a.slice(8)) - parseInt(b.slice(8)));
      return { dir, files: use, json };
    });
  }

  private loadThreads() {
    const raws: { app: ChatApp; raw: RawThread; from: string }[] = []; // from: the export it is in
    const cache = new ChatCache();
    for (const src of this.sources) {
      const app: ChatApp = src.platform === 'instagram' ? 'instagram' : 'messenger';
      for (const t of this.findThreadDirs(src)) {
        try {
          const raw = cache.get(src, t.files.map((f) => `${t.dir}/${f}`), () => (t.json ? parseJsonThread(src, t.dir, t.files) : parseHtmlThread(src, t.dir, t.files)));
          if (raw) raws.push({ app, raw, from: src.id });
        } catch (e) {
          console.warn(`[meta-rewind] could not read chat ${t.dir}:`, (e as Error).message);
        }
      }
      if (src.platform === 'messenger') {
        for (const rel of this.allFiles(src).filter((f) => f.endsWith('.json') && !f.includes('/'))) {
          try {
            const raw = cache.get(src, [rel], () => parseE2eeThread(src, rel));
            if (raw) raws.push({ app, raw, from: src.id });
          } catch (e) {
            console.warn(`[meta-rewind] could not read chat ${rel}:`, (e as Error).message);
          }
        }
      }
    }
    cache.save();
    this.cacheNote = cache.misses ? `${cache.hits} from cache, ${cache.misses} read` : 'all from cache';
    // Older (Facebook) history first, so a merged chat keeps the Facebook chat's id.
    raws.sort((a, b) => Number(a.raw.source === 'e2ee') - Number(b.raw.source === 'e2ee'));

    const byPeople = new Map<string, Thread>();
    const byTitle = new Map<string, Thread>();
    const exportsOf = new Map<Thread, Set<string>>();
    for (const { app, raw, from } of raws) {
      const others = raw.participants.filter((p) => !this.ownerNames.has(p));
      const people = raw.participants.length ? raw.participants : [raw.title, this.ownerDisplay];
      const isGroup = people.length > 2;
      let title = raw.title;
      // Unnamed encrypted group chats are called "AliceandBob": show "Alice, Bob" instead.
      if (raw.source === 'e2ee' && others.length > 1 && isAutoGroupName(title, others)) title = others.join(', ');
      if (!title) title = others.join(', ') || 'Unknown';
      // Closed accounts are all called "Facebook user", so that name does not say who it was:
      // such a chat is only the same as another one when it sits in the same folder.
      const nameless = !isGroup && [title, ...others].every((n) => NO_NAME.test(n.trim()));
      const peopleKey = nameless ? `${app}|folder|${path.posix.basename(raw.dirRel)}` : `${app}|${people.map(normName).sort().join(',')}`;
      const titleKey = nameless ? peopleKey : `${app}|${isGroup}|${normName(title)}`;
      let id = shortId(`${app}|${raw.source}|${raw.dirRel}`);
      // Two exports taken at different times hold the same chat in the same folder, even when
      // people joined or the chat was renamed in between. Encrypted chats have no folder, only a
      // file name, and that can belong to someone else in another export.
      const sameFolder = raw.source === 'e2ee' ? undefined : this.threads.get(id);
      // Two groups in one export can share a name ("Family") and still be different groups.
      const named = byTitle.get(titleKey);
      const sameName = named && isGroup && exportsOf.get(named)?.has(from) ? undefined : named;
      // The same people can have two groups too, with different names.
      const samePeople = byPeople.get(peopleKey);
      const twin = samePeople && isGroup && exportsOf.get(samePeople)?.has(from) && nameWords(samePeople.summary.title) !== nameWords(title);
      const existing = byTitle.get(`${peopleKey}|${nameWords(title)}`) ?? (twin ? undefined : samePeople) ?? sameFolder ?? sameName;
      if (existing) {
        exportsOf.get(existing)?.add(from);
        this.mergeInto(existing, raw);
        if (existing.summary.participants.length < people.length) existing.summary.participants = people;
      } else {
        while (this.threads.has(id)) id = shortId(`${id}+`);
        const thread: Thread = {
          summary: {
            id, app, title, participants: people, isGroup, folder: raw.folder, sources: [raw.source],
            messageCount: 0, mediaCount: 0, photo: raw.photo?.url,
          },
          messages: raw.messages,
          lower: [],
        };
        this.threads.set(id, thread);
        exportsOf.set(thread, new Set([from]));
        byPeople.set(peopleKey, thread);
        byTitle.set(`${peopleKey}|${nameWords(title)}`, thread);
        byTitle.set(titleKey, thread);
      }
      byTitle.set(titleKey, byPeople.get(peopleKey) ?? byTitle.get(titleKey)!);
    }
    for (const t of this.threads.values()) this.finish(t);
  }

  private mergeInto(t: Thread, raw: RawThread) {
    if (!t.summary.sources.includes(raw.source)) t.summary.sources.push(raw.source);
    t.summary.photo ??= raw.photo?.url;
    if (t.summary.folder === 'e2ee' || (raw.folder === 'inbox' && t.summary.folder !== 'inbox')) t.summary.folder = raw.folder === 'e2ee' ? t.summary.folder : raw.folder;
    const seen = new Set(t.messages.map(dedupeKey));
    // Ids are places in a file, so two exports of one chat use the same id for different messages.
    const ids = new Set(t.messages.map((m) => m.id));
    for (const m of raw.messages) {
      if (seen.has(dedupeKey(m))) continue;
      let id = m.id;
      while (ids.has(id)) id += '+';
      ids.add(id);
      t.messages.push(id === m.id ? m : { ...m, id });
    }
    t.messages.sort((a, b) => a.time - b.time);
  }

  private finish(t: Thread) {
    t.messages = dropReactionNotes(t.messages);
    const s = t.summary;
    if (s.folder === 'e2ee') s.folder = 'inbox';
    s.messageCount = t.messages.length;
    s.mediaCount = t.messages.reduce((n, m) => n + m.media.length, 0);
    s.firstTime = t.messages[0]?.time;
    const last = [...t.messages].reverse().find((m) => m.kind !== 'system') ?? t.messages.at(-1);
    s.lastTime = t.messages.at(-1)?.time;
    if (last) {
      s.lastSender = last.sender;
      s.lastSnippet = snippet(last);
    }
    t.lower = t.messages.map((m) => `${m.text ?? ''} ${m.share?.title ?? ''} ${m.share?.text ?? ''} ${m.share?.url ?? ''}`.toLowerCase());
  }

  threadList(app: ChatApp): ThreadSummary[] {
    return [...this.threads.values()]
      .filter((t) => t.summary.app === app)
      .map((t) => t.summary)
      .sort((a, b) => (b.lastTime ?? 0) - (a.lastTime ?? 0));
  }

  thread(id: string) {
    return this.threads.get(id);
  }

  threadMedia(id: string) {
    const t = this.threads.get(id);
    if (!t) return [];
    const out: ThreadMediaItem[] = [];
    t.messages.forEach((m, index) => m.media.forEach((media) => out.push({ index, time: m.time, sender: m.sender, media })));
    return out.reverse();
  }

  /** Index of the first message at or after a given time. */
  indexAt(id: string, time: number): number {
    const msgs = this.threads.get(id)?.messages ?? [];
    let lo = 0;
    let hi = msgs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (msgs[mid].time < time) lo = mid + 1;
      else hi = mid;
    }
    return Math.min(lo, Math.max(0, msgs.length - 1));
  }

  search(q: string, opts: { threadId?: string; app?: ChatApp; sender?: string; limit?: number } = {}): { total: number; hits: SearchHit[] } {
    const needle = q.toLowerCase().trim();
    if (!needle) return { total: 0, hits: [] };
    const found: { t: Thread; index: number }[] = [];
    for (const t of this.threads.values()) {
      if (opts.threadId && t.summary.id !== opts.threadId) continue;
      if (opts.app && t.summary.app !== opts.app) continue;
      for (let i = t.lower.length - 1; i >= 0; i--) {
        if (t.lower[i].includes(needle) && (!opts.sender || t.messages[i].sender === opts.sender)) found.push({ t, index: i });
      }
    }
    // Sort before cutting, so the newest hits of all chats are kept.
    found.sort((a, b) => b.t.messages[b.index].time - a.t.messages[a.index].time);
    const hits = found.slice(0, Math.max(0, opts.limit ?? 200)).map(({ t, index }): SearchHit => (
      { threadId: t.summary.id, app: t.summary.app, threadTitle: t.summary.title, index, message: t.messages[index] }
    ));
    return { total: found.length, hits };
  }

  /** Posts, photos, stories and people whose text or name contains `q`, newest first. */
  searchArchive(q: string): ArchiveHit[] {
    const needle = q.toLowerCase().trim();
    if (!needle) return [];
    const has = (...parts: (string | undefined)[]) => parts.some((p) => p?.toLowerCase().includes(needle));
    const fb = this.sources.some((s) => s.platform === 'facebook');
    const ig = this.sources.some((s) => s.platform === 'instagram');
    const out: ArchiveHit[] = [];
    if (fb) {
      for (const p of this.fbPosts()) if (has(p.title, p.text, p.place)) out.push({ kind: 'fb-post', group: 'posts', title: p.title ?? 'Facebook post', text: p.text, time: p.time, media: p.media[0], link: '/facebook/profile' });
      for (const a of this.fbAlbums()) for (const ph of a.photos) if (has(ph.description) || (has(a.name) && ph === a.photos[0])) out.push({ kind: 'fb-photo', group: 'posts', title: `Photo in ${a.name}`, text: ph.description, time: ph.time, media: ph.media, link: `/facebook/photos/${a.id}` });
      const friends = this.fbFriends();
      for (const f of friends.friends) if (has(f.name)) out.push({ kind: 'friend', group: 'people', title: f.name, text: 'Facebook friend', time: f.time, link: '/facebook/friends' });
    }
    if (ig) {
      for (const p of this.igPosts()) if (has(p.text, p.place)) out.push({ kind: 'ig-post', group: 'posts', title: 'Instagram post', text: p.text, time: p.time, media: p.media[0], link: `/instagram/p/${p.id}` });
      for (const s of this.igStories()) if (has(s.caption)) out.push({ kind: 'ig-story', group: 'posts', title: 'Instagram story', text: s.caption, time: s.time, media: s.media, link: `/instagram/stories/${s.id}` });
      for (const f of this.igFollowers()) if (has(f.name)) out.push({ kind: 'follower', group: 'people', title: f.name, text: 'Follows you on Instagram', time: f.time, link: '/instagram/followers' });
      for (const f of this.igFollowing()) if (has(f.name)) out.push({ kind: 'following', group: 'people', title: f.name, text: 'You follow them on Instagram', time: f.time, link: '/instagram/followers' });
    }
    return out.sort((a, b) => (b.time ?? 0) - (a.time ?? 0));
  }

  // ------------------------------------------------------------ Facebook

  fbProfileFields = memo((): Field[] => this.entriesOf('facebook', /profile_information\/profile_information\.(html|json)$/).flatMap((e) => e.fields));

  fbProfile = memo((): FbProfile => {
    const fields = this.fbProfileFields();
    const get = (re: RegExp) => fields.find((f) => re.test(f.label))?.value;
    const fb = this.sources.find((s) => s.platform === 'facebook');
    const img = (re: RegExp) => {
      const hit = this.find('facebook', re).find((x) => /\.(jpe?g|png|webp)$/i.test(x.rel));
      return hit ? mediaRef(hit.src, hit.rel).url : undefined;
    };
    const intro: FbProfile['intro'] = [];
    const work = get(/^work/i);
    if (work) intro.push({ icon: 'work', text: `Works at ${work.split(' · ')[0]}` });
    const edu = get(/^education/i);
    if (edu) for (const e of edu.split(' · ').filter((x, i, a) => i === 0 || /university|college|school/i.test(x) && !a.slice(0, i).includes(x)).slice(0, 2)) intro.push({ icon: 'school', text: `Studied at ${e.replace(/\s*\(.*$/, '').split(/University\s*\d|High School/)[0].trim() || e}` });
    const city = get(/^current city/i);
    if (city) intro.push({ icon: 'home', text: `Lives in ${city}` });
    const home = get(/^home ?town/i);
    if (home) intro.push({ icon: 'place', text: `From ${home}` });
    const rel = get(/^relationship/i);
    if (rel) intro.push({ icon: 'heart', text: rel });
    const joined = get(/^registration date/i);
    if (joined) intro.push({ icon: 'clock', text: `Joined ${joined.replace(/^\w+day\s+/, '').replace(/^\d{1,2}\s+/, '').replace(/\s+at.*$/, '')}` });
    return {
      name: get(/^(full )?name$/i) ?? fb?.generatedFor ?? this.ownerDisplay,
      avatar: img(/^files\/profile_pic\./) ?? img(/Profilepictures?_[^/]+\/[^/]+$/i) ?? img(/profile_pictures?\//i),
      cover: img(/Coverphotos?_[^/]+\/[^/]+$/i) ?? img(/cover_photos?\//i),
      fields,
      intro,
      friendCount: this.fbFriends().friends.length,
    };
  });

  fbPosts = memo((): Post[] => {
    const entries = this.entriesOf('facebook', /(^|\/)posts\/(your_posts[^/]*|your_posts__check_ins[^/]*|your_uncategorized_photos|your_videos)\.(html|json)$/);
    return entries
      .map((e, i): Post => {
        const placeField = e.fields.find((f) => /^place|^location/i.test(f.label));
        const placeLine = e.text.find((t) => /^Place:/.test(t));
        // Photo posts repeat the album name under every photo ("Photos", "Mobile uploads").
        const albumLabel = /^(Photos|Mobile uploads|Timeline photos|Profile pictures|Cover photos|Instagram Photos)$/i;
        const text = e.text.filter((t) => !albumLabel.test(t) && !/^(Place|Address):/.test(t)).join('\n') || undefined;
        return {
          id: `fbp${i}`,
          title: e.title,
          text,
          time: e.time,
          media: e.media,
          place: placeField?.value ?? placeLine?.replace(/^Place:\s*/, '').replace(/\s*\([-\d.,\s]+\)$/, ''),
          fields: e.fields.filter((f) => f !== placeField),
        };
      })
      .sort((a, b) => (b.time ?? 0) - (a.time ?? 0));
  });

  fbAlbums = memo((): Album[] =>
    this.find('facebook', /posts\/album\/[^/]+\.(html|json)$/).flatMap(({ src, rel }, i) => {
      const p = this.readable(src, rel);
      if (!p) return [];
      const photos = p.entries
        .filter((e) => e.media.length)
        .map((e) => ({ media: e.media[0], time: e.time, description: e.text.join('\n') || undefined, fields: e.fields }));
      return [{ id: String(i), name: p.title, cover: photos[0]?.media.url, count: photos.length, photos }];
    }),
  );

  private people(platform: Source['platform'], re: RegExp): Person[] {
    return this.entriesOf(platform, re)
      .map((e) => ({ name: e.title ?? e.links[0]?.text ?? e.text[0] ?? '', time: e.time, href: e.links[0]?.href }))
      .filter((p) => p.name);
  }

  fbFriends = memo((): FbFriends => ({
    friends: this.people('facebook', /friends\/your_friends\.(html|json)$/),
    removed: this.people('facebook', /friends\/removed_friends\.(html|json)$/),
    sentRequests: this.people('facebook', /friends\/sent_friend_requests\.(html|json)$/),
    receivedRequests: this.people('facebook', /friends\/received_friend_requests\.(html|json)$/),
    following: this.people('facebook', /who_you('|’)?ve_followed\.(html|json)$/),
  }));

  // ------------------------------------------------------------ Instagram

  igProfileFields = memo((): Field[] => this.entriesOf('instagram', /personal_information\/personal_information\.(html|json)$/).flatMap((e) => e.fields));

  igProfile = memo((): IgProfile => {
    const fields = this.igProfileFields();
    const get = (re: RegExp) => fields.find((f) => re.test(f.label))?.value;
    const pageMedia = this.entriesOf('instagram', /personal_information\/personal_information\.(html|json)$/).flatMap((e) => e.media);
    const photos = this.entriesOf('instagram', /media\/profile_photos\.(html|json)$/).flatMap((e) => e.media);
    return {
      username: get(/^username$/i) ?? this.ownerUsername ?? '',
      name: get(/^name$/i) ?? this.ownerDisplay,
      bio: get(/^bio/i),
      website: get(/^website/i),
      avatar: (pageMedia[0] ?? photos[0])?.url,
      fields: fields.filter((f) => f.label !== 'Profile Photo'),
      postCount: this.igPosts().length,
      followerCount: this.igFollowers().length,
      followingCount: this.igFollowing().length,
    };
  });

  igPosts = memo((): Post[] =>
    this.entriesOf('instagram', /(^|\/)(media|content)\/posts(_\d+)?\.(html|json)$/)
      .filter((e) => e.media.length)
      .map((e, i): Post => ({ id: `igp${i}`, text: e.title ?? (e.text.join('\n') || undefined), time: e.time, media: e.media, fields: e.fields }))
      // posts.html and posts_1.html can list the same post (with different file names).
      // Keep one per time stamp: the copy with the most photos, plus any caption.
      .reduce<Post[]>((out, p) => {
        const twin = p.time ? out.find((x) => x.time === p.time) : out.find((x) => x.media[0].url === p.media[0].url);
        if (!twin) out.push(p);
        else {
          if (p.media.length > twin.media.length) twin.media = p.media;
          twin.text ??= p.text;
        }
        return out;
      }, [])
      .sort((a, b) => (b.time ?? 0) - (a.time ?? 0)),
  );

  igStories = memo((): Story[] =>
    this.entriesOf('instagram', /(^|\/)(media|content)\/stories\.(html|json)$/)
      .flatMap((e) => e.media.map((m) => ({ media: m, time: e.time, caption: e.title })))
      .sort((a, b) => (a.time ?? 0) - (b.time ?? 0))
      .map((s, i) => ({ id: `igs${i}`, ...s })),
  );

  igFollowers = memo(() => this.people('instagram', /followers_and_following\/followers(_\d+)?\.(html|json)$/));
  igFollowing = memo(() => this.people('instagram', /followers_and_following\/following\.(html|json)$/));

  // ------------------------------------------------------------ browse every page

  browseTree(platform: Source['platform']): BrowseNode[] {
    const roots: BrowseNode[] = [];
    for (const src of this.sources.filter((s) => s.platform === platform)) {
      const top: BrowseNode = { name: humanize(src.id.split('-')[0]), children: [] };
      for (const rel of this.allFiles(src)) {
        if (!/\.(html|json)$/.test(rel)) continue;
        const parts = rel.split('/');
        if (parts.some((p) => THREAD_FOLDERS.has(p))) continue; // chats have their own screens
        if (platform === 'messenger' && !rel.includes('/')) continue; // encrypted chats
        let node = top;
        for (const dir of parts.slice(0, -1)) {
          let next = node.children!.find((c) => c.children && c.name === humanize(dir));
          if (!next) node.children!.push((next = { name: humanize(dir), children: [] }));
          node = next;
        }
        node.children!.push({ name: humanize(parts.at(-1)!), path: `${src.id}/${rel}` });
      }
      const sortTree = (n: BrowseNode) => {
        n.children?.sort((a, b) => Number(!!a.path) - Number(!!b.path) || a.name.localeCompare(b.name, undefined, { numeric: true }));
        n.children?.forEach(sortTree);
      };
      sortTree(top);
      roots.push(...top.children!);
    }
    return roots;
  }

  browsePage(fullPath: string, offset: number, limit: number, q?: string): PageData | null {
    const src = this.sources.find((s) => fullPath.startsWith(`${s.id}/`));
    if (!src) return null;
    const rel = fullPath.slice(src.id.length + 1);
    if (rel.includes('..') || !this.allFiles(src).includes(rel)) return null;
    const p = this.page(src, rel);
    let entries = p.entries;
    if (q) {
      const n = q.toLowerCase();
      entries = entries.filter((e) => JSON.stringify([e.title, e.text, e.fields, e.links]).toLowerCase().includes(n));
    }
    return { title: p.title, subtitle: p.subtitle, total: entries.length, offset, entries: entries.slice(offset, offset + limit) };
  }

  // ------------------------------------------------------------ overview + memories

  /** The time zone that decides which calendar day something in this app belongs to. */
  private zoneOf(app: ChatApp): Zone {
    const of = (p: Source['platform']) => this.sources.find((s) => s.platform === p)?.zone;
    // Instagram prints US Pacific time for everyone, so that zone says nothing about the owner.
    const ig = app === 'instagram' ? of('instagram') : undefined;
    if (ig && !(ig.kind === 'iana' && ig.name === 'America/Los_Angeles')) return ig;
    return of('facebook') ?? of('messenger') ?? { kind: 'iana', name: homeZone() };
  }

  private statsCache = new Map<number | null, Stats>();

  /** Chat activity for one year, or for all years when `year` is null. */
  stats(year: number | null): Stats {
    const cached = this.statsCache.get(year);
    if (cached) return cached;
    const totals: Stats['totals'] = { messages: 0, sent: 0, received: 0, chats: 0, photos: 0, videos: 0, voice: 0, calls: 0, activeDays: 0 };
    const perYear = new Map<number, Stats['perYear'][number]>();
    const hours = Array<number>(24).fill(0);
    const weekdays = Array<number>(7).fill(0);
    const days = new Map<string, { messages: number; chats: Set<string>; link: string; top: Map<string, number> }>();
    const chats: Stats['topChats'] = [];
    let first: Stats['first'] = null;

    for (const t of this.threads.values()) {
      const zone = this.zoneOf(t.summary.app);
      const base = t.summary.app === 'instagram' ? '/instagram/direct' : '/messenger';
      let inChat = 0;
      let sentInChat = 0;
      t.messages.forEach((m, index) => {
        if (m.kind === 'system') return;
        const p = localParts(m.time, zone);
        const mine = this.ownerNames.has(m.sender);
        const py = perYear.get(p.y) ?? { year: p.y, messages: 0, sent: 0, received: 0 };
        py.messages++;
        if (mine) py.sent++; else py.received++;
        perYear.set(p.y, py);
        if (year !== null && p.y !== year) return;
        inChat++;
        if (mine) sentInChat++;
        totals.messages++;
        if (mine) totals.sent++; else totals.received++;
        hours[p.hour]++;
        weekdays[p.weekday]++;
        if (m.kind === 'call') totals.calls++;
        for (const x of m.media) {
          if (x.kind === 'image' || x.kind === 'gif') totals.photos++;
          else if (x.kind === 'video') totals.videos++;
          else if (x.kind === 'audio') totals.voice++;
        }
        const key = `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
        let day = days.get(key);
        if (!day) days.set(key, (day = { messages: 0, chats: new Set(), link: '', top: new Map() }));
        day.messages++;
        day.chats.add(t.summary.id);
        const n = (day.top.get(t.summary.id) ?? 0) + 1;
        day.top.set(t.summary.id, n);
        if (n === 1 && !day.link) day.link = `${base}/${t.summary.id}?at=${index}`;
        if (!first || m.time < first.time) first = { time: m.time, sender: m.sender, title: t.summary.title, text: m.text?.slice(0, 160), link: `${base}/${t.summary.id}?at=${index}` };
      });
      if (inChat) {
        totals.chats++;
        chats.push({ id: t.summary.id, app: t.summary.app, title: t.summary.title, photo: t.summary.photo, people: t.summary.participants, isGroup: t.summary.isGroup, messages: inChat, sent: sentInChat });
      }
    }

    totals.activeDays = days.size;
    let busiestDay: Stats['busiestDay'] = null;
    for (const [date, d] of days) {
      if (!busiestDay || d.messages > busiestDay.messages) {
        // Link to the chat that was busiest that day.
        const [topId] = [...d.top].sort((a, b) => b[1] - a[1])[0];
        const t = this.threads.get(topId)!;
        const zone = this.zoneOf(t.summary.app);
        const index = t.messages.findIndex((m) => {
          const p = localParts(m.time, zone);
          return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}` === date;
        });
        const base = t.summary.app === 'instagram' ? '/instagram/direct' : '/messenger';
        busiestDay = { date, messages: d.messages, chats: d.chats.size, link: `${base}/${topId}?at=${Math.max(0, index)}` };
      }
    }
    const years = [...perYear.keys()].sort((a, b) => b - a);
    const out: Stats = {
      year,
      years,
      totals,
      perYear: years.map((y) => perYear.get(y)!).reverse(),
      hours,
      weekdays,
      topChats: chats.sort((a, b) => b.messages - a.messages).slice(0, 10),
      busiestDay,
      first,
    };
    this.statsCache.set(year, out);
    return out;
  }

  overview(): Overview {
    const has = (p: Source['platform']) => this.sources.some((s) => s.platform === p);
    const msgCount = (app: ChatApp, src?: Message['source']) =>
      [...this.threads.values()].filter((t) => t.summary.app === app && (!src || t.summary.sources.includes(src))).reduce((n, t) => n + t.messages.length, 0);
    const stats: Overview['stats'] = {};
    if (has('facebook') || has('messenger')) {
      const threads = this.threadList('messenger');
      stats.messenger = { threads: threads.length, messages: msgCount('messenger') };
    }
    if (has('facebook')) {
      stats.facebook = {
        friends: this.fbFriends().friends.length,
        posts: this.fbPosts().length,
        photos: this.fbAlbums().reduce((n, a) => n + a.count, 0),
        threads: stats.messenger?.threads ?? 0,
        messages: stats.messenger?.messages ?? 0,
      };
    }
    if (has('instagram')) {
      const threads = this.threadList('instagram');
      stats.instagram = {
        posts: this.igPosts().length,
        stories: this.igStories().length,
        followers: this.igFollowers().length,
        following: this.igFollowing().length,
        threads: threads.length,
        messages: msgCount('instagram'),
      };
    }
    return { owner: this.owner(), sources: this.sources.map(({ id, platform, format, generatedFor }) => ({ id, platform, format, generatedFor })), stats };
  }

  /** Everything that happened on a given month/day, in any year. */
  memories(month: number, day: number): Memory[] {
    const zones = { facebook: this.zoneOf('messenger'), instagram: this.zoneOf('instagram') };
    const sameDay = (t: number | undefined, platform: keyof typeof zones) => {
      if (!t) return false;
      const d = localDate(t, zones[platform]);
      return d.m === month && d.d === day;
    };
    const out: Memory[] = [];
    const year = (t: number, platform: keyof typeof zones) => localDate(t, zones[platform]).y;
    if (this.sources.some((s) => s.platform === 'facebook')) {
      // A photo that is already inside one of the day's posts is shown with that post, not twice.
      const inPosts = new Set<string>();
      for (const p of this.fbPosts()) {
        if (!sameDay(p.time, 'facebook')) continue;
        for (const m of p.media) inPosts.add(m.url);
        out.push({ year: year(p.time!, 'facebook'), kind: 'post', title: p.title ?? 'Post', time: p.time!, media: p.media, text: p.text, link: '/facebook' });
      }
      for (const a of this.fbAlbums()) for (const ph of a.photos) if (sameDay(ph.time, 'facebook') && !inPosts.has(ph.media.url)) out.push({ year: year(ph.time!, 'facebook'), kind: 'photo', title: a.name, time: ph.time!, media: [ph.media], text: ph.description, link: `/facebook/photos/${a.id}` });
      for (const f of this.fbFriends().friends) if (sameDay(f.time, 'facebook')) out.push({ year: year(f.time!, 'facebook'), kind: 'friend', title: `You became friends with ${f.name}`, time: f.time!, media: [], link: '/facebook/friends', who: f.name });
    }
    if (this.sources.some((s) => s.platform === 'instagram')) {
      for (const p of this.igPosts()) if (sameDay(p.time, 'instagram')) out.push({ year: year(p.time!, 'instagram'), kind: 'ig-post', title: 'Instagram post', time: p.time!, media: p.media, text: p.text, link: `/instagram/p/${p.id}` });
      for (const s of this.igStories()) if (sameDay(s.time, 'instagram')) out.push({ year: year(s.time!, 'instagram'), kind: 'story', title: 'Your story', time: s.time!, media: [s.media], text: s.caption, link: `/instagram/stories/${s.id}` });
      for (const f of this.igFollowers()) if (sameDay(f.time, 'instagram')) out.push({ year: year(f.time!, 'instagram'), kind: 'follower', title: `${f.name} started following you`, time: f.time!, media: [], link: '/instagram/followers', who: f.name });
    }
    // Chats: one memory per chat per year, pointing at the first message of that day.
    for (const t of this.threads.values()) {
      const platform = t.summary.app === 'instagram' ? 'instagram' : 'facebook';
      const seenYears = new Map<number, { index: number; count: number }>();
      t.messages.forEach((m, index) => {
        if (!sameDay(m.time, platform)) return;
        const y = year(m.time, platform);
        const hit = seenYears.get(y);
        if (hit) hit.count++;
        else seenYears.set(y, { index, count: 1 });
      });
      for (const [y, { index, count }] of seenYears) {
        const first = t.messages[index];
        const base = t.summary.app === 'instagram' ? '/instagram/direct' : '/messenger';
        out.push({
          year: y, kind: 'chat', title: `${count} message${count > 1 ? 's' : ''} with ${t.summary.title}`, time: first.time,
          media: t.messages.slice(index, index + count).flatMap((m) => m.media).filter((m) => m.kind === 'image').slice(0, 4),
          text: t.messages.slice(index, index + count).find((m) => m.text && m.kind === 'text')?.text, link: `${base}/${t.summary.id}?at=${index}`,
          who: t.summary.title, people: t.summary.participants, count, photo: t.summary.photo, app: t.summary.app,
        });
      }
    }
    return out.sort((a, b) => b.year - a.year || a.time - b.time);
  }
}

/** A title to compare by: an unnamed group lists its people in any order. */
const nameWords = (title: string) => title.split(',').map(normName).sort().join(',');

/** What an export writes for someone whose account is gone. */
const NO_NAME = /^(?:(?:facebook|instagram|messenger) user|unknown)?$/i;

/** Encrypted exports name unnamed groups by gluing member names: "AliceBobandCarol",
 *  "AliceBobCarolandSix6others". True when the title is only member names. */
function isAutoGroupName(title: string, members: string[]): boolean {
  let rest = normName(title);
  for (const m of [...members].sort((a, b) => b.length - a.length)) rest = rest.replace(normName(m), '');
  return rest.replace(/and|\d+others?/g, '') === '';
}

const REACTION_NOTE = /^(?:.+? )?(?:reacted (.+?) to (?:your|a) message|liked a message)\s*$/i;
const plainEmoji = (e: string) => e.replace(/[\uFE0F\u200D]/g, '');

/** Exports save each reaction twice: on the message itself, and as a separate
 *  "Reacted 😂 to your message" or "Liked a message" line. The bubble already shows it, so the line is
 *  dropped, but only when that reaction really is on one of the earlier messages. */
function dropReactionNotes(messages: Message[]): Message[] {
  const firstName = (n: string) => n.split(' ')[0];
  return messages.filter((m, i) => {
    const note = m.kind === 'system' && m.text ? REACTION_NOTE.exec(m.text.trim()) : null;
    if (!note) return true;
    const emoji = plainEmoji(note[1] ?? '❤'); // a like is a heart
    for (let j = i - 1; j >= Math.max(0, i - 300); j--) {
      for (const r of messages[j].reactions) {
        if (plainEmoji(r.emoji) === emoji && (!r.actor || firstName(r.actor) === firstName(m.sender))) return false;
      }
    }
    return true;
  });
}

function dedupeKey(m: Message): string {
  return `${normName(m.sender)}|${Math.floor(m.time / 1000)}|${(m.text ?? '').slice(0, 40)}|${m.media.length}`;
}

function snippet(m: Message): string {
  if (m.kind === 'unsent') return 'Unsent a message';
  if (m.kind === 'call') return m.text ?? 'Call';
  if (m.text) return m.text.replace(/\s+/g, ' ').slice(0, 90);
  if (m.media.length) {
    const k = m.media[0].kind;
    return k === 'image' ? `Sent ${m.media.length > 1 ? `${m.media.length} photos` : 'a photo'}` : k === 'video' ? 'Sent a video' : k === 'audio' ? 'Sent a voice message' : k === 'sticker' ? 'Sent a sticker' : k === 'gif' ? 'Sent a GIF' : 'Sent an attachment';
  }
  if (m.share) return m.share.url ? 'Shared a link' : 'Sent an attachment';
  return '';
}
