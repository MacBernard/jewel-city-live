import {
  AuditLogEntry,
  MediaAsset,
  Schedule,
  Song,
  ThemeConfig,
} from "../types/domain";
import {
  isTauriRuntime,
  tauriAppendAudit,
  tauriDbDelete,
  tauriDbGetCollection,
  tauriDbUpsert,
} from "./tauriBridge";

const LS_PREFIX = "jcl_v1_";

export const JEWEL_CITY_ROYAL_THEME: ThemeConfig = {
  id: "theme-jewel-city-royal",
  name: "Jewel City Royal (Factory Default)",
  isDefault: true,
  background: {
    kind: "gradient",
    colorStart: "#4A0E1E",
    colorEnd: "#1B050B",
    angleDeg: 145,
    scrimOpacity: 0.18,
  },
  song: {
    fontFamily: "'Segoe UI', Inter, system-ui, sans-serif",
    fontSizePx: 54,
    fontWeight: 700,
    textColor: "#FBF7F0",
    accentColor: "#D4AF37",
    align: "center",
    verticalAlign: "center",
    textShadow: true,
  },
  scripture: {
    fontFamily: "Georgia, 'Times New Roman', serif",
    fontSizePx: 46,
    fontWeight: 500,
    textColor: "#FBF7F0",
    accentColor: "#D4AF37",
    align: "center",
    verticalAlign: "center",
    textShadow: true,
  },
  slide: {
    fontFamily: "'Segoe UI', Inter, system-ui, sans-serif",
    fontSizePx: 48,
    fontWeight: 600,
    textColor: "#FBF7F0",
    accentColor: "#D4AF37",
    align: "center",
    verticalAlign: "center",
    textShadow: true,
    uppercaseTitle: true,
  },
  announcement: {
    fontFamily: "'Segoe UI', Inter, system-ui, sans-serif",
    fontSizePx: 42,
    fontWeight: 600,
    textColor: "#FBF7F0",
    accentColor: "#F0D78C",
    align: "center",
    verticalAlign: "center",
    textShadow: true,
  },
  updatedAt: "2026-12-06T00:00:00.000Z",
};

export const MIDNIGHT_GOLD_THEME: ThemeConfig = {
  ...JEWEL_CITY_ROYAL_THEME,
  id: "theme-midnight-gold",
  name: "Sanctuary Midnight & Gold",
  isDefault: false,
  background: {
    kind: "gradient",
    colorStart: "#0F172A",
    colorEnd: "#020617",
    angleDeg: 160,
    scrimOpacity: 0.25,
  },
};

export const WARM_CREAM_MINIMAL_THEME: ThemeConfig = {
  ...JEWEL_CITY_ROYAL_THEME,
  id: "theme-daylight-cream",
  name: "Gombe Morning Cream",
  isDefault: false,
  background: {
    kind: "gradient",
    colorStart: "#FBF7F0",
    colorEnd: "#EFE6D5",
    angleDeg: 145,
    scrimOpacity: 0,
  },
  song: { ...JEWEL_CITY_ROYAL_THEME.song, textColor: "#3A0B18", accentColor: "#8A6610", textShadow: false },
  scripture: { ...JEWEL_CITY_ROYAL_THEME.scripture, textColor: "#2C0913", accentColor: "#8A6610", textShadow: false },
  slide: { ...JEWEL_CITY_ROYAL_THEME.slide, textColor: "#3A0B18", accentColor: "#8A6610", textShadow: false },
  announcement: { ...JEWEL_CITY_ROYAL_THEME.announcement, textColor: "#3A0B18", accentColor: "#8A6610", textShadow: false },
};

export const DEFAULT_THEMES: ThemeConfig[] = [
  JEWEL_CITY_ROYAL_THEME,
  MIDNIGHT_GOLD_THEME,
  WARM_CREAM_MINIMAL_THEME,
];

export const DEFAULT_SONGS: Song[] = [
  {
    id: "song-amazing-grace",
    title: "Amazing Grace",
    author: "John Newton",
    copyright: "Public Domain",
    tags: ["hymn", "grace", "worship"],
    sections: [
      {
        id: "ag-v1",
        label: "Verse 1",
        lines: "Amazing grace! How sweet the sound\nThat saved a wretch like me!\nI once was lost, but now am found;\nWas blind, but now I see.",
      },
      {
        id: "ag-v2",
        label: "Verse 2",
        lines: "'Twas grace that taught my heart to fear,\nAnd grace my fears relieved;\nHow precious did that grace appear\nThe hour I first believed!",
      },
      {
        id: "ag-v3",
        label: "Verse 3",
        lines: "Through many dangers, toils and snares,\nI have already come;\n'Tis grace hath brought me safe thus far,\nAnd grace will lead me home.",
      },
      {
        id: "ag-v4",
        label: "Verse 4",
        lines: "When we've been there ten thousand years,\nBright shining as the sun,\nWe've no less days to sing God's praise\nThan when we'd first begun.",
      },
    ],
    updatedAt: "2026-12-06T00:00:00.000Z",
  },
  {
    id: "song-holy-holy-holy",
    title: "Holy, Holy, Holy",
    author: "Reginald Heber",
    copyright: "Public Domain",
    tags: ["hymn", "adoration", "opening"],
    sections: [
      {
        id: "hhh-v1",
        label: "Verse 1",
        lines: "Holy, holy, holy! Lord God Almighty!\nEarly in the morning our song shall rise to Thee;\nHoly, holy, holy! Merciful and mighty!\nGod in three Persons, blessed Trinity!",
      },
      {
        id: "hhh-v2",
        label: "Verse 2",
        lines: "Holy, holy, holy! All the saints adore Thee,\nCasting down their golden crowns around the glassy sea;\nCherubim and seraphim falling down before Thee,\nWho wert, and art, and evermore shalt be.",
      },
      {
        id: "hhh-v3",
        label: "Verse 3",
        lines: "Holy, holy, holy! Though the darkness hide Thee,\nThough the eye of sinful man Thy glory may not see,\nOnly Thou art holy; there is none beside Thee,\nPerfect in power, in love, and purity.",
      },
    ],
    updatedAt: "2026-12-06T00:00:00.000Z",
  },
  {
    id: "song-great-is-thy-faithfulness",
    title: "Great Is Thy Faithfulness",
    author: "Thomas O. Chisholm",
    copyright: "Public Domain",
    tags: ["hymn", "faithfulness", "thanksgiving"],
    sections: [
      {
        id: "gitf-v1",
        label: "Verse 1",
        lines: "Great is Thy faithfulness, O God my Father,\nThere is no shadow of turning with Thee;\nThou changest not, Thy compassions, they fail not;\nAs Thou hast been Thou forever wilt be.",
      },
      {
        id: "gitf-c1",
        label: "Chorus",
        lines: "Great is Thy faithfulness! Great is Thy faithfulness!\nMorning by morning new mercies I see;\nAll I have needed Thy hand hath provided;\nGreat is Thy faithfulness, Lord, unto me!",
      },
      {
        id: "gitf-v2",
        label: "Verse 2",
        lines: "Pardon for sin and a peace that endureth,\nThine own dear presence to cheer and to guide;\nStrength for today and bright hope for tomorrow,\nBlessings all mine, with ten thousand beside!",
      },
    ],
    updatedAt: "2026-12-06T00:00:00.000Z",
  },
  {
    id: "song-how-great-thou-art",
    title: "Blessed Assurance",
    author: "Fanny Crosby",
    copyright: "Public Domain",
    tags: ["hymn", "praise", "assurance"],
    sections: [
      {
        id: "ba-v1",
        label: "Verse 1",
        lines: "Blessed assurance, Jesus is mine!\nO what a foretaste of glory divine!\nHeir of salvation, purchase of God,\nBorn of His Spirit, washed in His blood.",
      },
      {
        id: "ba-c1",
        label: "Chorus",
        lines: "This is my story, this is my song,\nPraising my Savior all the day long;\nThis is my story, this is my song,\nPraising my Savior all the day long.",
      },
    ],
    updatedAt: "2026-12-06T00:00:00.000Z",
  },
];

export const DEFAULT_SCHEDULES: Schedule[] = [
  {
    id: "sched-sunday-830",
    name: "Sunday Service — 8:30 AM",
    serviceType: "Sunday 8:30 AM",
    isTemplate: true,
    activeItemIndex: 0,
    activeSlideIndex: 0,
    items: [
      {
        id: "item-welcome",
        kind: "announcement",
        title: "Welcome & Service Loop",
        subtitle: "Jewel City Church Gombe",
        autoLoopSeconds: 10,
        customSlides: [
          {
            id: "s-w1",
            heading: "WELCOME TO JEWEL CITY CHURCH",
            body: "We are glad you are worshipping with us today in Gombe.\nPrepare your heart for an encounter with the Word.",
            footer: "Sunday Service • 8:30 AM",
          },
          {
            id: "s-w2",
            heading: "WEEKLY FELLOWSHIP SCHEDULE",
            body: "Monday: School of the Spirit\nWednesday: Revelation Hour\nFriday: Prayer Meeting\nSunday: Celebration Service — 8:30 AM",
            footer: "Jewel City Church, Gombe",
          },
        ],
      },
      {
        id: "item-opening-scripture",
        kind: "scripture",
        title: "Psalms 100:1-5 (KJV)",
        subtitle: "Call to Worship",
        scriptureRef: {
          book: "Psalms",
          chapter: 100,
          verseStart: 1,
          verseEnd: 5,
          translation: "KJV",
        },
      },
      {
        id: "item-worship-1",
        kind: "song",
        title: "Holy, Holy, Holy",
        subtitle: "Opening Adoration",
        songId: "song-holy-holy-holy",
      },
      {
        id: "item-worship-2",
        kind: "song",
        title: "Great Is Thy Faithfulness",
        subtitle: "Worship",
        songId: "song-great-is-thy-faithfulness",
      },
      {
        id: "item-sermon-text",
        kind: "scripture",
        title: "Romans 8:28-30 (KJV)",
        subtitle: "Sermon Anchor Text",
        scriptureRef: {
          book: "Romans",
          chapter: 8,
          verseStart: 28,
          verseEnd: 30,
          translation: "KJV",
        },
      },
      {
        id: "item-benediction",
        kind: "slide",
        title: "Benediction & Grace",
        customSlides: [
          {
            id: "s-ben-1",
            heading: "THE GRACE",
            body: "May the grace of our Lord Jesus Christ,\nthe love of God, and the sweet fellowship of the Holy Spirit\nrest and abide with us now and forevermore. Amen.",
            footer: "2 Corinthians 13:14",
          },
        ],
      },
    ],
    updatedAt: "2026-12-06T00:00:00.000Z",
  },
  {
    id: "sched-wed-revelation",
    name: "Wednesday Revelation Hour",
    serviceType: "Wednesday Revelation Hour",
    isTemplate: true,
    activeItemIndex: 0,
    activeSlideIndex: 0,
    items: [
      {
        id: "wed-w1",
        kind: "announcement",
        title: "Revelation Hour Welcome",
        customSlides: [
          {
            id: "wed-s1",
            heading: "REVELATION HOUR",
            body: "Deep in the Word. Alive in the Spirit.",
            footer: "Jewel City Church Gombe",
          },
        ],
      },
      {
        id: "wed-song",
        kind: "song",
        title: "Amazing Grace",
        songId: "song-amazing-grace",
      },
      {
        id: "wed-scr",
        kind: "scripture",
        title: "Ephesians 1:17-19 (KJV)",
        scriptureRef: {
          book: "Ephesians",
          chapter: 1,
          verseStart: 17,
          verseEnd: 19,
          translation: "KJV",
        },
      },
    ],
    updatedAt: "2026-12-06T00:00:00.000Z",
  },
  {
    id: "sched-mon-spirit",
    name: "Monday School of the Spirit",
    serviceType: "Monday School of the Spirit",
    isTemplate: true,
    activeItemIndex: 0,
    activeSlideIndex: 0,
    items: [
      {
        id: "mon-s1",
        kind: "slide",
        title: "School of the Spirit",
        customSlides: [
          {
            id: "mon-slide-1",
            heading: "MONDAY SCHOOL OF THE SPIRIT",
            body: "Growing in spiritual understanding, doctrine, and power.",
            footer: "Jewel City Church Gombe",
          },
        ],
      },
      {
        id: "mon-scr",
        kind: "scripture",
        title: "2 Timothy 2:15 (KJV)",
        scriptureRef: {
          book: "2 Timothy",
          chapter: 2,
          verseStart: 15,
          verseEnd: 15,
          translation: "KJV",
        },
      },
    ],
    updatedAt: "2026-12-06T00:00:00.000Z",
  },
  {
    id: "sched-fri-prayer",
    name: "Friday Prayer Meeting",
    serviceType: "Friday Prayer Meeting",
    isTemplate: true,
    activeItemIndex: 0,
    activeSlideIndex: 0,
    items: [
      {
        id: "fri-s1",
        kind: "slide",
        title: "Friday Prayer Meeting",
        customSlides: [
          {
            id: "fri-slide-1",
            heading: "FRIDAY PRAYER MEETING",
            body: "The effectual fervent prayer of a righteous man availeth much.",
            footer: "James 5:16 • Jewel City Church Gombe",
          },
        ],
      },
      {
        id: "fri-song",
        kind: "song",
        title: "Blessed Assurance",
        songId: "song-how-great-thou-art",
      },
    ],
    updatedAt: "2026-12-06T00:00:00.000Z",
  },
];

function lsRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function lsWrite(key: string, val: unknown): void {
  try {
    localStorage.setItem(LS_PREFIX + key, JSON.stringify(val));
  } catch {
    // ignore quota errors
  }
}

export async function loadCollection<T extends { id: string }>(
  namespace: string,
  defaults: T[]
): Promise<T[]> {
  if (isTauriRuntime()) {
    try {
      const rows = await tauriDbGetCollection<T>(namespace);
      if (rows && rows.length > 0) return rows;
      for (const item of defaults) {
        await tauriDbUpsert(namespace, item.id, item);
      }
      return defaults;
    } catch {
      return lsRead(namespace, defaults);
    }
  }
  const existing = lsRead<T[] | null>(namespace, null);
  if (existing && existing.length > 0) return existing;
  lsWrite(namespace, defaults);
  return defaults;
}

export async function saveCollectionItem<T extends { id: string }>(
  namespace: string,
  item: T,
  allItems: T[]
): Promise<void> {
  lsWrite(namespace, allItems);
  if (isTauriRuntime()) {
    await tauriDbUpsert(namespace, item.id, item);
  }
}

export async function deleteCollectionItem<T extends { id: string }>(
  namespace: string,
  id: string,
  remainingItems: T[]
): Promise<void> {
  lsWrite(namespace, remainingItems);
  if (isTauriRuntime()) {
    await tauriDbDelete(namespace, id);
  }
}

export async function loadMediaAssets(): Promise<MediaAsset[]> {
  return loadCollection<MediaAsset>("media_assets", []);
}

export async function saveAuditEntry(entry: AuditLogEntry, all: AuditLogEntry[]): Promise<void> {
  lsWrite("audit_log", all.slice(0, 200));
  if (isTauriRuntime()) {
    await tauriAppendAudit(entry);
  }
}

export function loadLocalAuditLog(): AuditLogEntry[] {
  return lsRead<AuditLogEntry[]>("audit_log", []);
}

export function loadActiveScheduleId(fallbackId: string): string {
  return lsRead<string>("active_schedule_id", fallbackId);
}

export function saveActiveScheduleId(id: string): void {
  lsWrite("active_schedule_id", id);
}
